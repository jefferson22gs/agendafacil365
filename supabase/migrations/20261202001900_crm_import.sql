-- CRM — importação de clientes (CSV, XLSX, VCF) com prévia e confirmação.
-- O navegador só lê o arquivo e normaliza o telefone (E.164); a classificação (novo, já cadastrado, ambíguo, conflito,
-- repetido no arquivo, inválido) e a gravação acontecem aqui, na mesma regra para a prévia e para a confirmação.
--  * crm_import_preview: só leitura, não grava nada.
--  * crm_import_clients: reclassifica no momento da confirmação (sob trava do salão) e grava só linhas "novo";
--    "já cadastrado" só completa campos vazios quando p_fill_existing = true (nunca sobrescreve nome, telefone ou e-mail).
--  * Duplicidade pela mesma chave de produção (portal_phone_key) e por e-mail sem diferença de caixa; telefone ou e-mail
--    de mais de um cliente = ambíguo (não associa); telefone de um cliente e e-mail de outro = conflito.
--  * Só quem administra o salão (tenant_can_manage) com o módulo 'crm' ativo. Consentimento de marketing nunca é inferido.
-- Aditiva e idempotente: nenhum cliente existente muda ao aplicar. Rollback comentado no fim.
BEGIN;

ALTER TABLE public.clients ADD COLUMN IF NOT EXISTS birth_date date;

CREATE TABLE IF NOT EXISTS public.crm_import_batches (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  salon_id uuid NOT NULL REFERENCES public.salons(id) ON DELETE CASCADE,
  source text NOT NULL CHECK (source IN ('csv','xlsx','vcf')),
  file_name text CHECK (file_name IS NULL OR length(file_name) <= 200),
  total int NOT NULL DEFAULT 0, created int NOT NULL DEFAULT 0, updated int NOT NULL DEFAULT 0,
  skipped int NOT NULL DEFAULT 0, invalid int NOT NULL DEFAULT 0,
  created_by uuid DEFAULT auth.uid(),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS crm_import_batches_salon ON public.crm_import_batches(salon_id, created_at DESC);

-- Data segura: texto AAAA-MM-DD válido ou NULL (sem exceção para 2023-02-30).
CREATE OR REPLACE FUNCTION public.crm_import_date(p text)
RETURNS date LANGUAGE plpgsql STABLE AS $$
DECLARE d date;
BEGIN
  IF p IS NULL OR p !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' THEN RETURN NULL; END IF;
  d := p::date;
  RETURN CASE WHEN to_char(d, 'YYYY-MM-DD') = p THEN d END;
EXCEPTION WHEN others THEN RETURN NULL;
END $$;

CREATE OR REPLACE FUNCTION public.crm_import_guard(p_salon uuid)
RETURNS void LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT public.tenant_can_manage(p_salon) THEN RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501'; END IF;
  IF NOT public.tenant_has_module(p_salon, 'crm') THEN RAISE EXCEPTION 'module_disabled' USING ERRCODE = '42501'; END IF;
END $$;

-- Classificação única (interna). Linhas: {row, name, phone (E.164), email, birth_date (AAAA-MM-DD), notes}; 1 a 1000 por chamada.
CREATE OR REPLACE FUNCTION public.crm_import_classify(p_salon uuid, p_rows jsonb)
RETURNS TABLE(row_no int, status text, reason text, client_id uuid, client_name text,
              name text, phone text, email text, birth_date date, notes text)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
#variable_conflict use_column
BEGIN
  IF jsonb_typeof(p_rows) IS DISTINCT FROM 'array' OR jsonb_array_length(p_rows) NOT BETWEEN 1 AND 1000 THEN
    RAISE EXCEPTION 'invalid_rows' USING ERRCODE = '22023';
  END IF;
  RETURN QUERY
  WITH raw AS (
    SELECT x.o::int AS ord, x.e FROM jsonb_array_elements(p_rows) WITH ORDINALITY AS x(e, o)
  ), norm AS (
    SELECT r.ord,
      CASE WHEN jsonb_typeof(r.e) = 'object' AND r.e->>'row' ~ '^[0-9]{1,6}$' THEN (r.e->>'row')::int ELSE r.ord END AS rn,
      jsonb_typeof(r.e) = 'object' AS is_obj,
      btrim(regexp_replace(coalesce(r.e->>'name', ''), '\s+', ' ', 'g')) AS nm,
      nullif(btrim(coalesce(r.e->>'phone', '')), '') AS ph,
      nullif(lower(btrim(coalesce(r.e->>'email', ''))), '') AS em,
      nullif(btrim(coalesce(r.e->>'birth_date', '')), '') AS bd_text,
      nullif(btrim(coalesce(r.e->>'notes', '')), '') AS nt
    FROM raw r
  ), checked AS (
    SELECT n.*, public.crm_import_date(n.bd_text) AS bd,
      CASE
        WHEN NOT n.is_obj THEN 'invalid_row'
        WHEN length(n.nm) NOT BETWEEN 1 AND 120 THEN 'invalid_name'
        WHEN n.ph IS NULL AND n.em IS NULL THEN 'missing_contact'
        WHEN n.ph IS NOT NULL AND n.ph !~ '^\+[1-9][0-9]{7,14}$' THEN 'invalid_phone'
        WHEN n.em IS NOT NULL AND (length(n.em) > 254 OR n.em !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$') THEN 'invalid_email'
        WHEN n.bd_text IS NOT NULL AND (public.crm_import_date(n.bd_text) IS NULL
          OR public.crm_import_date(n.bd_text) > current_date OR public.crm_import_date(n.bd_text) < date '1900-01-01') THEN 'invalid_birth_date'
        WHEN length(coalesce(n.nt, '')) > 2000 THEN 'invalid_notes'
      END AS bad,
      CASE WHEN n.ph IS NOT NULL THEN public.portal_phone_key(n.ph) END AS pk
    FROM norm n
  ), firsts AS (
    SELECT c.*,
      CASE WHEN c.bad IS NULL AND c.pk IS NOT NULL THEN min(c.ord) FILTER (WHERE c.bad IS NULL) OVER (PARTITION BY c.pk) END AS first_pk,
      CASE WHEN c.bad IS NULL AND c.em IS NOT NULL THEN min(c.ord) FILTER (WHERE c.bad IS NULL) OVER (PARTITION BY c.em) END AS first_em
    FROM checked c
  ), ex AS (
    SELECT cl.id, cl.name AS cname, public.portal_phone_key(coalesce(cl.phone_normalized, cl.phone)) AS pk, lower(btrim(cl.email)) AS em
    FROM clients cl WHERE cl.salon_id = p_salon
  ), pm AS (
    SELECT f.ord, array_agg(DISTINCT x.id) AS ids FROM firsts f JOIN ex x ON x.pk = f.pk AND length(x.pk) >= 8
    WHERE f.bad IS NULL GROUP BY f.ord
  ), mm AS (
    SELECT f.ord, array_agg(DISTINCT x.id) AS ids FROM firsts f JOIN ex x ON x.em = f.em
    WHERE f.bad IS NULL GROUP BY f.ord
  ), decided AS (
    SELECT f.*, pm.ids AS p_ids, mm.ids AS m_ids,
      CASE
        WHEN f.bad IS NOT NULL THEN 'invalid'
        WHEN f.first_pk < f.ord OR f.first_em < f.ord THEN 'duplicate_in_file'
        WHEN cardinality(pm.ids) > 1 OR cardinality(mm.ids) > 1 THEN 'ambiguous'
        WHEN pm.ids IS NOT NULL AND mm.ids IS NOT NULL AND pm.ids[1] <> mm.ids[1] THEN 'conflict'
        WHEN pm.ids IS NOT NULL OR mm.ids IS NOT NULL THEN 'existing'
        ELSE 'new'
      END AS st
    FROM firsts f LEFT JOIN pm ON pm.ord = f.ord LEFT JOIN mm ON mm.ord = f.ord
  )
  SELECT d.rn, d.st,
    CASE d.st
      WHEN 'invalid' THEN d.bad
      WHEN 'duplicate_in_file' THEN 'duplicate_in_file'
      WHEN 'ambiguous' THEN CASE WHEN cardinality(d.p_ids) > 1 THEN 'phone_shared' ELSE 'email_shared' END
      WHEN 'conflict' THEN 'phone_email_mismatch'
    END,
    CASE WHEN d.st = 'existing' THEN coalesce(d.p_ids[1], d.m_ids[1]) END,
    CASE WHEN d.st = 'existing' THEN (SELECT x.cname FROM ex x WHERE x.id = coalesce(d.p_ids[1], d.m_ids[1])) END,
    left(d.nm, 120), d.ph, d.em, d.bd, d.nt
  FROM decided d ORDER BY d.ord;
END $$;

-- Prévia: não grava. Devolve [{row, status, reason, client_id, client_name}].
CREATE OR REPLACE FUNCTION public.crm_import_preview(p_salon uuid, p_rows jsonb)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  PERFORM public.crm_import_guard(p_salon);
  RETURN (SELECT coalesce(jsonb_agg(jsonb_build_object('row', c.row_no, 'status', c.status, 'reason', c.reason,
            'client_id', c.client_id, 'client_name', c.client_name)), '[]'::jsonb)
          FROM public.crm_import_classify(p_salon, p_rows) c);
END $$;

-- Confirmação: grava. Devolve {batch_id, created, updated, skipped, invalid, results:[{row, status, reason, client_id}]}.
-- status por linha: created | updated | unchanged | skipped | invalid.
CREATE OR REPLACE FUNCTION public.crm_import_clients(p_salon uuid, p_rows jsonb, p_fill_existing boolean DEFAULT false,
  p_source text DEFAULT 'csv', p_file_name text DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  r record; v_id uuid; v_n int; v_batch uuid;
  v_created int := 0; v_updated int := 0; v_skipped int := 0; v_invalid int := 0; v_total int := 0;
  v_results jsonb := '[]'::jsonb; v_st text; v_reason text;
BEGIN
  PERFORM public.crm_import_guard(p_salon);
  IF p_source IS NULL OR p_source NOT IN ('csv','xlsx','vcf') THEN RAISE EXCEPTION 'invalid_source' USING ERRCODE = '22023'; END IF;
  -- Mesma trava da importação de contatos do WhatsApp: duas importações do salão nunca correm juntas.
  PERFORM pg_advisory_xact_lock(hashtextextended('contact-import:' || p_salon::text, 0));
  FOR r IN SELECT * FROM public.crm_import_classify(p_salon, p_rows) LOOP
    v_total := v_total + 1; v_id := NULL; v_reason := r.reason;
    IF r.status = 'new' THEN
      INSERT INTO clients(salon_id, name, phone, phone_normalized, email, birth_date, notes)
      VALUES (p_salon, r.name, r.phone, r.phone, r.email, r.birth_date, r.notes) RETURNING id INTO v_id;
      v_st := 'created'; v_created := v_created + 1;
    ELSIF r.status = 'existing' AND p_fill_existing THEN
      v_id := r.client_id;
      UPDATE clients c SET
        phone = CASE WHEN nullif(btrim(coalesce(c.phone, '')), '') IS NULL AND c.phone_normalized IS NULL THEN coalesce(r.phone, c.phone) ELSE c.phone END,
        phone_normalized = CASE WHEN nullif(btrim(coalesce(c.phone, '')), '') IS NULL AND c.phone_normalized IS NULL THEN r.phone ELSE c.phone_normalized END,
        email = CASE WHEN nullif(btrim(coalesce(c.email, '')), '') IS NULL THEN coalesce(r.email, c.email) ELSE c.email END,
        birth_date = coalesce(c.birth_date, r.birth_date),
        notes = CASE WHEN nullif(btrim(coalesce(c.notes, '')), '') IS NULL THEN coalesce(r.notes, c.notes) ELSE c.notes END
      WHERE c.id = r.client_id AND c.salon_id = p_salon AND (
        (r.phone IS NOT NULL AND nullif(btrim(coalesce(c.phone, '')), '') IS NULL AND c.phone_normalized IS NULL)
        OR (r.email IS NOT NULL AND nullif(btrim(coalesce(c.email, '')), '') IS NULL)
        OR (r.birth_date IS NOT NULL AND c.birth_date IS NULL)
        OR (r.notes IS NOT NULL AND nullif(btrim(coalesce(c.notes, '')), '') IS NULL));
      GET DIAGNOSTICS v_n = ROW_COUNT;
      IF v_n > 0 THEN v_st := 'updated'; v_updated := v_updated + 1; ELSE v_st := 'unchanged'; v_skipped := v_skipped + 1; END IF;
    ELSIF r.status = 'invalid' THEN
      v_st := 'invalid'; v_invalid := v_invalid + 1;
    ELSE
      v_st := 'skipped'; v_skipped := v_skipped + 1;
      IF r.status = 'existing' THEN v_id := r.client_id; v_reason := 'already_exists'; END IF;
    END IF;
    v_results := v_results || jsonb_build_object('row', r.row_no, 'status', v_st, 'reason', v_reason, 'client_id', v_id);
  END LOOP;
  INSERT INTO crm_import_batches(salon_id, source, file_name, total, created, updated, skipped, invalid)
  VALUES (p_salon, p_source, nullif(left(regexp_replace(coalesce(p_file_name, ''), '[[:cntrl:]]', ' ', 'g'), 200), ''),
          v_total, v_created, v_updated, v_skipped, v_invalid)
  RETURNING id INTO v_batch;
  RETURN jsonb_build_object('batch_id', v_batch, 'created', v_created, 'updated', v_updated, 'skipped', v_skipped,
    'invalid', v_invalid, 'results', v_results);
END $$;

ALTER TABLE public.crm_import_batches ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.crm_import_batches FROM anon, authenticated;
GRANT SELECT ON public.crm_import_batches TO authenticated;
GRANT ALL ON public.crm_import_batches TO service_role;
DROP POLICY IF EXISTS crm_import_batches_read ON public.crm_import_batches;
CREATE POLICY crm_import_batches_read ON public.crm_import_batches FOR SELECT TO authenticated USING (public.tenant_can_manage(salon_id));

REVOKE ALL ON FUNCTION public.crm_import_date(text), public.crm_import_guard(uuid), public.crm_import_classify(uuid, jsonb)
  FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.crm_import_preview(uuid, jsonb), public.crm_import_clients(uuid, jsonb, boolean, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.crm_import_preview(uuid, jsonb), public.crm_import_clients(uuid, jsonb, boolean, text, text) TO authenticated, service_role;

COMMIT;

-- Rollback (manual; clientes já importados permanecem — são cadastros normais):
-- DROP FUNCTION IF EXISTS public.crm_import_clients(uuid, jsonb, boolean, text, text);
-- DROP FUNCTION IF EXISTS public.crm_import_preview(uuid, jsonb);
-- DROP FUNCTION IF EXISTS public.crm_import_classify(uuid, jsonb);
-- DROP FUNCTION IF EXISTS public.crm_import_guard(uuid);
-- DROP FUNCTION IF EXISTS public.crm_import_date(text);
-- DROP TABLE IF EXISTS public.crm_import_batches;
-- (clients.birth_date: manter; a coluna já é usada por automações de aniversário.)
