-- CRM 2.0, parte 3 (módulo universal 13): funil comercial Kanban com etapas configuráveis.
--  * crm_pipeline_stages: etapas do salão (nome, ordem, cor, tipo open/won/lost). Só o dono configura.
--    Sem etapas cadastradas, crm_pipeline_ensure cria o padrão (Novo contato, Em conversa, Proposta enviada, Ganho, Perdido).
--  * crm_deals: negócios (cliente opcional, título, valor, responsável, origem). Equipe cria e edita; só o dono apaga.
--  * Mover de etapa só pela RPC crm_move_deal: valida etapa do mesmo salão, carimba fechado_em em ganho/perdido,
--    exige motivo ao perder e grava o histórico em crm_deal_events (sem escrita direta).
--  * Linha do tempo do cliente passa a mostrar negócios e mudanças de etapa.
-- Aditiva: nada muda em tabelas legadas. Escrita exige o módulo 'crm' ligado.
BEGIN;

CREATE TABLE IF NOT EXISTS public.crm_pipeline_stages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  salon_id uuid NOT NULL REFERENCES public.salons(id) ON DELETE CASCADE,
  name text NOT NULL CHECK (length(btrim(name)) BETWEEN 1 AND 40),
  position int NOT NULL DEFAULT 0,
  color text NOT NULL DEFAULT 'slate' CHECK (color IN ('slate','red','orange','amber','green','teal','blue','violet','pink')),
  kind text NOT NULL DEFAULT 'open' CHECK (kind IN ('open','won','lost')),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS crm_pipeline_stages_name ON public.crm_pipeline_stages(salon_id, lower(btrim(name)));
CREATE INDEX IF NOT EXISTS crm_pipeline_stages_order ON public.crm_pipeline_stages(salon_id, position);

CREATE TABLE IF NOT EXISTS public.crm_deals (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  salon_id uuid NOT NULL REFERENCES public.salons(id) ON DELETE CASCADE,
  stage_id uuid NOT NULL REFERENCES public.crm_pipeline_stages(id) ON DELETE RESTRICT,
  client_id uuid REFERENCES public.clients(id) ON DELETE SET NULL,
  title text NOT NULL CHECK (length(btrim(title)) BETWEEN 1 AND 160),
  value numeric(12,2) CHECK (value IS NULL OR value >= 0),
  assigned_to uuid,
  source text CHECK (source IS NULL OR length(source) <= 60),
  notes text CHECK (notes IS NULL OR length(notes) <= 2000),
  lost_reason text CHECK (lost_reason IS NULL OR length(lost_reason) <= 300),
  closed_at timestamptz,
  created_by uuid DEFAULT auth.uid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS crm_deals_board ON public.crm_deals(salon_id, stage_id);
CREATE INDEX IF NOT EXISTS crm_deals_client ON public.crm_deals(client_id);

CREATE TABLE IF NOT EXISTS public.crm_deal_events (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  deal_id uuid NOT NULL REFERENCES public.crm_deals(id) ON DELETE CASCADE,
  salon_id uuid NOT NULL REFERENCES public.salons(id) ON DELETE CASCADE,
  from_stage text, to_stage text NOT NULL,
  actor uuid, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS crm_deal_events_deal ON public.crm_deal_events(deal_id, created_at);

-- Integridade: etapa, cliente e responsável do mesmo salão; etapa só muda pela RPC (flag de transação).
CREATE OR REPLACE FUNCTION public.crm_deals_guard()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_kind text;
BEGIN
  IF TG_OP = 'UPDATE' AND NEW.salon_id IS DISTINCT FROM OLD.salon_id THEN RAISE EXCEPTION 'cross_tenant_crm'; END IF;
  IF TG_OP = 'UPDATE' AND NEW.stage_id IS DISTINCT FROM OLD.stage_id
     AND coalesce(current_setting('crm.move_deal', true), 'off') <> 'on' THEN
    RAISE EXCEPTION 'use_crm_move_deal';
  END IF;
  SELECT kind INTO v_kind FROM crm_pipeline_stages WHERE id = NEW.stage_id AND salon_id = NEW.salon_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'cross_tenant_crm'; END IF;
  IF NEW.client_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM clients WHERE id = NEW.client_id AND salon_id = NEW.salon_id) THEN
    RAISE EXCEPTION 'cross_tenant_crm';
  END IF;
  IF NEW.assigned_to IS NOT NULL AND NOT (
       EXISTS (SELECT 1 FROM salons WHERE id = NEW.salon_id AND owner_id = NEW.assigned_to)
       OR EXISTS (SELECT 1 FROM user_roles WHERE salon_id = NEW.salon_id AND user_id = NEW.assigned_to AND role::text IN ('admin','professional'))) THEN
    RAISE EXCEPTION 'invalid_assignee';
  END IF;
  NEW.closed_at := CASE WHEN v_kind IN ('won','lost') THEN coalesce(NEW.closed_at, now()) ELSE NULL END;
  IF v_kind <> 'lost' THEN NEW.lost_reason := NULL; END IF;
  NEW.updated_at := now();
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS crm_deals_guard ON public.crm_deals;
CREATE TRIGGER crm_deals_guard BEFORE INSERT OR UPDATE ON public.crm_deals FOR EACH ROW EXECUTE FUNCTION public.crm_deals_guard();

CREATE OR REPLACE FUNCTION public.crm_stages_guard()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF TG_OP = 'UPDATE' AND NEW.salon_id IS DISTINCT FROM OLD.salon_id THEN RAISE EXCEPTION 'cross_tenant_crm'; END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS crm_stages_guard ON public.crm_pipeline_stages;
CREATE TRIGGER crm_stages_guard BEFORE UPDATE ON public.crm_pipeline_stages FOR EACH ROW EXECUTE FUNCTION public.crm_stages_guard();

-- Etapas padrão (idempotente). Equipe pode chamar: só cria se o salão ainda não tem etapas.
CREATE OR REPLACE FUNCTION public.crm_pipeline_ensure(p_salon uuid)
RETURNS int LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT public.salon_staff_can_read(p_salon) THEN RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501'; END IF;
  IF NOT public.tenant_has_module(p_salon, 'crm') THEN RAISE EXCEPTION 'module_disabled'; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('crm_pipeline:' || p_salon::text, 0));
  IF EXISTS (SELECT 1 FROM crm_pipeline_stages WHERE salon_id = p_salon) THEN RETURN 0; END IF;
  INSERT INTO crm_pipeline_stages(salon_id, name, position, color, kind) VALUES
    (p_salon, 'Novo contato', 1, 'slate', 'open'), (p_salon, 'Em conversa', 2, 'blue', 'open'),
    (p_salon, 'Proposta enviada', 3, 'amber', 'open'), (p_salon, 'Ganho', 4, 'green', 'won'), (p_salon, 'Perdido', 5, 'red', 'lost');
  RETURN 5;
END $$;

-- Mover negócio de etapa (registra histórico; motivo obrigatório ao perder).
CREATE OR REPLACE FUNCTION public.crm_move_deal(p_salon uuid, p_deal uuid, p_stage uuid, p_lost_reason text DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE d crm_deals; s_from crm_pipeline_stages; s_to crm_pipeline_stages;
BEGIN
  IF NOT public.salon_staff_can_read(p_salon) THEN RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501'; END IF;
  IF NOT public.tenant_has_module(p_salon, 'crm') THEN RAISE EXCEPTION 'module_disabled'; END IF;
  SELECT * INTO d FROM crm_deals WHERE id = p_deal AND salon_id = p_salon FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'deal_not_found'; END IF;
  SELECT * INTO s_to FROM crm_pipeline_stages WHERE id = p_stage AND salon_id = p_salon;
  IF NOT FOUND THEN RAISE EXCEPTION 'stage_not_found'; END IF;
  IF d.stage_id = p_stage THEN RETURN jsonb_build_object('stage_id', p_stage, 'unchanged', true); END IF;
  IF s_to.kind = 'lost' AND length(btrim(coalesce(p_lost_reason, ''))) = 0 THEN RAISE EXCEPTION 'lost_reason_required'; END IF;
  SELECT * INTO s_from FROM crm_pipeline_stages WHERE id = d.stage_id;
  PERFORM set_config('crm.move_deal', 'on', true);
  UPDATE crm_deals SET stage_id = p_stage, closed_at = NULL,
         lost_reason = CASE WHEN s_to.kind = 'lost' THEN left(btrim(p_lost_reason), 300) END
   WHERE id = p_deal;
  PERFORM set_config('crm.move_deal', 'off', true);
  INSERT INTO crm_deal_events(deal_id, salon_id, from_stage, to_stage, actor) VALUES (p_deal, p_salon, s_from.name, s_to.name, auth.uid());
  RETURN jsonb_build_object('stage_id', p_stage, 'kind', s_to.kind);
END $$;

-- Excluir etapa: só vazia (os negócios precisam ser movidos antes).
CREATE OR REPLACE FUNCTION public.crm_stages_block_delete()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM crm_deals WHERE stage_id = OLD.id) THEN RAISE EXCEPTION 'stage_not_empty'; END IF;
  RETURN OLD;
END $$;
DROP TRIGGER IF EXISTS crm_stages_block_delete ON public.crm_pipeline_stages;
CREATE TRIGGER crm_stages_block_delete BEFORE DELETE ON public.crm_pipeline_stages FOR EACH ROW EXECUTE FUNCTION public.crm_stages_block_delete();

-- Linha do tempo do cliente: inclui negócios e mudanças de etapa (mesma assinatura e regras de 1500).
DO $tl$
DECLARE v_def text;
BEGIN
  v_def := pg_get_functiondef('public.crm_client_timeline(uuid,uuid,integer)'::regprocedure);
  IF position('crm_deals' IN v_def) = 0 THEN
    v_def := replace(v_def,
      $a$    SELECT c.created_at, 'client_created', 'Cadastro do cliente', NULL, NULL, c.id$a$,
      $b$    SELECT dl.created_at, 'deal', 'Negócio: ' || dl.title,
           nullif(concat_ws(' · ', CASE WHEN dl.value IS NOT NULL THEN 'R$ ' || to_char(dl.value, 'FM999G990D00') END, st.name), ''), st.kind, dl.id
      FROM crm_deals dl JOIN crm_pipeline_stages st ON st.id = dl.stage_id WHERE dl.salon_id = p_salon AND dl.client_id = p_client
    UNION ALL
    SELECT de.created_at, 'deal_moved', 'Negócio movido: ' || dl.title, de.from_stage || ' → ' || de.to_stage, NULL, dl.id
      FROM crm_deal_events de JOIN crm_deals dl ON dl.id = de.deal_id WHERE de.salon_id = p_salon AND dl.client_id = p_client
    UNION ALL
    SELECT c.created_at, 'client_created', 'Cadastro do cliente', NULL, NULL, c.id$b$);
    IF position('crm_deals' IN v_def) = 0 THEN RAISE EXCEPTION 'timeline_patch_failed'; END IF;
    EXECUTE v_def;
  END IF;
END $tl$;

-- Permissões
ALTER TABLE public.crm_pipeline_stages ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.crm_deals ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.crm_deal_events ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.crm_pipeline_stages, public.crm_deals, public.crm_deal_events FROM anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.crm_pipeline_stages, public.crm_deals TO authenticated;
GRANT SELECT ON public.crm_deal_events TO authenticated;
GRANT ALL ON public.crm_pipeline_stages, public.crm_deals, public.crm_deal_events TO service_role;

DROP POLICY IF EXISTS crm_stages_read ON public.crm_pipeline_stages;
CREATE POLICY crm_stages_read ON public.crm_pipeline_stages FOR SELECT TO authenticated USING (public.salon_staff_can_read(salon_id));
DROP POLICY IF EXISTS crm_stages_manage ON public.crm_pipeline_stages;
CREATE POLICY crm_stages_manage ON public.crm_pipeline_stages FOR ALL TO authenticated
  USING (public.tenant_can_manage(salon_id)) WITH CHECK (public.tenant_can_manage(salon_id) AND public.tenant_has_module(salon_id, 'crm'));

DROP POLICY IF EXISTS crm_deals_read ON public.crm_deals;
CREATE POLICY crm_deals_read ON public.crm_deals FOR SELECT TO authenticated USING (public.salon_staff_can_read(salon_id));
DROP POLICY IF EXISTS crm_deals_add ON public.crm_deals;
CREATE POLICY crm_deals_add ON public.crm_deals FOR INSERT TO authenticated
  WITH CHECK (public.salon_staff_can_read(salon_id) AND public.tenant_has_module(salon_id, 'crm'));
DROP POLICY IF EXISTS crm_deals_edit ON public.crm_deals;
CREATE POLICY crm_deals_edit ON public.crm_deals FOR UPDATE TO authenticated
  USING (public.salon_staff_can_read(salon_id)) WITH CHECK (public.salon_staff_can_read(salon_id) AND public.tenant_has_module(salon_id, 'crm'));
DROP POLICY IF EXISTS crm_deals_delete ON public.crm_deals;
CREATE POLICY crm_deals_delete ON public.crm_deals FOR DELETE TO authenticated USING (public.tenant_can_manage(salon_id));

DROP POLICY IF EXISTS crm_deal_events_read ON public.crm_deal_events;
CREATE POLICY crm_deal_events_read ON public.crm_deal_events FOR SELECT TO authenticated USING (public.salon_staff_can_read(salon_id));

REVOKE ALL ON FUNCTION public.crm_deals_guard(), public.crm_stages_guard(), public.crm_stages_block_delete() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.crm_pipeline_ensure(uuid), public.crm_move_deal(uuid, uuid, uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.crm_pipeline_ensure(uuid), public.crm_move_deal(uuid, uuid, uuid, text) TO authenticated, service_role;

COMMIT;

-- Rollback (manual):
-- 1) Recriar crm_client_timeline como em 20261202001500_crm_client_timeline.sql (sem as partes de crm_deals).
-- 2) DROP FUNCTION IF EXISTS public.crm_move_deal(uuid,uuid,uuid,text), public.crm_pipeline_ensure(uuid);
--    DROP TABLE IF EXISTS public.crm_deal_events, public.crm_deals, public.crm_pipeline_stages;
--    DROP FUNCTION IF EXISTS public.crm_deals_guard(), public.crm_stages_guard(), public.crm_stages_block_delete();
