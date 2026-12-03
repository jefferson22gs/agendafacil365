-- CRM 2.0, parte 4 (módulo universal 15): vínculos entre clientes — responsáveis legais, dependentes, cônjuges e contatos.
--  * client_relationships: cliente → cliente relacionado, com tipo e permissões do relacionado sobre o cliente
--    (pode agendar em nome dele, pode receber avisos dele). Os dois clientes precisam ser do mesmo salão.
--  * Sem autovínculo e sem duplicata do mesmo tipo. Um responsável legal é marcado no próprio cliente (menor/tutelado).
--  * Equipe do salão lê, cria e edita; só quem administra apaga. Escrita exige o módulo 'crm' ligado.
--  * Linha do tempo do cliente mostra os vínculos criados. Nenhum dado clínico envolvido.
-- Aditiva: nada muda em tabelas legadas.
BEGIN;

CREATE TABLE IF NOT EXISTS public.client_relationships (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  salon_id uuid NOT NULL REFERENCES public.salons(id) ON DELETE CASCADE,
  client_id uuid NOT NULL REFERENCES public.clients(id) ON DELETE CASCADE,
  related_client_id uuid NOT NULL REFERENCES public.clients(id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('legal_guardian','dependent','spouse','emergency_contact','other')),
  can_book boolean NOT NULL DEFAULT false,
  receives_notices boolean NOT NULL DEFAULT false,
  note text CHECK (note IS NULL OR length(note) <= 300),
  created_by uuid DEFAULT auth.uid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (client_id <> related_client_id)
);
CREATE UNIQUE INDEX IF NOT EXISTS client_relationships_unique ON public.client_relationships(client_id, related_client_id, kind);
CREATE INDEX IF NOT EXISTS client_relationships_related ON public.client_relationships(related_client_id);

CREATE OR REPLACE FUNCTION public.client_relationships_guard()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF TG_OP = 'UPDATE' AND (NEW.salon_id IS DISTINCT FROM OLD.salon_id OR NEW.client_id IS DISTINCT FROM OLD.client_id
                           OR NEW.related_client_id IS DISTINCT FROM OLD.related_client_id) THEN
    RAISE EXCEPTION 'relationship_immutable';
  END IF;
  IF (SELECT count(*) FROM clients WHERE id IN (NEW.client_id, NEW.related_client_id) AND salon_id = NEW.salon_id) <> 2 THEN
    RAISE EXCEPTION 'cross_tenant_crm';
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS client_relationships_guard ON public.client_relationships;
CREATE TRIGGER client_relationships_guard BEFORE INSERT OR UPDATE ON public.client_relationships
  FOR EACH ROW EXECUTE FUNCTION public.client_relationships_guard();

-- Linha do tempo: vínculos do cliente (dos dois lados), via patch idempotente da definição vigente.
DO $tl$
DECLARE v_def text;
BEGIN
  v_def := pg_get_functiondef('public.crm_client_timeline(uuid,uuid,integer)'::regprocedure);
  IF position('client_relationships' IN v_def) = 0 THEN
    v_def := replace(v_def,
      $a$    SELECT c.created_at, 'client_created', 'Cadastro do cliente', NULL, NULL, c.id$a$,
      $b$    SELECT r.created_at, 'relationship',
           CASE WHEN r.client_id = p_client THEN 'Vínculo adicionado: ' || o.name ELSE 'Vinculado a ' || o.name END,
           CASE r.kind WHEN 'legal_guardian' THEN 'Responsável legal' WHEN 'dependent' THEN 'Dependente' WHEN 'spouse' THEN 'Cônjuge'
                       WHEN 'emergency_contact' THEN 'Contato de emergência' ELSE 'Outro' END, r.kind, r.id
      FROM client_relationships r
      JOIN clients o ON o.id = CASE WHEN r.client_id = p_client THEN r.related_client_id ELSE r.client_id END
     WHERE r.salon_id = p_salon AND (r.client_id = p_client OR r.related_client_id = p_client)
    UNION ALL
    SELECT c.created_at, 'client_created', 'Cadastro do cliente', NULL, NULL, c.id$b$);
    IF position('client_relationships' IN v_def) = 0 THEN RAISE EXCEPTION 'timeline_patch_failed'; END IF;
    EXECUTE v_def;
  END IF;
END $tl$;

ALTER TABLE public.client_relationships ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.client_relationships FROM anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.client_relationships TO authenticated;
GRANT ALL ON public.client_relationships TO service_role;
DROP POLICY IF EXISTS client_relationships_read ON public.client_relationships;
CREATE POLICY client_relationships_read ON public.client_relationships FOR SELECT TO authenticated USING (public.salon_staff_can_read(salon_id));
DROP POLICY IF EXISTS client_relationships_add ON public.client_relationships;
CREATE POLICY client_relationships_add ON public.client_relationships FOR INSERT TO authenticated
  WITH CHECK (public.salon_staff_can_read(salon_id) AND public.tenant_has_module(salon_id, 'crm'));
DROP POLICY IF EXISTS client_relationships_edit ON public.client_relationships;
CREATE POLICY client_relationships_edit ON public.client_relationships FOR UPDATE TO authenticated
  USING (public.salon_staff_can_read(salon_id)) WITH CHECK (public.salon_staff_can_read(salon_id) AND public.tenant_has_module(salon_id, 'crm'));
DROP POLICY IF EXISTS client_relationships_delete ON public.client_relationships;
CREATE POLICY client_relationships_delete ON public.client_relationships FOR DELETE TO authenticated USING (public.tenant_can_manage(salon_id));
REVOKE ALL ON FUNCTION public.client_relationships_guard() FROM PUBLIC, anon, authenticated;

COMMIT;

-- Rollback (manual): recriar crm_client_timeline como após 20261202001600 (sem client_relationships);
-- DROP TABLE IF EXISTS public.client_relationships; DROP FUNCTION IF EXISTS public.client_relationships_guard();
