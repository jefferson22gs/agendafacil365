-- CRM — empresas clientes (pessoa jurídica) e papéis das pessoas ligadas a elas.
--  * A empresa CLIENTE do estabelecimento não tem relação com o estabelecimento do SaaS (salons).
--  * CNPJ guardado como TEXTO de 14 posições (nunca número): preserva zeros à esquerda e letras.
--    Formato alfanumérico (Receita Federal, a partir de jul/2026): 12 primeiras posições A–Z ou 0–9, 2 dígitos
--    verificadores numéricos; cálculo do DV pelo módulo 11 com o valor de cada caractere = código ASCII − 48
--    (para dígitos resulta no próprio dígito, então o CNPJ numérico antigo segue válido pela mesma regra).
--    Validar formato/DV NÃO comprova situação cadastral na Receita.
--  * crm_company_people: pessoa (cliente) ligada à empresa com papel comercial (contratante, pessoa atendida, contato
--    operacional, financeiro) e período. Papel comercial não concede acesso a nada (nem a dados da empresa nem de outras pessoas).
--  * RLS como 1400: equipe lê; equipe cria/edita; só quem administra apaga; escrita exige o módulo 'crm'.
-- Aditiva.
BEGIN;

CREATE OR REPLACE FUNCTION public.cnpj_normalize(p text)
RETURNS text LANGUAGE sql IMMUTABLE AS $$
  SELECT nullif(upper(regexp_replace(coalesce(p, ''), '[^0-9A-Za-z]', '', 'g')), '');
$$;

CREATE OR REPLACE FUNCTION public.cnpj_is_valid(p text)
RETURNS boolean LANGUAGE plpgsql IMMUTABLE AS $$
DECLARE c text := public.cnpj_normalize(p); w1 int[] := ARRAY[5,4,3,2,9,8,7,6,5,4,3,2]; w2 int[] := ARRAY[6,5,4,3,2,9,8,7,6,5,4,3,2];
  s int; r int; d1 int; d2 int; i int;
BEGIN
  IF c IS NULL OR c !~ '^[0-9A-Z]{12}[0-9]{2}$' THEN RETURN false; END IF;
  IF c ~ '^(.)\1{13}$' THEN RETURN false; END IF; -- 00000000000000, 11111111111111…
  s := 0; FOR i IN 1..12 LOOP s := s + (ascii(substr(c, i, 1)) - 48) * w1[i]; END LOOP;
  r := s % 11; d1 := CASE WHEN r < 2 THEN 0 ELSE 11 - r END;
  s := 0; FOR i IN 1..12 LOOP s := s + (ascii(substr(c, i, 1)) - 48) * w2[i]; END LOOP;
  s := s + d1 * w2[13];
  r := s % 11; d2 := CASE WHEN r < 2 THEN 0 ELSE 11 - r END;
  RETURN substr(c, 13, 1)::int = d1 AND substr(c, 14, 1)::int = d2;
END $$;

-- Exibição: 12.ABC.345/01DE-35 (mesma máscara do numérico).
CREATE OR REPLACE FUNCTION public.cnpj_format(p text)
RETURNS text LANGUAGE sql IMMUTABLE AS $$
  SELECT CASE WHEN length(c) = 14 THEN substr(c,1,2)||'.'||substr(c,3,3)||'.'||substr(c,6,3)||'/'||substr(c,9,4)||'-'||substr(c,13,2) ELSE c END
    FROM (SELECT public.cnpj_normalize(p) c) x;
$$;

CREATE TABLE IF NOT EXISTS public.crm_companies (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  salon_id uuid NOT NULL REFERENCES public.salons(id) ON DELETE CASCADE,
  legal_name text NOT NULL CHECK (length(btrim(legal_name)) BETWEEN 2 AND 200),
  trade_name text CHECK (trade_name IS NULL OR length(trade_name) <= 200),
  cnpj text CHECK (cnpj IS NULL OR (cnpj ~ '^[0-9A-Z]{12}[0-9]{2}$' AND public.cnpj_is_valid(cnpj))),
  email text CHECK (email IS NULL OR (length(email) <= 254 AND email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$')),
  phone text CHECK (phone IS NULL OR length(phone) <= 30),
  notes text CHECK (notes IS NULL OR length(notes) <= 2000),
  created_by uuid DEFAULT auth.uid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS crm_companies_cnpj ON public.crm_companies(salon_id, cnpj) WHERE cnpj IS NOT NULL;
CREATE INDEX IF NOT EXISTS crm_companies_name ON public.crm_companies(salon_id, lower(legal_name));

CREATE TABLE IF NOT EXISTS public.crm_company_people (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  salon_id uuid NOT NULL REFERENCES public.salons(id) ON DELETE CASCADE,
  company_id uuid NOT NULL REFERENCES public.crm_companies(id) ON DELETE CASCADE,
  client_id uuid NOT NULL REFERENCES public.clients(id) ON DELETE CASCADE,
  role text NOT NULL CHECK (role IN ('contracting','attended','operational_contact','billing_contact')),
  starts_on date NOT NULL DEFAULT current_date,
  ends_on date,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (ends_on IS NULL OR ends_on >= starts_on)
);
CREATE UNIQUE INDEX IF NOT EXISTS crm_company_people_active ON public.crm_company_people(company_id, client_id, role) WHERE ends_on IS NULL;
CREATE INDEX IF NOT EXISTS crm_company_people_client ON public.crm_company_people(client_id);

-- Normaliza CNPJ antes de gravar (aceita digitado com máscara e letras minúsculas) e confere salão.
CREATE OR REPLACE FUNCTION public.crm_companies_guard()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF TG_OP = 'UPDATE' AND NEW.salon_id IS DISTINCT FROM OLD.salon_id THEN RAISE EXCEPTION 'cross_tenant_crm'; END IF;
  NEW.cnpj := public.cnpj_normalize(NEW.cnpj);
  IF NEW.cnpj IS NOT NULL AND NOT public.cnpj_is_valid(NEW.cnpj) THEN RAISE EXCEPTION 'invalid_cnpj'; END IF;
  NEW.legal_name := btrim(NEW.legal_name);
  NEW.email := nullif(lower(btrim(coalesce(NEW.email, ''))), '');
  NEW.updated_at := now();
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS crm_companies_guard ON public.crm_companies;
CREATE TRIGGER crm_companies_guard BEFORE INSERT OR UPDATE ON public.crm_companies FOR EACH ROW EXECUTE FUNCTION public.crm_companies_guard();

CREATE OR REPLACE FUNCTION public.crm_company_people_guard()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF TG_OP = 'UPDATE' AND (NEW.salon_id IS DISTINCT FROM OLD.salon_id OR NEW.company_id IS DISTINCT FROM OLD.company_id
                           OR NEW.client_id IS DISTINCT FROM OLD.client_id) THEN RAISE EXCEPTION 'link_immutable'; END IF;
  IF NOT EXISTS (SELECT 1 FROM crm_companies WHERE id = NEW.company_id AND salon_id = NEW.salon_id)
     OR NOT EXISTS (SELECT 1 FROM clients WHERE id = NEW.client_id AND salon_id = NEW.salon_id) THEN
    RAISE EXCEPTION 'cross_tenant_crm';
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS crm_company_people_guard ON public.crm_company_people;
CREATE TRIGGER crm_company_people_guard BEFORE INSERT OR UPDATE ON public.crm_company_people FOR EACH ROW EXECUTE FUNCTION public.crm_company_people_guard();

-- Fusão de cadastros (2200): o vínculo pessoa↔empresa é imutável, então é recriado no principal (sem duplicar
-- papel ativo) dentro do mesmo passo da fusão, antes das demais referências.
DO $m$
DECLARE v_def text;
BEGIN
  IF to_regprocedure('public.crm_merge_reference_map()') IS NOT NULL
     AND position('crm_company_people' IN pg_get_functiondef('public.crm_merge_reference_map()'::regprocedure)) = 0 THEN
    EXECUTE replace(pg_get_functiondef('public.crm_merge_reference_map()'::regprocedure),
      $a$('clients','merged_into','self'),$a$, $b$('clients','merged_into','self'), ('crm_company_people','client_id','company_link'),$b$);
  END IF;
  IF to_regprocedure('public.crm_merge_clients(uuid,uuid,uuid,text,text,text)') IS NOT NULL THEN
    v_def := pg_get_functiondef('public.crm_merge_clients(uuid,uuid,uuid,text,text,text)'::regprocedure);
    IF position('crm_company_people' IN v_def) = 0 THEN
      v_def := replace(v_def, $a$  -- Unicidade por cliente.$a$, $b$  -- Empresas: recria o vínculo no principal (vínculo é imutável); papel ativo repetido não duplica.
  INSERT INTO crm_company_people(salon_id, company_id, client_id, role, starts_on, ends_on, created_at)
  SELECT salon_id, company_id, p_keep, role, starts_on, ends_on, created_at FROM crm_company_people x
   WHERE x.client_id = p_absorb AND NOT (x.ends_on IS NULL AND EXISTS (SELECT 1 FROM crm_company_people k5
         WHERE k5.company_id = x.company_id AND k5.client_id = p_keep AND k5.role = x.role AND k5.ends_on IS NULL));
  DELETE FROM crm_company_people WHERE client_id = p_absorb;

  -- Unicidade por cliente.$b$);
      IF position('crm_company_people' IN v_def) = 0 THEN RAISE EXCEPTION 'merge_patch_failed'; END IF;
      EXECUTE v_def;
    END IF;
  END IF;
END $m$;

ALTER TABLE public.crm_companies ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.crm_company_people ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.crm_companies, public.crm_company_people FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.crm_companies, public.crm_company_people TO authenticated;
GRANT ALL ON public.crm_companies, public.crm_company_people TO service_role;
DROP POLICY IF EXISTS crm_companies_read ON public.crm_companies;
CREATE POLICY crm_companies_read ON public.crm_companies FOR SELECT TO authenticated USING (public.salon_staff_can_read(salon_id));
DROP POLICY IF EXISTS crm_companies_write ON public.crm_companies;
CREATE POLICY crm_companies_write ON public.crm_companies FOR INSERT TO authenticated
  WITH CHECK (public.salon_staff_can_read(salon_id) AND public.tenant_has_module(salon_id, 'crm'));
DROP POLICY IF EXISTS crm_companies_edit ON public.crm_companies;
CREATE POLICY crm_companies_edit ON public.crm_companies FOR UPDATE TO authenticated
  USING (public.salon_staff_can_read(salon_id)) WITH CHECK (public.salon_staff_can_read(salon_id) AND public.tenant_has_module(salon_id, 'crm'));
DROP POLICY IF EXISTS crm_companies_delete ON public.crm_companies;
CREATE POLICY crm_companies_delete ON public.crm_companies FOR DELETE TO authenticated USING (public.tenant_can_manage(salon_id));
DROP POLICY IF EXISTS crm_company_people_read ON public.crm_company_people;
CREATE POLICY crm_company_people_read ON public.crm_company_people FOR SELECT TO authenticated USING (public.salon_staff_can_read(salon_id));
DROP POLICY IF EXISTS crm_company_people_write ON public.crm_company_people;
CREATE POLICY crm_company_people_write ON public.crm_company_people FOR INSERT TO authenticated
  WITH CHECK (public.salon_staff_can_read(salon_id) AND public.tenant_has_module(salon_id, 'crm'));
DROP POLICY IF EXISTS crm_company_people_edit ON public.crm_company_people;
CREATE POLICY crm_company_people_edit ON public.crm_company_people FOR UPDATE TO authenticated
  USING (public.salon_staff_can_read(salon_id)) WITH CHECK (public.salon_staff_can_read(salon_id) AND public.tenant_has_module(salon_id, 'crm'));
DROP POLICY IF EXISTS crm_company_people_delete ON public.crm_company_people;
CREATE POLICY crm_company_people_delete ON public.crm_company_people FOR DELETE TO authenticated USING (public.tenant_can_manage(salon_id));

REVOKE ALL ON FUNCTION public.crm_companies_guard(), public.crm_company_people_guard() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.cnpj_normalize(text), public.cnpj_is_valid(text), public.cnpj_format(text) TO authenticated, service_role;

COMMIT;

-- Rollback (manual): DROP TABLE IF EXISTS public.crm_company_people, public.crm_companies;
-- DROP FUNCTION IF EXISTS public.crm_company_people_guard(), public.crm_companies_guard(), public.cnpj_format(text), public.cnpj_is_valid(text), public.cnpj_normalize(text);
-- (recriar crm_merge_reference_map sem crm_company_people, se 2200 estiver aplicada)
