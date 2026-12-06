-- Documentos e termos do cliente: modelos versionados, emissão por cliente, aceite por link público de uso único.
--  * doc_templates: modelos do salão (termo de consentimento, contrato de serviço, autorização de imagem, recibo...).
--    Corpo com marcadores {{cliente}}, {{data}}, {{estabelecimento}}, {{animal}}, {{veiculo}} etc. Editar um modelo cria
--    nova versão (doc_template_versions, imutável); documentos já emitidos nunca mudam.
--  * client_documents: documento emitido para UM cliente, com o texto final congelado e o SHA-256 dele. Estados:
--    draft → sent → accepted | declined | cancelled | expired. Texto, hash e destinatário imutáveis após o envio.
--  * Aceite pelo próprio cliente, SEM login (o portal atual identifica por telefone, não há conta): link com token aleatório
--    de 32 bytes, guardado só como hash; uso único; prazo; o cliente confirma o nome completo e marca a concordância.
--    Registra nome digitado, data, IP e navegador informados pela Edge/rota pública. É aceite eletrônico simples
--    (Lei 14.063/2020, art. 4º, I) — NÃO é assinatura eletrônica qualificada (ICP-Brasil).
--  * Ligação opcional com agendamento, animal ou veículo (crm_assets), sempre do mesmo cliente e do mesmo salão.
--  * Histórico imutável (client_document_events). Fusão de cadastros: documentos passam ao principal sem alterar o texto.
--  * Módulo 'documentos' passa a 'available' (paths /admin/documents). Clínicos (prontuário) seguem restritos: modelos
--    de documento clínico (prescrição, atestado) NÃO são oferecidos aqui.
-- Aditiva e idempotente.
BEGIN;

CREATE TABLE IF NOT EXISTS public.doc_templates (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  salon_id uuid NOT NULL REFERENCES public.salons(id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('consent','service_contract','image_authorization','pickup_authorization','receipt','other')),
  name text NOT NULL CHECK (length(btrim(name)) BETWEEN 2 AND 120),
  current_version int NOT NULL DEFAULT 1 CHECK (current_version > 0),
  archived boolean NOT NULL DEFAULT false,
  created_by uuid DEFAULT auth.uid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS doc_templates_name ON public.doc_templates(salon_id, lower(btrim(name))) WHERE NOT archived;

CREATE TABLE IF NOT EXISTS public.doc_template_versions (
  template_id uuid NOT NULL REFERENCES public.doc_templates(id) ON DELETE CASCADE,
  version int NOT NULL CHECK (version > 0),
  salon_id uuid NOT NULL,
  title text NOT NULL CHECK (length(btrim(title)) BETWEEN 2 AND 160),
  body text NOT NULL CHECK (length(body) BETWEEN 10 AND 30000),
  created_by uuid DEFAULT auth.uid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (template_id, version)
);

CREATE TABLE IF NOT EXISTS public.client_documents (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  salon_id uuid NOT NULL,
  client_id uuid NOT NULL,
  template_id uuid REFERENCES public.doc_templates(id) ON DELETE SET NULL,
  template_version int,
  kind text NOT NULL CHECK (kind IN ('consent','service_contract','image_authorization','pickup_authorization','receipt','other')),
  title text NOT NULL CHECK (length(btrim(title)) BETWEEN 2 AND 160),
  body text NOT NULL CHECK (length(body) BETWEEN 10 AND 40000),
  content_hash text NOT NULL CHECK (content_hash ~ '^[0-9a-f]{64}$'),
  appointment_id uuid,
  asset_id uuid,
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','sent','accepted','declined','cancelled','expired')),
  token_hash text CHECK (token_hash IS NULL OR token_hash ~ '^[0-9a-f]{64}$'),
  token_expires_at timestamptz,
  sent_at timestamptz,
  accepted_at timestamptz,
  accepted_name text CHECK (accepted_name IS NULL OR length(accepted_name) BETWEEN 3 AND 160),
  accepted_ip text CHECK (accepted_ip IS NULL OR length(accepted_ip) <= 64),
  accepted_user_agent text CHECK (accepted_user_agent IS NULL OR length(accepted_user_agent) <= 400),
  declined_reason text CHECK (declined_reason IS NULL OR length(declined_reason) <= 500),
  cancelled_reason text CHECK (cancelled_reason IS NULL OR length(cancelled_reason) <= 500),
  created_by uuid DEFAULT auth.uid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (salon_id, client_id) REFERENCES public.clients(salon_id, id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS client_documents_client ON public.client_documents(salon_id, client_id, created_at DESC);
CREATE UNIQUE INDEX IF NOT EXISTS client_documents_token ON public.client_documents(token_hash) WHERE token_hash IS NOT NULL;

CREATE TABLE IF NOT EXISTS public.client_document_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  document_id uuid NOT NULL REFERENCES public.client_documents(id) ON DELETE CASCADE,
  salon_id uuid NOT NULL,
  action text NOT NULL CHECK (action IN ('created','sent','viewed','accepted','declined','cancelled','expired','link_renewed')),
  actor uuid,
  detail text CHECK (detail IS NULL OR length(detail) <= 500),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS client_document_events_doc ON public.client_document_events(document_id, created_at);

-- Imutáveis: versões de modelo e histórico. Documento: texto/hash/destinatário congelados depois do rascunho.
CREATE OR REPLACE FUNCTION public.docs_immutable() RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
BEGIN RAISE EXCEPTION 'history_immutable'; END $$;
DROP TRIGGER IF EXISTS doc_template_versions_immutable ON public.doc_template_versions;
CREATE TRIGGER doc_template_versions_immutable BEFORE UPDATE OR DELETE ON public.doc_template_versions FOR EACH ROW EXECUTE FUNCTION public.docs_immutable();
DROP TRIGGER IF EXISTS client_document_events_immutable ON public.client_document_events;
CREATE TRIGGER client_document_events_immutable BEFORE UPDATE OR DELETE ON public.client_document_events FOR EACH ROW EXECUTE FUNCTION public.docs_immutable();

CREATE OR REPLACE FUNCTION public.client_documents_guard() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF OLD.status <> 'draft' THEN RAISE EXCEPTION 'document_locked'; END IF;
    RETURN OLD;
  END IF;
  IF NEW.salon_id IS DISTINCT FROM OLD.salon_id THEN RAISE EXCEPTION 'cross_tenant_crm'; END IF;
  -- Fusão de cadastros (2200) troca só o cliente dono; o texto continua o mesmo.
  IF NEW.client_id IS DISTINCT FROM OLD.client_id AND coalesce(current_setting('crm.merging', true), 'off') <> 'on' THEN
    RAISE EXCEPTION 'document_locked';
  END IF;
  IF OLD.status <> 'draft' AND (NEW.body IS DISTINCT FROM OLD.body OR NEW.title IS DISTINCT FROM OLD.title
     OR NEW.content_hash IS DISTINCT FROM OLD.content_hash OR NEW.kind IS DISTINCT FROM OLD.kind) THEN
    RAISE EXCEPTION 'document_locked';
  END IF;
  IF OLD.status IN ('accepted','declined','cancelled','expired') AND NEW.status IS DISTINCT FROM OLD.status THEN
    RAISE EXCEPTION 'document_locked';
  END IF;
  NEW.updated_at := now();
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS client_documents_guard ON public.client_documents;
CREATE TRIGGER client_documents_guard BEFORE UPDATE OR DELETE ON public.client_documents FOR EACH ROW EXECUTE FUNCTION public.client_documents_guard();

CREATE OR REPLACE FUNCTION public.docs_hash(p_title text, p_body text) RETURNS text LANGUAGE sql IMMUTABLE AS $$
  -- SHA-256 de "<bytes do título>:<título><corpo>": sem ambiguidade de separador.
  SELECT encode(sha256(convert_to(octet_length(convert_to(p_title, 'UTF8'))::text || ':' || p_title || p_body, 'UTF8')), 'hex');
$$;

CREATE OR REPLACE FUNCTION public.docs_log(p_doc uuid, p_salon uuid, p_action text, p_detail text DEFAULT NULL)
RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path = public AS $$
  INSERT INTO client_document_events(document_id, salon_id, action, actor, detail) VALUES (p_doc, p_salon, p_action, auth.uid(), left(p_detail, 500));
$$;

CREATE OR REPLACE FUNCTION public.docs_require(p_salon uuid, p_manage boolean DEFAULT false) RETURNS void
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT public.tenant_has_module(p_salon, 'documentos') THEN RAISE EXCEPTION 'module_disabled' USING ERRCODE = '42501'; END IF;
  IF p_manage AND NOT public.tenant_can_manage(p_salon) THEN RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501'; END IF;
  IF NOT p_manage AND NOT public.salon_staff_can_read(p_salon) THEN RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501'; END IF;
END $$;

-- Modelos ---------------------------------------------------------------------------------------------------------
-- Cria (p_template NULL) ou publica nova versão. Só quem administra o salão.
CREATE OR REPLACE FUNCTION public.docs_save_template(p_salon uuid, p_template uuid, p_kind text, p_name text, p_title text, p_body text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE t doc_templates; v int;
BEGIN
  PERFORM public.docs_require(p_salon, true);
  IF p_kind NOT IN ('consent','service_contract','image_authorization','pickup_authorization','receipt','other') THEN RAISE EXCEPTION 'invalid_kind'; END IF;
  IF p_title IS NULL OR length(btrim(p_title)) NOT BETWEEN 2 AND 160 OR p_body IS NULL OR length(p_body) NOT BETWEEN 10 AND 30000 THEN RAISE EXCEPTION 'invalid_document'; END IF;
  IF p_template IS NULL THEN
    INSERT INTO doc_templates(salon_id, kind, name) VALUES (p_salon, p_kind, btrim(p_name)) RETURNING * INTO t;
    v := 1;
  ELSE
    SELECT * INTO t FROM doc_templates WHERE id = p_template AND salon_id = p_salon FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'template_not_found'; END IF;
    v := t.current_version + 1;
    UPDATE doc_templates SET kind = p_kind, name = btrim(p_name), current_version = v, updated_at = now() WHERE id = t.id;
  END IF;
  INSERT INTO doc_template_versions(template_id, version, salon_id, title, body) VALUES (t.id, v, p_salon, btrim(p_title), p_body);
  RETURN jsonb_build_object('id', t.id, 'version', v);
END $$;

CREATE OR REPLACE FUNCTION public.docs_archive_template(p_salon uuid, p_template uuid, p_archived boolean)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  PERFORM public.docs_require(p_salon, true);
  UPDATE doc_templates SET archived = coalesce(p_archived, true), updated_at = now() WHERE id = p_template AND salon_id = p_salon;
  IF NOT FOUND THEN RAISE EXCEPTION 'template_not_found'; END IF;
  RETURN coalesce(p_archived, true);
END $$;

CREATE OR REPLACE FUNCTION public.docs_list_templates(p_salon uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  PERFORM public.docs_require(p_salon, false);
  RETURN coalesce((SELECT jsonb_agg(jsonb_build_object('id', t.id, 'kind', t.kind, 'name', t.name, 'version', t.current_version,
      'archived', t.archived, 'title', v.title, 'body', v.body, 'updated_at', t.updated_at) ORDER BY t.archived, t.name)
    FROM doc_templates t JOIN doc_template_versions v ON v.template_id = t.id AND v.version = t.current_version
   WHERE t.salon_id = p_salon), '[]'::jsonb);
END $$;

-- Preenche os marcadores com dados do salão, do cliente e (se houver) do agendamento e do animal/veículo.
CREATE OR REPLACE FUNCTION public.docs_render(p_salon uuid, p_client uuid, p_text text, p_appointment uuid, p_asset uuid)
RETURNS text LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE s record; c record; a record; x record; r text := p_text;
BEGIN
  SELECT name INTO s FROM salons WHERE id = p_salon;
  SELECT name, phone, email INTO c FROM clients WHERE id = p_client AND salon_id = p_salon;
  r := replace(r, '{{estabelecimento}}', coalesce(s.name, ''));
  r := replace(r, '{{cliente}}', coalesce(c.name, ''));
  r := replace(r, '{{telefone}}', coalesce(c.phone, ''));
  r := replace(r, '{{email}}', coalesce(c.email, ''));
  r := replace(r, '{{data}}', to_char(now() AT TIME ZONE 'America/Sao_Paulo', 'DD/MM/YYYY'));
  IF p_appointment IS NOT NULL THEN
    EXECUTE 'SELECT date, start_time FROM public.appointments WHERE id = $1 AND salon_id = $2' INTO a USING p_appointment, p_salon;
    r := replace(r, '{{agendamento}}', coalesce(to_char(a.date, 'DD/MM/YYYY') || ' às ' || to_char(a.start_time, 'HH24:MI'), ''));
  END IF;
  IF p_asset IS NOT NULL AND to_regclass('public.crm_assets') IS NOT NULL THEN
    EXECUTE 'SELECT kind, label, detail FROM public.crm_assets WHERE id = $1 AND salon_id = $2' INTO x USING p_asset, p_salon;
    r := replace(r, '{{animal}}', CASE WHEN x.kind = 'pets' THEN coalesce(x.label || ' (' || x.detail || ')', '') ELSE '' END);
    r := replace(r, '{{veiculo}}', CASE WHEN x.kind = 'veiculos' THEN coalesce(x.label || ' — placa ' || x.detail, '') ELSE '' END);
  END IF;
  -- Marcadores sem dado ficam vazios (nunca aparecem "{{...}}" para o cliente).
  RETURN regexp_replace(r, '\{\{[a-z_]+\}\}', '', 'g');
END $$;

-- Documentos ------------------------------------------------------------------------------------------------------
-- Emite rascunho para o cliente a partir de modelo (texto congelado) ou texto avulso. Equipe do salão.
CREATE OR REPLACE FUNCTION public.docs_issue(p_salon uuid, p_client uuid, p_template uuid, p_title text, p_body text,
  p_appointment uuid DEFAULT NULL, p_asset uuid DEFAULT NULL)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v record; v_kind text := 'other'; v_title text := btrim(coalesce(p_title, '')); v_body text := p_body; v_version int; v_id uuid; v_ok boolean;
BEGIN
  PERFORM public.docs_require(p_salon, false);
  IF NOT EXISTS (SELECT 1 FROM clients WHERE id = p_client AND salon_id = p_salon) THEN RAISE EXCEPTION 'client_not_found'; END IF;
  IF p_template IS NOT NULL THEN
    SELECT t.kind, t.current_version, tv.title, tv.body INTO v FROM doc_templates t
      JOIN doc_template_versions tv ON tv.template_id = t.id AND tv.version = t.current_version
     WHERE t.id = p_template AND t.salon_id = p_salon AND NOT t.archived;
    IF NOT FOUND THEN RAISE EXCEPTION 'template_not_found'; END IF;
    v_kind := v.kind; v_version := v.current_version;
    IF v_title = '' THEN v_title := v.title; END IF;
    v_body := coalesce(nullif(p_body, ''), v.body);
  END IF;
  -- Vínculos opcionais precisam ser do mesmo cliente e salão.
  IF p_appointment IS NOT NULL THEN
    EXECUTE 'SELECT EXISTS (SELECT 1 FROM public.appointments WHERE id = $1 AND salon_id = $2 AND client_id = $3)' INTO v_ok USING p_appointment, p_salon, p_client;
    IF NOT v_ok THEN RAISE EXCEPTION 'cross_tenant_crm'; END IF;
  END IF;
  IF p_asset IS NOT NULL THEN
    IF to_regclass('public.crm_assets') IS NULL THEN RAISE EXCEPTION 'cross_tenant_crm'; END IF;
    EXECUTE 'SELECT EXISTS (SELECT 1 FROM public.crm_assets WHERE id = $1 AND salon_id = $2 AND client_id = $3)' INTO v_ok USING p_asset, p_salon, p_client;
    IF NOT v_ok THEN RAISE EXCEPTION 'cross_tenant_crm'; END IF;
  END IF;
  v_body := public.docs_render(p_salon, p_client, coalesce(v_body, ''), p_appointment, p_asset);
  v_title := public.docs_render(p_salon, p_client, v_title, p_appointment, p_asset);
  IF length(v_title) NOT BETWEEN 2 AND 160 OR length(v_body) NOT BETWEEN 10 AND 40000 THEN RAISE EXCEPTION 'invalid_document'; END IF;
  INSERT INTO client_documents(salon_id, client_id, template_id, template_version, kind, title, body, content_hash, appointment_id, asset_id)
  VALUES (p_salon, p_client, p_template, v_version, v_kind, v_title, v_body, public.docs_hash(v_title, v_body), p_appointment, p_asset)
  RETURNING id INTO v_id;
  PERFORM public.docs_log(v_id, p_salon, 'created');
  RETURN v_id;
END $$;

-- Gera (ou renova) o link de aceite. Devolve o token UMA vez; o banco guarda só o hash. Prazo 1–30 dias.
CREATE OR REPLACE FUNCTION public.docs_send(p_salon uuid, p_document uuid, p_days int DEFAULT 7)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE d client_documents; v_token text; v_exp timestamptz := now() + make_interval(days => least(greatest(coalesce(p_days, 7), 1), 30));
BEGIN
  PERFORM public.docs_require(p_salon, false);
  SELECT * INTO d FROM client_documents WHERE id = p_document AND salon_id = p_salon FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'document_not_found'; END IF;
  IF d.status NOT IN ('draft','sent') THEN RAISE EXCEPTION 'document_locked'; END IF;
  -- 32 bytes aleatórios (dois uuid v4 sem hífen = 244 bits de entropia), hexadecimal.
  v_token := replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', '');
  UPDATE client_documents SET status = 'sent', token_hash = encode(sha256(convert_to(v_token, 'UTF8')), 'hex'),
    token_expires_at = v_exp, sent_at = coalesce(sent_at, now()) WHERE id = d.id;
  PERFORM public.docs_log(d.id, p_salon, CASE WHEN d.status = 'sent' THEN 'link_renewed' ELSE 'sent' END);
  RETURN jsonb_build_object('token', v_token, 'expires_at', v_exp);
END $$;

CREATE OR REPLACE FUNCTION public.docs_cancel(p_salon uuid, p_document uuid, p_reason text)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE d client_documents;
BEGIN
  PERFORM public.docs_require(p_salon, false);
  SELECT * INTO d FROM client_documents WHERE id = p_document AND salon_id = p_salon FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'document_not_found'; END IF;
  IF d.status NOT IN ('draft','sent') THEN RAISE EXCEPTION 'document_locked'; END IF;
  IF p_reason IS NULL OR length(btrim(p_reason)) < 3 THEN RAISE EXCEPTION 'reason_required'; END IF;
  UPDATE client_documents SET status = 'cancelled', token_hash = NULL, cancelled_reason = left(btrim(p_reason), 500) WHERE id = d.id;
  PERFORM public.docs_log(d.id, p_salon, 'cancelled', p_reason);
  RETURN true;
END $$;

CREATE OR REPLACE FUNCTION public.docs_list_for_client(p_salon uuid, p_client uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  PERFORM public.docs_require(p_salon, false);
  RETURN coalesce((SELECT jsonb_agg(jsonb_build_object('id', d.id, 'kind', d.kind, 'title', d.title, 'status',
      CASE WHEN d.status = 'sent' AND d.token_expires_at < now() THEN 'expired' ELSE d.status END,
      'content_hash', d.content_hash, 'created_at', d.created_at, 'sent_at', d.sent_at, 'accepted_at', d.accepted_at,
      'accepted_name', d.accepted_name, 'token_expires_at', d.token_expires_at, 'template_version', d.template_version,
      'appointment_id', d.appointment_id, 'asset_id', d.asset_id, 'body', d.body,
      'events', (SELECT coalesce(jsonb_agg(jsonb_build_object('action', e.action, 'at', e.created_at, 'detail', e.detail) ORDER BY e.created_at), '[]'::jsonb)
                   FROM client_document_events e WHERE e.document_id = d.id)) ORDER BY d.created_at DESC)
    FROM client_documents d WHERE d.salon_id = p_salon AND d.client_id = p_client), '[]'::jsonb);
END $$;

-- Lado público (anon, rota /documento/:token). Só pelo token; nunca lista nada além do documento do link.
CREATE OR REPLACE FUNCTION public.docs_public_get(p_token text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE d client_documents; v_salon text;
BEGIN
  IF p_token IS NULL OR p_token !~ '^[0-9a-f]{64}$' THEN RAISE EXCEPTION 'invalid_link'; END IF;
  SELECT * INTO d FROM client_documents WHERE token_hash = encode(sha256(convert_to(p_token, 'UTF8')), 'hex');
  IF NOT FOUND THEN RAISE EXCEPTION 'invalid_link'; END IF;
  SELECT name INTO v_salon FROM salons WHERE id = d.salon_id;
  IF d.status = 'sent' AND d.token_expires_at < now() THEN RAISE EXCEPTION 'link_expired'; END IF;
  IF d.status = 'sent' THEN PERFORM public.docs_log(d.id, d.salon_id, 'viewed'); END IF;
  -- Nome do cliente só como iniciais (o link pode ser repassado); o texto do documento já é o que ele vai aceitar.
  RETURN jsonb_build_object('title', d.title, 'body', d.body, 'salon', v_salon, 'status', d.status, 'content_hash', d.content_hash,
    'accepted_at', d.accepted_at, 'expires_at', d.token_expires_at,
    'client_initials', (SELECT string_agg(left(w, 1), '') FROM regexp_split_to_table((SELECT name FROM clients WHERE id = d.client_id), '\s+') w WHERE w <> ''));
END $$;

-- Aceite ou recusa pelo cliente. Exige o hash exibido (o texto não mudou) e o nome completo do titular do cadastro.
CREATE OR REPLACE FUNCTION public.docs_public_answer(p_token text, p_hash text, p_accept boolean, p_name text,
  p_ip text DEFAULT NULL, p_user_agent text DEFAULT NULL, p_reason text DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE d client_documents; v_client text; norm text;
BEGIN
  IF p_token IS NULL OR p_token !~ '^[0-9a-f]{64}$' THEN RAISE EXCEPTION 'invalid_link'; END IF;
  SELECT * INTO d FROM client_documents WHERE token_hash = encode(sha256(convert_to(p_token, 'UTF8')), 'hex') FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'invalid_link'; END IF;
  IF d.status <> 'sent' THEN RAISE EXCEPTION 'already_answered'; END IF;
  IF d.token_expires_at < now() THEN RAISE EXCEPTION 'link_expired'; END IF;
  IF p_hash IS DISTINCT FROM d.content_hash THEN RAISE EXCEPTION 'stale_version'; END IF;
  SELECT name INTO v_client FROM clients WHERE id = d.client_id;
  norm := lower(regexp_replace(btrim(coalesce(p_name, '')), '\s+', ' ', 'g'));
  IF length(norm) < 3 OR norm <> lower(regexp_replace(btrim(coalesce(v_client, '')), '\s+', ' ', 'g')) THEN RAISE EXCEPTION 'name_mismatch'; END IF;
  IF p_accept THEN
    UPDATE client_documents SET status = 'accepted', accepted_at = now(), accepted_name = left(btrim(p_name), 160),
      accepted_ip = left(p_ip, 64), accepted_user_agent = left(p_user_agent, 400), token_hash = NULL WHERE id = d.id;
    PERFORM public.docs_log(d.id, d.salon_id, 'accepted', 'Aceite eletrônico pelo link');
  ELSE
    UPDATE client_documents SET status = 'declined', declined_reason = left(nullif(btrim(coalesce(p_reason, '')), ''), 500),
      accepted_ip = left(p_ip, 64), accepted_user_agent = left(p_user_agent, 400), token_hash = NULL WHERE id = d.id;
    PERFORM public.docs_log(d.id, d.salon_id, 'declined', p_reason);
  END IF;
  RETURN jsonb_build_object('status', CASE WHEN p_accept THEN 'accepted' ELSE 'declined' END, 'at', now());
END $$;

-- Correção da fusão (2200, ainda não aplicada em produção): crm_merge_live_references só enxergava FKs de UMA coluna para
-- clients(id). Tabelas com FK composta (salon_id, client_id) → clients(salon_id, id) — crm_assets (2000) e client_documents —
-- ficavam de fora: a fusão não as movia e a prévia não acusava. Passa a reportar a coluna que aponta para clients.id.
CREATE OR REPLACE FUNCTION public.crm_merge_live_references()
RETURNS TABLE(tbl text, col text) LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT c.conrelid::regclass::text, a.attname::text
    FROM pg_constraint c
    CROSS JOIN LATERAL generate_subscripts(c.conkey, 1) k(i)
    JOIN pg_attribute fa ON fa.attrelid = c.confrelid AND fa.attnum = c.confkey[k.i] AND fa.attname = 'id'
    JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = c.conkey[k.i]
   WHERE c.contype = 'f' AND c.confrelid = 'public.clients'::regclass;
$$;
REVOKE ALL ON FUNCTION public.crm_merge_live_references() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.crm_merge_live_references() TO service_role;

-- Fusão de cadastros (2200): documentos passam ao principal com o texto intacto (via gatilho que respeita crm.merging).
DO $m$
DECLARE v_def text; v_new text;
BEGIN
  IF to_regprocedure('public.crm_merge_reference_map()') IS NOT NULL
     AND position('client_documents' IN pg_get_functiondef('public.crm_merge_reference_map()'::regprocedure)) = 0 THEN
    v_def := pg_get_functiondef('public.crm_merge_reference_map()'::regprocedure);
    v_new := replace(v_def, $a$('clients','merged_into','self'),$a$, $b$('clients','merged_into','self'), ('client_documents','client_id','move'),$b$);
    IF v_new = v_def THEN RAISE EXCEPTION 'docs_patch_failed: crm_merge_reference_map'; END IF;
    EXECUTE v_new;
  END IF;
END $m$;

-- Catálogo: módulo documentos passa a disponível (tem tela e regras). Mantém dependências do seed.
UPDATE public.business_modules SET status = 'available', paths = ARRAY['/admin/documents'],
  description = 'Modelos versionados, emissão por cliente e aceite eletrônico por link.', updated_at = now()
 WHERE key = 'documentos' AND status = 'planned';

-- Permissões
ALTER TABLE public.doc_templates ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.doc_template_versions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.client_documents ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.client_document_events ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.doc_templates, public.doc_template_versions, public.client_documents, public.client_document_events FROM PUBLIC, anon, authenticated;
-- Leitura direta pela equipe (painel); escrita só pelas RPCs. O token_hash nunca é exposto (coluna revogada).
GRANT SELECT ON public.doc_templates, public.doc_template_versions, public.client_document_events TO authenticated;
GRANT SELECT (id, salon_id, client_id, template_id, template_version, kind, title, body, content_hash, appointment_id, asset_id, status,
  token_expires_at, sent_at, accepted_at, accepted_name, declined_reason, cancelled_reason, created_by, created_at, updated_at)
  ON public.client_documents TO authenticated;
GRANT ALL ON public.doc_templates, public.doc_template_versions, public.client_documents, public.client_document_events TO service_role;
DROP POLICY IF EXISTS doc_templates_read ON public.doc_templates;
CREATE POLICY doc_templates_read ON public.doc_templates FOR SELECT TO authenticated USING (public.salon_staff_can_read(salon_id));
DROP POLICY IF EXISTS doc_template_versions_read ON public.doc_template_versions;
CREATE POLICY doc_template_versions_read ON public.doc_template_versions FOR SELECT TO authenticated USING (public.salon_staff_can_read(salon_id));
DROP POLICY IF EXISTS client_documents_read ON public.client_documents;
CREATE POLICY client_documents_read ON public.client_documents FOR SELECT TO authenticated USING (public.salon_staff_can_read(salon_id));
DROP POLICY IF EXISTS client_document_events_read ON public.client_document_events;
CREATE POLICY client_document_events_read ON public.client_document_events FOR SELECT TO authenticated USING (public.salon_staff_can_read(salon_id));

REVOKE ALL ON FUNCTION public.docs_immutable(), public.client_documents_guard(), public.docs_hash(text, text), public.docs_log(uuid, uuid, text, text),
  public.docs_require(uuid, boolean), public.docs_render(uuid, uuid, text, uuid, uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.docs_save_template(uuid, uuid, text, text, text, text), public.docs_archive_template(uuid, uuid, boolean),
  public.docs_list_templates(uuid), public.docs_issue(uuid, uuid, uuid, text, text, uuid, uuid), public.docs_send(uuid, uuid, int),
  public.docs_cancel(uuid, uuid, text), public.docs_list_for_client(uuid, uuid),
  public.docs_public_get(text), public.docs_public_answer(text, text, boolean, text, text, text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.docs_save_template(uuid, uuid, text, text, text, text), public.docs_archive_template(uuid, uuid, boolean),
  public.docs_list_templates(uuid), public.docs_issue(uuid, uuid, uuid, text, text, uuid, uuid), public.docs_send(uuid, uuid, int),
  public.docs_cancel(uuid, uuid, text), public.docs_list_for_client(uuid, uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.docs_public_get(text), public.docs_public_answer(text, text, boolean, text, text, text, text) TO anon, authenticated;

COMMIT;

-- Rollback (manual, preservar evidências antes):
--  UPDATE public.business_modules SET status = 'planned', paths = '{}' WHERE key = 'documentos';
--  recriar crm_merge_reference_map sem client_documents (se 2200 aplicada);
--  DROP FUNCTION public.docs_public_answer(text,text,boolean,text,text,text,text), public.docs_public_get(text), public.docs_list_for_client(uuid,uuid),
--    public.docs_cancel(uuid,uuid,text), public.docs_send(uuid,uuid,int), public.docs_issue(uuid,uuid,uuid,text,text,uuid,uuid),
--    public.docs_render(uuid,uuid,text,uuid,uuid), public.docs_list_templates(uuid), public.docs_archive_template(uuid,uuid,boolean),
--    public.docs_save_template(uuid,uuid,text,text,text,text), public.docs_require(uuid,boolean), public.docs_log(uuid,uuid,text,text),
--    public.docs_hash(text,text), public.client_documents_guard(), public.docs_immutable();
--  DROP TABLE public.client_document_events, public.client_documents, public.doc_template_versions, public.doc_templates;
