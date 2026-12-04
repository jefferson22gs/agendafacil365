-- CRM — preferências de comunicação por canal e finalidade, com histórico imutável e regra única de envio.
--  * crm_contact_preferences: uma linha por (cliente, canal, finalidade) com estado (allowed/blocked), fundamento legal,
--    origem, texto/versão apresentado e data. Sem linha = regra padrão (abaixo). Escrita só pela RPC (com auditoria).
--  * crm_contact_preference_events: histórico imutável (gatilho grava toda mudança; ninguém edita).
--  * crm_can_contact(salão, cliente, canal, finalidade): regra ÚNICA. Ordem:
--      1. promoções (marketing): opt-out legado (clients.marketing_opt_out, PARAR/SAIR) ou supressão do número
--         (whatsapp/sms) bloqueia SEMPRE — equipe não consegue liberar; só o cliente volta a pedir;
--      2. preferência registrada decide (allowed/blocked);
--      3. sem registro: avisos do atendimento e lembretes = permitidos (execução do contrato);
--         promoções = permitidas como hoje (modo legado), salvo se o salão ligar "exigir consentimento";
--         contato por terceiros = só com autorização expressa.
--    Com isso nenhum salão atual muda de comportamento: quem não registrar nada continua igual, e o bloqueio
--    que já existia (marketing_opt_out/supressão) continua valendo.
--  * Chamada no enfileiramento (campanhas, aniversário por WhatsApp e e-mail, público do Status, lembretes por e-mail)
--    e revalidada no despacho (crm_outbox_contact_allowed, consultada pelo worker antes de enviar).
--  * Importação e fusão nunca criam autorização: importação não grava preferência; na fusão o bloqueio vence e a
--    autorização do cadastro absorvido não é herdada.
--  * Avisos internos (categoria administrative, conversa do atendente e Status) não passam pela regra.
-- Aditiva e idempotente. Funções existentes são alteradas por patch conferido (falha alto se a âncora sumir).
BEGIN;

CREATE TABLE IF NOT EXISTS public.crm_contact_settings (
  salon_id uuid PRIMARY KEY REFERENCES public.salons(id) ON DELETE CASCADE,
  marketing_requires_consent boolean NOT NULL DEFAULT false,
  updated_by uuid,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.crm_contact_preferences (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  salon_id uuid NOT NULL REFERENCES public.salons(id) ON DELETE CASCADE,
  client_id uuid NOT NULL REFERENCES public.clients(id) ON DELETE CASCADE,
  channel text NOT NULL CHECK (channel IN ('whatsapp','email','sms','push')),
  purpose text NOT NULL CHECK (purpose IN ('operational','reminders','marketing','third_party')),
  state text NOT NULL CHECK (state IN ('allowed','blocked')),
  basis text CHECK (basis IS NULL OR basis IN ('consent','contract','legitimate_interest')),
  source text NOT NULL CHECK (source IN ('staff','whatsapp_keyword','merge','client_portal')),
  consent_text text CHECK (consent_text IS NULL OR length(consent_text) <= 2000),
  consent_version text CHECK (consent_version IS NULL OR length(consent_version) <= 50),
  note text CHECK (note IS NULL OR length(note) <= 300),
  decided_at timestamptz NOT NULL DEFAULT now(),
  updated_by uuid,
  UNIQUE (client_id, channel, purpose),
  CHECK (state = 'blocked' OR basis IS NOT NULL)
);
CREATE INDEX IF NOT EXISTS crm_contact_preferences_salon ON public.crm_contact_preferences(salon_id);

CREATE TABLE IF NOT EXISTS public.crm_contact_preference_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  salon_id uuid NOT NULL REFERENCES public.salons(id) ON DELETE CASCADE,
  client_id uuid NOT NULL REFERENCES public.clients(id) ON DELETE CASCADE,
  channel text NOT NULL, purpose text NOT NULL, state text NOT NULL, basis text, source text NOT NULL,
  consent_text text, consent_version text, note text, actor uuid,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS crm_contact_preference_events_client ON public.crm_contact_preference_events(client_id, created_at DESC);

-- Mesmo salão do cliente; histórico grava toda mudança.
CREATE OR REPLACE FUNCTION public.crm_contact_preferences_guard()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF TG_OP = 'UPDATE' AND (NEW.salon_id IS DISTINCT FROM OLD.salon_id OR NEW.client_id IS DISTINCT FROM OLD.client_id
                           OR NEW.channel IS DISTINCT FROM OLD.channel OR NEW.purpose IS DISTINCT FROM OLD.purpose) THEN
    RAISE EXCEPTION 'preference_immutable_key';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM clients WHERE id = NEW.client_id AND salon_id = NEW.salon_id) THEN RAISE EXCEPTION 'cross_tenant_crm'; END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS crm_contact_preferences_guard ON public.crm_contact_preferences;
CREATE TRIGGER crm_contact_preferences_guard BEFORE INSERT OR UPDATE ON public.crm_contact_preferences
  FOR EACH ROW EXECUTE FUNCTION public.crm_contact_preferences_guard();

CREATE OR REPLACE FUNCTION public.crm_contact_preferences_log()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  INSERT INTO crm_contact_preference_events(salon_id, client_id, channel, purpose, state, basis, source, consent_text, consent_version, note, actor)
  VALUES (NEW.salon_id, NEW.client_id, NEW.channel, NEW.purpose, NEW.state, NEW.basis, NEW.source, NEW.consent_text, NEW.consent_version, NEW.note, NEW.updated_by);
  RETURN NULL;
END $$;
DROP TRIGGER IF EXISTS crm_contact_preferences_log ON public.crm_contact_preferences;
CREATE TRIGGER crm_contact_preferences_log AFTER INSERT OR UPDATE ON public.crm_contact_preferences
  FOR EACH ROW EXECUTE FUNCTION public.crm_contact_preferences_log();

-- Fusão preserva os eventos no cadastro original. Nenhuma troca de titular na auditoria.
CREATE OR REPLACE FUNCTION public.crm_contact_events_immutable()
RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  RAISE EXCEPTION 'history_immutable';
END $$;
DROP TRIGGER IF EXISTS crm_contact_events_immutable ON public.crm_contact_preference_events;
CREATE TRIGGER crm_contact_events_immutable BEFORE UPDATE ON public.crm_contact_preference_events
  FOR EACH ROW EXECUTE FUNCTION public.crm_contact_events_immutable();

-- Regra padrão (sem registro do cliente).
CREATE OR REPLACE FUNCTION public.crm_contact_default(p_salon uuid, p_purpose text)
RETURNS boolean LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  RETURN CASE p_purpose
    WHEN 'operational' THEN true
    WHEN 'reminders' THEN true
    WHEN 'marketing' THEN NOT EXISTS (SELECT 1 FROM tenant_settings WHERE salon_id = p_salon AND primary_segment IS NOT NULL)
      AND NOT EXISTS (SELECT 1 FROM crm_contact_settings WHERE salon_id = p_salon AND marketing_requires_consent)
    ELSE false END;
END $$;

-- Motivo da decisão: opt_out | preference | default | invalid. Fonte da regra; crm_can_contact só devolve o booleano.
CREATE OR REPLACE FUNCTION public.crm_contact_decision(p_salon uuid, p_client uuid, p_channel text, p_purpose text)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE c record; v_state text;
BEGIN
  IF p_channel IS NULL OR p_purpose IS NULL OR p_channel NOT IN ('whatsapp','email','sms','push')
     OR p_purpose NOT IN ('operational','reminders','marketing','third_party') THEN
    RETURN jsonb_build_object('allowed', false, 'reason', 'invalid');
  END IF;
  IF p_client IS NOT NULL THEN
    SELECT id, phone_normalized, coalesce(marketing_opt_out, false) AS opt_out INTO c FROM clients WHERE id = p_client AND salon_id = p_salon;
    IF NOT FOUND THEN RETURN jsonb_build_object('allowed', false, 'reason', 'invalid'); END IF;
    IF p_purpose = 'marketing' AND (c.opt_out OR (p_channel IN ('whatsapp','sms') AND c.phone_normalized IS NOT NULL
        AND EXISTS (SELECT 1 FROM whatsapp_marketing_suppression s WHERE s.salon_id = p_salon AND s.phone = c.phone_normalized))) THEN
      RETURN jsonb_build_object('allowed', false, 'reason', 'opt_out');
    END IF;
    SELECT state INTO v_state FROM crm_contact_preferences WHERE client_id = p_client AND channel = p_channel AND purpose = p_purpose;
    IF v_state IS NOT NULL THEN RETURN jsonb_build_object('allowed', v_state = 'allowed', 'reason', 'preference'); END IF;
  END IF;
  RETURN jsonb_build_object('allowed', public.crm_contact_default(p_salon, p_purpose), 'reason', 'default');
END $$;

CREATE OR REPLACE FUNCTION public.crm_can_contact(p_salon uuid, p_client uuid, p_channel text, p_purpose text)
RETURNS boolean LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  RETURN (public.crm_contact_decision(p_salon, p_client, p_channel, p_purpose) ->> 'allowed')::boolean;
END $$;

-- Por número (fila do WhatsApp guarda o telefone): bloqueado se QUALQUER cadastro com o número estiver bloqueado.
CREATE OR REPLACE FUNCTION public.crm_phone_can_contact(p_salon uuid, p_phone text, p_channel text, p_purpose text)
RETURNS boolean LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE r record; v_any boolean := false;
BEGIN
  IF p_purpose = 'marketing' AND p_channel IN ('whatsapp','sms') AND p_phone IS NOT NULL
     AND EXISTS (SELECT 1 FROM whatsapp_marketing_suppression s WHERE s.salon_id = p_salon AND s.phone = p_phone) THEN RETURN false; END IF;
  IF p_phone IS NULL THEN RETURN false; END IF;
  FOR r IN SELECT id FROM clients WHERE salon_id = p_salon AND phone_normalized = p_phone AND merged_into IS NULL LOOP
    IF NOT public.crm_can_contact(p_salon, r.id, p_channel, p_purpose) THEN RETURN false; END IF;
    v_any := true;
  END LOOP;
  IF v_any THEN RETURN true; END IF;
  RETURN public.crm_contact_decision(p_salon, NULL, p_channel, p_purpose) ->> 'allowed' = 'true';
END $$;

-- Finalidade de um item da fila do WhatsApp. NULL = fora da regra (conversa iniciada pelo cliente, Status, aviso interno).
CREATE OR REPLACE FUNCTION public.crm_outbox_purpose(p_category text, p_key text)
RETURNS text LANGUAGE sql IMMUTABLE AS $$
  SELECT CASE WHEN p_category = 'marketing' THEN 'marketing'
              WHEN p_category = 'transactional' THEN CASE WHEN p_key LIKE 'reminder:%' THEN 'reminders' ELSE 'operational' END
              ELSE NULL END;
$$;

-- Revalidação no despacho (worker com service_role chama antes de enviar).
CREATE OR REPLACE FUNCTION public.crm_outbox_contact_allowed(p_id uuid)
RETURNS boolean LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE v_salon uuid; v_phone text; v_category text; v_key text; v_purpose text;
BEGIN
  EXECUTE 'SELECT salon_id, recipient_phone, category, idempotency_key FROM public.whatsapp_outbox WHERE id = $1'
    INTO v_salon, v_phone, v_category, v_key USING p_id;
  IF v_salon IS NULL THEN RETURN false; END IF;
  v_purpose := public.crm_outbox_purpose(v_category, v_key);
  IF v_purpose IS NULL THEN RETURN true; END IF;
  IF v_phone IS NULL THEN RETURN false; END IF;
  RETURN public.crm_phone_can_contact(v_salon, v_phone, 'whatsapp', v_purpose);
END $$;

-- Também protege produtores que inserem diretamente na fila. Mantém o id retornado
-- para as referências do produtor, mas o item recusado nunca fica disponível para claim.
CREATE OR REPLACE FUNCTION public.crm_contact_outbox_guard() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE purpose text := public.crm_outbox_purpose(NEW.category, NEW.idempotency_key);
BEGIN
  IF NEW.status = 'pending' AND purpose IS NOT NULL AND NOT public.crm_phone_can_contact(NEW.salon_id, NEW.recipient_phone, 'whatsapp', purpose) THEN
    NEW.status := 'cancelled'; NEW.error_code := 'contact_preference_blocked'; NEW.completed_at := now();
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.crm_contact_outbox_guard() FROM PUBLIC, anon, authenticated;
DO $$ BEGIN
  IF to_regclass('public.whatsapp_outbox') IS NOT NULL THEN
    CREATE OR REPLACE TRIGGER crm_contact_outbox_guard BEFORE INSERT OR UPDATE OF recipient_phone,category,status,idempotency_key ON public.whatsapp_outbox
      FOR EACH ROW WHEN (NEW.status = 'pending' AND NEW.category IN ('marketing','transactional')) EXECUTE FUNCTION public.crm_contact_outbox_guard();
  END IF;
END $$;

-- Ficha: estado efetivo de cada canal × finalidade, registros e histórico. Leitura da equipe.
CREATE OR REPLACE FUNCTION public.crm_contact_preferences_get(p_salon uuid, p_client uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE c record; v_eff jsonb := '[]'::jsonb; ch text; pu text;
BEGIN
  IF NOT public.salon_staff_can_read(p_salon) THEN RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501'; END IF;
  SELECT id, phone_normalized, coalesce(marketing_opt_out, false) AS opt_out INTO c FROM clients WHERE id = p_client AND salon_id = p_salon;
  IF NOT FOUND THEN RAISE EXCEPTION 'client_not_found'; END IF;
  FOREACH pu IN ARRAY ARRAY['operational','reminders','marketing','third_party'] LOOP
    FOREACH ch IN ARRAY ARRAY['whatsapp','email','sms','push'] LOOP
      v_eff := v_eff || jsonb_build_array(jsonb_build_object('channel', ch, 'purpose', pu) || public.crm_contact_decision(p_salon, p_client, ch, pu));
    END LOOP;
  END LOOP;
  RETURN jsonb_build_object(
    'effective', v_eff,
    'opt_out', c.opt_out,
    'suppressed', c.phone_normalized IS NOT NULL AND EXISTS (SELECT 1 FROM whatsapp_marketing_suppression s WHERE s.salon_id = p_salon AND s.phone = c.phone_normalized),
    'requires_consent', NOT public.crm_contact_default(p_salon, 'marketing'),
    'preferences', coalesce((SELECT jsonb_agg(jsonb_build_object('channel', channel, 'purpose', purpose, 'state', state, 'basis', basis, 'source', source,
        'consent_text', consent_text, 'consent_version', consent_version, 'decided_at', decided_at) ORDER BY purpose, channel)
        FROM crm_contact_preferences WHERE client_id = p_client), '[]'::jsonb),
    'history', coalesce((SELECT jsonb_agg(h ORDER BY h.created_at DESC) FROM (
        SELECT channel, purpose, state, basis, source, consent_version, note, created_at FROM crm_contact_preference_events
         WHERE client_id = p_client ORDER BY created_at DESC LIMIT 30) h), '[]'::jsonb));
END $$;

-- Registro pela equipe. Promoção bloqueada pelo próprio cliente (PARAR/SAIR) não pode ser liberada pela equipe.
CREATE OR REPLACE FUNCTION public.crm_set_contact_preference(p_salon uuid, p_client uuid, p_channel text, p_purpose text, p_state text,
  p_basis text DEFAULT NULL, p_consent_text text DEFAULT NULL, p_consent_version text DEFAULT NULL, p_note text DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE c record; v_basis text := nullif(btrim(coalesce(p_basis, '')), ''); v_text text := nullif(btrim(coalesce(p_consent_text, '')), '');
  v_kinds text[];
BEGIN
  IF NOT public.salon_staff_can_read(p_salon) OR NOT public.tenant_has_module(p_salon, 'crm') THEN RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501'; END IF;
  IF p_channel NOT IN ('whatsapp','email','sms','push') OR p_purpose NOT IN ('operational','reminders','marketing','third_party')
     OR p_state NOT IN ('allowed','blocked') THEN RAISE EXCEPTION 'invalid_preference'; END IF;
  SELECT id, phone_normalized, coalesce(marketing_opt_out, false) AS opt_out INTO c FROM clients WHERE id = p_client AND salon_id = p_salon FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'client_not_found'; END IF;
  IF p_state = 'allowed' THEN
    IF v_basis IS NULL OR v_basis NOT IN ('consent','contract','legitimate_interest') THEN RAISE EXCEPTION 'basis_required'; END IF;
    -- Promoção e contato por terceiros não se apoiam em contrato; consentimento exige o texto apresentado.
    IF p_purpose = 'marketing' AND v_basis <> 'consent' THEN RAISE EXCEPTION 'invalid_basis'; END IF;
    IF p_purpose = 'third_party' AND v_basis <> 'consent' THEN RAISE EXCEPTION 'invalid_basis'; END IF;
    IF v_basis = 'consent' AND (v_text IS NULL OR length(v_text) < 10) THEN RAISE EXCEPTION 'consent_text_required'; END IF;
    IF p_purpose = 'marketing' AND (public.crm_contact_decision(p_salon, p_client, p_channel, p_purpose) ->> 'reason') = 'opt_out' THEN
      RAISE EXCEPTION 'client_opted_out';
    END IF;
  ELSE
    v_basis := NULL; v_text := NULL;
  END IF;

  INSERT INTO crm_contact_preferences(salon_id, client_id, channel, purpose, state, basis, source, consent_text, consent_version, note, decided_at, updated_by)
  VALUES (p_salon, p_client, p_channel, p_purpose, p_state, v_basis, 'staff', v_text, left(nullif(btrim(coalesce(p_consent_version, '')), ''), 50),
          left(nullif(btrim(coalesce(p_note, '')), ''), 300), now(), auth.uid())
  ON CONFLICT (client_id, channel, purpose) DO UPDATE SET state = EXCLUDED.state, basis = EXCLUDED.basis, source = 'staff',
    consent_text = EXCLUDED.consent_text, consent_version = EXCLUDED.consent_version, note = EXCLUDED.note, decided_at = now(), updated_by = auth.uid();

  -- Bloqueio vale para o que ainda não saiu: cancela itens pendentes da mesma finalidade.
  IF p_state = 'blocked' THEN
    IF p_channel = 'whatsapp' AND c.phone_normalized IS NOT NULL AND to_regclass('public.whatsapp_outbox') IS NOT NULL THEN
      EXECUTE 'UPDATE public.whatsapp_outbox SET status = ''cancelled'', error_code = ''contact_preference_blocked'', claim_token = NULL,
                 lease_until = NULL, completed_at = now()
                WHERE salon_id = $1 AND recipient_phone = $2 AND public.crm_outbox_purpose(category, idempotency_key) = $3
                  AND (status = ''pending'' OR (status = ''processing'' AND send_started_at IS NULL))'
        USING p_salon, c.phone_normalized, p_purpose;
    END IF;
    IF p_channel = 'email' AND to_regclass('public.client_email_outbox') IS NOT NULL THEN
      v_kinds := CASE p_purpose WHEN 'marketing' THEN ARRAY['credits','review','birthday'] WHEN 'reminders' THEN ARRAY['reminder']
                   WHEN 'operational' THEN ARRAY['confirmed','cancelled','rescheduled','payment','package'] ELSE ARRAY[]::text[] END;
      EXECUTE 'UPDATE public.client_email_outbox SET status = ''failed'', error_code = ''contact_preference_blocked''
                WHERE salon_id = $1 AND client_id = $2 AND kind = ANY ($3) AND status = ''pending'''
        USING p_salon, p_client, v_kinds;
    END IF;
  END IF;
  RETURN public.crm_contact_decision(p_salon, p_client, p_channel, p_purpose);
END $$;

-- Exigir consentimento expresso para promoções (padrão: desligado = comportamento atual). Só quem administra.
CREATE OR REPLACE FUNCTION public.crm_set_contact_settings(p_salon uuid, p_marketing_requires_consent boolean)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT public.tenant_can_manage(p_salon) THEN RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501'; END IF;
  INSERT INTO crm_contact_settings(salon_id, marketing_requires_consent, updated_by, updated_at)
  VALUES (p_salon, coalesce(p_marketing_requires_consent, false), auth.uid(), now())
  ON CONFLICT (salon_id) DO UPDATE SET marketing_requires_consent = EXCLUDED.marketing_requires_consent, updated_by = auth.uid(), updated_at = now();
  RETURN coalesce(p_marketing_requires_consent, false);
END $$;

-- Patches nas funções que já existem (produção e cadeia completa). Cada um confere a âncora e falha se ela sumiu.
DO $p$
DECLARE v_def text; v_new text;
BEGIN
  -- Todos os provedores passam pela mesma transição antes da chamada externa. A recusa é terminal,
  -- inclusive para itens antigos ou inseridos por outro produtor, sem depender da versão do worker.
  IF to_regprocedure('public.whatsapp_begin_send(uuid,uuid)') IS NOT NULL THEN
    v_def := pg_get_functiondef('public.whatsapp_begin_send(uuid,uuid)'::regprocedure);
    IF position('crm_outbox_contact_allowed' IN v_def) = 0 THEN
      v_new := replace(v_def, 'UPDATE whatsapp_outbox SET send_started_at=now()', $s$IF NOT public.crm_outbox_contact_allowed(p_id) THEN
    UPDATE public.whatsapp_outbox SET status='cancelled', error_code='contact_preference_blocked', completed_at=now(), claim_token=NULL, lease_until=NULL
     WHERE id=p_id AND claim_token=p_claim AND status='processing' AND send_started_at IS NULL;
    RETURN false;
  END IF;
  UPDATE whatsapp_outbox SET send_started_at=now()$s$);
      IF v_new = v_def THEN RAISE EXCEPTION 'contact_patch_failed: whatsapp_begin_send'; END IF;
      EXECUTE v_new;
    END IF;
  END IF;
  -- Campanhas: o filtro de opt-out passa a ser a regra única (inclui supressão e preferência registrada).
  IF to_regprocedure('public.whatsapp_create_campaign(uuid,uuid,text,jsonb,timestamptz,text,text,text,text)') IS NOT NULL THEN
    v_def := pg_get_functiondef('public.whatsapp_create_campaign(uuid,uuid,text,jsonb,timestamptz,text,text,text,text)'::regprocedure);
    IF position('crm_phone_can_contact' IN v_def) = 0 THEN
      v_new := replace(v_def, $a$IF EXISTS(SELECT 1 FROM clients WHERE salon_id=p_salon_id AND phone_normalized=v_rec.phone AND marketing_opt_out) THEN CONTINUE; END IF;$a$,
        $b$IF NOT public.crm_phone_can_contact(p_salon_id, v_rec.phone, 'whatsapp', 'marketing') THEN CONTINUE; END IF;$b$);
      IF v_new = v_def THEN RAISE EXCEPTION 'contact_patch_failed: whatsapp_create_campaign'; END IF;
      EXECUTE v_new;
    END IF;
  END IF;
  -- Aniversário por WhatsApp.
  IF to_regprocedure('public.whatsapp_enqueue_birthdays()') IS NOT NULL THEN
    v_def := pg_get_functiondef('public.whatsapp_enqueue_birthdays()'::regprocedure);
    IF position('crm_can_contact' IN v_def) = 0 THEN
      v_new := replace(v_def, $a$AND NOT EXISTS (SELECT 1 FROM whatsapp_marketing_suppression b WHERE b.salon_id = cl.salon_id AND b.phone = cl.phone_normalized)$a$,
        $b$AND NOT EXISTS (SELECT 1 FROM whatsapp_marketing_suppression b WHERE b.salon_id = cl.salon_id AND b.phone = cl.phone_normalized)
  AND public.crm_can_contact(cl.salon_id, cl.id, 'whatsapp', 'marketing')$b$);
      IF v_new = v_def THEN RAISE EXCEPTION 'contact_patch_failed: whatsapp_enqueue_birthdays'; END IF;
      EXECUTE v_new;
    END IF;
  END IF;
  -- Público do Status (divulgação).
  IF to_regprocedure('public.whatsapp_status_audience(uuid)') IS NOT NULL THEN
    v_def := pg_get_functiondef('public.whatsapp_status_audience(uuid)'::regprocedure);
    IF position('crm_can_contact' IN v_def) = 0 THEN
      v_new := replace(v_def, $a$AND NOT c.marketing_opt_out$a$, $b$AND public.crm_can_contact(p_salon_id, c.id, 'whatsapp', 'marketing')$b$);
      IF v_new = v_def THEN RAISE EXCEPTION 'contact_patch_failed: whatsapp_status_audience'; END IF;
      EXECUTE v_new;
    END IF;
  END IF;
  -- E-mails agendados: créditos e aniversário (promoção) e lembrete (lembrete).
  IF to_regprocedure('public.client_email_enqueue_scheduled()') IS NOT NULL THEN
    v_def := pg_get_functiondef('public.client_email_enqueue_scheduled()'::regprocedure);
    IF position('crm_can_contact' IN v_def) = 0 THEN
      v_new := replace(v_def, $a$NOT coalesce(c.marketing_opt_out, false)$a$, $b$public.crm_can_contact(c.salon_id, c.id, 'email', 'marketing')$b$);
      v_new := replace(v_new, $a$AND a.created_at < now() - interval '12 hours'$a$,
        $b$AND a.created_at < now() - interval '12 hours' AND public.crm_can_contact(a.salon_id, a.client_id, 'email', 'reminders')$b$);
      IF v_new = v_def OR position($c$'email', 'reminders'$c$ IN v_new) = 0 THEN RAISE EXCEPTION 'contact_patch_failed: client_email_enqueue_scheduled'; END IF;
      EXECUTE v_new;
    END IF;
  END IF;
  -- Despacho do e-mail: revalida a regra na hora de enviar (preferência pode ter mudado depois de enfileirar).
  IF to_regprocedure('public.client_email_claim()') IS NOT NULL THEN
    v_def := pg_get_functiondef('public.client_email_claim()'::regprocedure);
    IF position('crm_can_contact' IN v_def) = 0 THEN
      v_new := replace(v_def, $a$  IF v_stale THEN$a$, $b$  IF NOT v_stale AND coalesce(r.client_id, a.client_id) IS NOT NULL AND NOT public.crm_can_contact(r.salon_id, coalesce(r.client_id, a.client_id), 'email',
       CASE WHEN r.kind IN ('credits','review','birthday') THEN 'marketing' WHEN r.kind = 'reminder' THEN 'reminders' ELSE 'operational' END) THEN
    UPDATE client_email_outbox SET status = 'failed', error_code = 'contact_preference_blocked', lease_until = NULL WHERE id = r.id;
    RETURN jsonb_build_object('skip', true);
  END IF;
  IF v_stale THEN$b$);
      IF v_new = v_def THEN RAISE EXCEPTION 'contact_patch_failed: client_email_claim'; END IF;
      EXECUTE v_new;
    END IF;
  END IF;
  -- PARAR/SAIR: além da supressão e do marketing_opt_out, registra a preferência (com histórico) de cada cadastro do número.
  IF to_regprocedure('public.whatsapp_set_marketing_opt_out(uuid)') IS NOT NULL THEN
    v_def := pg_get_functiondef('public.whatsapp_set_marketing_opt_out(uuid)'::regprocedure);
    IF position('crm_contact_preferences' IN v_def) = 0 THEN
      v_new := replace(v_def, $a$UPDATE clients SET marketing_opt_out=true WHERE salon_id=e.salon_id AND phone_normalized=e.sender_phone;$a$,
        $b$UPDATE clients SET marketing_opt_out=true WHERE salon_id=e.salon_id AND phone_normalized=e.sender_phone;
 INSERT INTO crm_contact_preferences(salon_id,client_id,channel,purpose,state,source,note)
 SELECT e.salon_id,id,'whatsapp','marketing','blocked','whatsapp_keyword','Pediu para sair pelo WhatsApp' FROM clients WHERE salon_id=e.salon_id AND phone_normalized=e.sender_phone
 ON CONFLICT(client_id,channel,purpose) DO UPDATE SET state='blocked',basis=NULL,source='whatsapp_keyword',consent_text=NULL,consent_version=NULL,decided_at=now(),updated_by=NULL,note=EXCLUDED.note;$b$);
      IF v_new = v_def THEN RAISE EXCEPTION 'contact_patch_failed: whatsapp_set_marketing_opt_out'; END IF;
      EXECUTE v_new;
    END IF;
  END IF;

  -- Fusão (2200): preferências são consolidadas (bloqueio vence; autorização do absorvido não é herdada) e o histórico
  -- passa para o principal.
  IF to_regprocedure('public.crm_merge_reference_map()') IS NOT NULL
     AND position('crm_contact_preferences' IN pg_get_functiondef('public.crm_merge_reference_map()'::regprocedure)) = 0 THEN
    v_def := pg_get_functiondef('public.crm_merge_reference_map()'::regprocedure);
    v_new := replace(v_def, $a$('clients','merged_into','self'),$a$,
      $b$('clients','merged_into','self'), ('crm_contact_preferences','client_id','contact_pref'), ('crm_contact_preference_events','client_id','audit'),$b$);
    IF v_new = v_def THEN RAISE EXCEPTION 'contact_patch_failed: crm_merge_reference_map'; END IF;
    EXECUTE v_new;
  END IF;
  IF to_regprocedure('public.crm_merge_clients(uuid,uuid,uuid,text,text,text)') IS NOT NULL THEN
    v_def := pg_get_functiondef('public.crm_merge_clients(uuid,uuid,uuid,text,text,text)'::regprocedure);
    IF position('crm_contact_preferences' IN v_def) = 0 THEN
      v_new := replace(v_def, $a$  -- Unicidade por cliente.$a$, $b$  -- Preferências de contato: bloqueio do absorvido vale para o principal; autorização dele não é herdada.
  INSERT INTO crm_contact_preferences(salon_id, client_id, channel, purpose, state, source, note, decided_at, updated_by)
  SELECT salon_id, p_keep, channel, purpose, 'blocked', 'merge', 'Bloqueio mantido ao unir cadastros', now(), auth.uid()
    FROM crm_contact_preferences WHERE client_id = p_absorb AND state = 'blocked'
  ON CONFLICT (client_id, channel, purpose) DO UPDATE SET state = 'blocked', basis = NULL, source = 'merge', consent_text = NULL,
    consent_version = NULL, note = EXCLUDED.note, decided_at = now(), updated_by = auth.uid()
   WHERE crm_contact_preferences.state <> 'blocked';
  DELETE FROM crm_contact_preferences WHERE client_id = p_absorb;

  -- Unicidade por cliente.$b$);
      IF v_new = v_def THEN RAISE EXCEPTION 'contact_patch_failed: crm_merge_clients'; END IF;
      EXECUTE v_new;
    END IF;
  END IF;
END $p$;

ALTER TABLE public.crm_contact_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.crm_contact_preferences ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.crm_contact_preference_events ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.crm_contact_settings, public.crm_contact_preferences, public.crm_contact_preference_events FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.crm_contact_settings, public.crm_contact_preferences, public.crm_contact_preference_events TO authenticated;
-- O worker consulta decisões pelas RPCs. Nenhum papel da API altera o histórico diretamente.
REVOKE ALL ON public.crm_contact_settings, public.crm_contact_preferences, public.crm_contact_preference_events FROM service_role;
GRANT SELECT ON public.crm_contact_settings, public.crm_contact_preferences, public.crm_contact_preference_events TO service_role;
DROP POLICY IF EXISTS crm_contact_settings_read ON public.crm_contact_settings;
CREATE POLICY crm_contact_settings_read ON public.crm_contact_settings FOR SELECT TO authenticated USING (public.salon_staff_can_read(salon_id));
DROP POLICY IF EXISTS crm_contact_preferences_read ON public.crm_contact_preferences;
CREATE POLICY crm_contact_preferences_read ON public.crm_contact_preferences FOR SELECT TO authenticated USING (public.salon_staff_can_read(salon_id));
DROP POLICY IF EXISTS crm_contact_preference_events_read ON public.crm_contact_preference_events;
CREATE POLICY crm_contact_preference_events_read ON public.crm_contact_preference_events FOR SELECT TO authenticated USING (public.salon_staff_can_read(salon_id));

REVOKE ALL ON FUNCTION public.crm_contact_preferences_guard(), public.crm_contact_preferences_log(), public.crm_contact_events_immutable(),
  public.crm_contact_default(uuid, text), public.crm_contact_decision(uuid, uuid, text, text), public.crm_can_contact(uuid, uuid, text, text),
  public.crm_phone_can_contact(uuid, text, text, text), public.crm_outbox_contact_allowed(uuid), public.crm_contact_preferences_get(uuid, uuid),
  public.crm_set_contact_preference(uuid, uuid, text, text, text, text, text, text, text), public.crm_set_contact_settings(uuid, boolean)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.crm_can_contact(uuid, uuid, text, text), public.crm_phone_can_contact(uuid, text, text, text),
  public.crm_outbox_contact_allowed(uuid), public.crm_contact_decision(uuid, uuid, text, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.crm_contact_preferences_get(uuid, uuid), public.crm_set_contact_preference(uuid, uuid, text, text, text, text, text, text, text),
  public.crm_set_contact_settings(uuid, boolean) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.crm_outbox_purpose(text, text) TO service_role;

COMMIT;

-- Rollback (manual):
--  1. Recriar as funções alteradas pelo patch a partir do backup anterior (whatsapp_create_campaign, whatsapp_enqueue_birthdays,
--     whatsapp_status_audience, client_email_enqueue_scheduled, client_email_claim, whatsapp_set_marketing_opt_out, crm_merge_reference_map,
--     crm_merge_clients).
--  2. DROP FUNCTION IF EXISTS public.crm_set_contact_settings(uuid, boolean), public.crm_set_contact_preference(uuid, uuid, text, text, text, text, text, text, text),
--       public.crm_contact_preferences_get(uuid, uuid), public.crm_outbox_contact_allowed(uuid), public.crm_outbox_purpose(text, text),
--       public.crm_phone_can_contact(uuid, text, text, text), public.crm_can_contact(uuid, uuid, text, text), public.crm_contact_decision(uuid, uuid, text, text),
--       public.crm_contact_default(uuid, text);
--  3. DROP TABLE IF EXISTS public.crm_contact_preference_events, public.crm_contact_preferences, public.crm_contact_settings;
--     DROP FUNCTION IF EXISTS public.crm_contact_events_immutable(), public.crm_contact_preferences_log(), public.crm_contact_preferences_guard();
