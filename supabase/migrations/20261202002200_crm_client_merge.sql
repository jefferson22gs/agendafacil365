-- CRM — fusão auditável de cadastros duplicados (mesmo estabelecimento).
--  * Nada é unido automaticamente. crm_merge_candidates só SUGERE pares (telefone pela chave de produção portal_phone_key,
--    e-mail normalizado ou nome igual); pessoas diferentes podem compartilhar contato — a decisão é sempre do gestor.
--  * crm_merge_preview mostra os dois cadastros lado a lado, o inventário de tudo que aponta para o cadastro a ser
--    absorvido e os conflitos, e devolve uma "versão" (hash dos dois cadastros). crm_merge_clients exige essa versão:
--    se algo mudou desde a prévia, recusa (stale_preview) e pede nova conferência.
--  * Execução no servidor, numa transação, com trava por salão e idempotência pela chave da requisição. Falha = nada muda.
--  * O cadastro absorvido NÃO é apagado: fica marcado como fundido (merged_into) e some das listas; os dados dele ficam
--    gravados em crm_client_merges.absorbed_snapshot. Fatos históricos (agendamentos, pagamentos, mensagens) mudam só o
--    apontamento do cliente; valores, datas, autoria e textos permanecem.
--  * Regras de proteção:
--      - Delegações (2100): ATIVAS/pendentes/aprovadas que envolvem o absorvido são revogadas com motivo (não migram nem
--        se ampliam); revogadas/rejeitadas ficam como estão (histórico preservado). Representante e representado nunca
--        são trocados. Com delegação ativa envolvendo os dois cadastros, a fusão é recusada até revogar manualmente.
--      - Marketing: nunca cria consentimento. Opt-out vence (se qualquer um tinha opt-out, o principal fica com opt-out);
--        consentimento só permanece se o PRINCIPAL já tinha e nenhum dos dois tinha opt-out.
--      - Vínculos entre os dois cadastros viram autovínculo e são descartados (registrados no snapshot);
--        vínculos repetidos do mesmo tipo são consolidados sem ampliar permissões (can_book/receives_notices = E lógico).
--      - Campos personalizados: em conflito fica o valor do principal; o do absorvido vai para o snapshot.
--      - Linhas com unicidade por cliente (pontos de fidelidade, métricas, inscrição na mesma aula) são somadas ou
--        consolidadas sem duplicar; inscrição repetida na mesma aula é mantida só uma vez.
--  * Desfazer: não há desfazer automático. O snapshot registra o estado anterior para correção manual; após novas
--    operações no cadastro principal, separar de novo exige revisão humana.
-- Aditiva: só coluna nova em clients (merged_into, nula) e tabela de auditoria.
BEGIN;

ALTER TABLE public.clients ADD COLUMN IF NOT EXISTS merged_into uuid REFERENCES public.clients(id) ON DELETE SET NULL;
ALTER TABLE public.clients ADD COLUMN IF NOT EXISTS merged_at timestamptz;
CREATE INDEX IF NOT EXISTS clients_merged_into ON public.clients(merged_into) WHERE merged_into IS NOT NULL;

CREATE TABLE IF NOT EXISTS public.crm_client_merges (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  salon_id uuid NOT NULL REFERENCES public.salons(id) ON DELETE CASCADE,
  kept_client_id uuid NOT NULL REFERENCES public.clients(id),
  absorbed_client_id uuid NOT NULL REFERENCES public.clients(id),
  request_key text NOT NULL CHECK (request_key ~ '^[A-Za-z0-9_-]{16,80}$'),
  actor uuid NOT NULL,
  reason text CHECK (reason IS NULL OR length(reason) <= 300),
  kept_snapshot jsonb NOT NULL,
  absorbed_snapshot jsonb NOT NULL,
  moved jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (salon_id, request_key),
  UNIQUE (absorbed_client_id)
);

-- Tabelas que apontam para clients(id) e o que fazer com cada uma. Mantida aqui (fonte única) e conferida pelo teste
-- contra o catálogo do banco: uma FK nova para clients sem entrada nesta lista faz a fusão recusar (unknown_reference).
CREATE OR REPLACE FUNCTION public.crm_merge_reference_map()
RETURNS TABLE(tbl text, col text, mode text) LANGUAGE sql IMMUTABLE AS $$
  VALUES
    ('appointments','client_id','move'), ('chatbot_conversations','client_id','move'), ('client_credits','client_id','move'),
    ('client_email_outbox','client_id','move'), ('client_gallery','client_id','move'), ('client_metrics','client_id','unique_drop'),
    ('client_relationships','client_id','relationship'), ('client_relationships','related_client_id','relationship'),
    ('crm_assets','client_id','move'), ('crm_client_field_values','client_id','custom_fields'), ('crm_client_tags','client_id','unique_drop_tag'),
    ('crm_deals','client_id','move'), ('crm_delegations','delegate_client_id','delegation'), ('crm_delegations','represented_client_id','delegation'),
    ('crm_tasks','client_id','move'), ('group_enrollments','client_id','unique_drop_enrollment'), ('lookbook_items','client_id','move'),
    ('lookbook_likes','client_id','unique_drop_like'), ('loyalty_points','client_id','sum_points'), ('loyalty_redemptions','client_id','move'),
    ('loyalty_transactions','client_id','move'), ('notifications','client_id','move'), ('package_orders','client_id','move'),
    ('payments','client_id','move'), ('procedure_return_alerts','client_id','move'), ('product_sales','client_id','move'),
    ('push_subscriptions','client_id','move'), ('referral_codes','client_id','move'), ('referrals','referee_id','move'),
    ('referrals','referrer_id','move'), ('reviews','client_id','move'), ('waitlist','client_id','move'), ('whatsapp_logs','client_id','move'),
    ('clients','merged_into','self'),
    ('crm_client_merges','kept_client_id','audit'), ('crm_client_merges','absorbed_client_id','audit');
$$;

-- FKs reais para clients (só public, só tabelas que existem).
CREATE OR REPLACE FUNCTION public.crm_merge_live_references()
RETURNS TABLE(tbl text, col text) LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT c.conrelid::regclass::text, a.attname::text
    FROM pg_constraint c JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = c.conkey[1]
   WHERE c.contype = 'f' AND c.confrelid = 'public.clients'::regclass AND cardinality(c.conkey) = 1;
$$;

CREATE OR REPLACE FUNCTION public.crm_merge_version(p_a uuid, p_b uuid)
RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT md5(coalesce((SELECT string_agg(to_jsonb(c)::text || coalesce(c.updated_at::text, ''), '|' ORDER BY c.id)
                         FROM clients c WHERE c.id IN (p_a, p_b)), ''));
$$;

-- Sugestões: pares do mesmo salão com telefone (chave) ou e-mail igual, ou nome idêntico. Nunca une.
CREATE OR REPLACE FUNCTION public.crm_merge_candidates(p_salon uuid, p_limit int DEFAULT 50)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT public.tenant_can_manage(p_salon) THEN RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501'; END IF;
  IF NOT public.tenant_has_module(p_salon, 'crm') THEN RAISE EXCEPTION 'module_disabled'; END IF;
  RETURN coalesce((SELECT jsonb_agg(x) FROM (
    SELECT jsonb_build_object('a', a.id, 'b', b.id, 'a_name', a.name, 'b_name', b.name,
      'reasons', to_jsonb(array_remove(ARRAY[
         CASE WHEN length(public.portal_phone_key(coalesce(a.phone_normalized, a.phone))) BETWEEN 10 AND 11
               AND public.portal_phone_key(coalesce(a.phone_normalized, a.phone)) = public.portal_phone_key(coalesce(b.phone_normalized, b.phone)) THEN 'phone' END,
         CASE WHEN nullif(lower(btrim(a.email)), '') = nullif(lower(btrim(b.email)), '') THEN 'email' END,
         CASE WHEN lower(btrim(a.name)) = lower(btrim(b.name)) THEN 'name' END], NULL))) x
      FROM clients a JOIN clients b ON b.salon_id = a.salon_id AND b.id > a.id AND b.merged_into IS NULL
     WHERE a.salon_id = p_salon AND a.merged_into IS NULL
       AND ((length(public.portal_phone_key(coalesce(a.phone_normalized, a.phone))) BETWEEN 10 AND 11
             AND public.portal_phone_key(coalesce(a.phone_normalized, a.phone)) = public.portal_phone_key(coalesce(b.phone_normalized, b.phone)))
         OR nullif(lower(btrim(a.email)), '') = nullif(lower(btrim(b.email)), '')
         OR lower(btrim(a.name)) = lower(btrim(b.name)))
     ORDER BY a.name, a.id LIMIT greatest(1, least(coalesce(p_limit, 50), 200))) q), '[]'::jsonb);
END $$;

-- Prévia: lado a lado, inventário de referências do absorvido, conflitos e a versão a confirmar.
CREATE OR REPLACE FUNCTION public.crm_merge_preview(p_salon uuid, p_keep uuid, p_absorb uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE k clients; a clients; r record; v_inv jsonb := '{}'::jsonb; v_n bigint; v_conf jsonb := '[]'::jsonb; v_unknown text[];
BEGIN
  IF NOT public.tenant_can_manage(p_salon) THEN RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501'; END IF;
  IF NOT public.tenant_has_module(p_salon, 'crm') THEN RAISE EXCEPTION 'module_disabled'; END IF;
  IF p_keep = p_absorb THEN RAISE EXCEPTION 'same_client'; END IF;
  SELECT * INTO k FROM clients WHERE id = p_keep AND salon_id = p_salon;
  SELECT * INTO a FROM clients WHERE id = p_absorb AND salon_id = p_salon;
  IF k.id IS NULL OR a.id IS NULL THEN RAISE EXCEPTION 'client_not_found'; END IF;
  IF k.merged_into IS NOT NULL OR a.merged_into IS NOT NULL THEN RAISE EXCEPTION 'already_merged'; END IF;

  SELECT array_agg(l.tbl || '.' || l.col) INTO v_unknown FROM public.crm_merge_live_references() l
   WHERE NOT EXISTS (SELECT 1 FROM public.crm_merge_reference_map() m WHERE m.tbl = l.tbl AND m.col = l.col);
  FOR r IN SELECT l.tbl, l.col FROM public.crm_merge_live_references() l WHERE l.tbl <> 'clients' LOOP
    EXECUTE format('SELECT count(*) FROM public.%I WHERE %I = $1', r.tbl, r.col) INTO v_n USING p_absorb;
    IF v_n > 0 THEN v_inv := v_inv || jsonb_build_object(r.tbl || '.' || r.col, v_n); END IF;
  END LOOP;

  IF EXISTS (SELECT 1 FROM crm_delegations d WHERE d.salon_id = p_salon AND d.status IN ('pending','approved','active')
               AND (d.represented_client_id IN (p_keep, p_absorb) AND d.delegate_client_id IN (p_keep, p_absorb))) THEN
    v_conf := v_conf || jsonb_build_array(jsonb_build_object('type', 'delegation_between_both', 'blocking', true));
  END IF;
  IF EXISTS (SELECT 1 FROM crm_delegations d WHERE d.salon_id = p_salon AND d.status IN ('pending','approved','active')
               AND (d.represented_client_id = p_absorb OR d.delegate_client_id = p_absorb)) THEN
    v_conf := v_conf || jsonb_build_array(jsonb_build_object('type', 'delegations_will_be_revoked', 'blocking', false,
      'count', (SELECT count(*) FROM crm_delegations d WHERE d.salon_id = p_salon AND d.status IN ('pending','approved','active')
                  AND (d.represented_client_id = p_absorb OR d.delegate_client_id = p_absorb))));
  END IF;
  IF coalesce(k.marketing_opt_out, false) <> coalesce(a.marketing_opt_out, false) OR (k.marketing_consent_at IS NULL) <> (a.marketing_consent_at IS NULL) THEN
    v_conf := v_conf || jsonb_build_array(jsonb_build_object('type', 'marketing_preferences_differ', 'blocking', false,
      'result', CASE WHEN coalesce(k.marketing_opt_out, false) OR coalesce(a.marketing_opt_out, false) THEN 'opt_out'
                     WHEN k.marketing_consent_at IS NOT NULL THEN 'keep_consent' ELSE 'no_consent' END));
  END IF;
  IF EXISTS (SELECT 1 FROM crm_client_field_values x JOIN crm_client_field_values y ON y.field_id = x.field_id AND y.client_id = p_keep
              WHERE x.client_id = p_absorb AND x.value <> y.value) THEN
    v_conf := v_conf || jsonb_build_array(jsonb_build_object('type', 'custom_field_values_differ', 'blocking', false, 'result', 'keep_main'));
  END IF;
  IF coalesce(array_length(v_unknown, 1), 0) > 0 THEN
    v_conf := v_conf || jsonb_build_array(jsonb_build_object('type', 'unknown_reference', 'blocking', true, 'tables', to_jsonb(v_unknown)));
  END IF;

  RETURN jsonb_build_object(
    'keep', jsonb_build_object('id', k.id, 'name', k.name, 'phone', k.phone, 'email', k.email, 'birth_date', k.birth_date, 'notes', k.notes, 'created_at', k.created_at,
                               'marketing_opt_out', coalesce(k.marketing_opt_out, false), 'marketing_consent', k.marketing_consent_at IS NOT NULL),
    'absorb', jsonb_build_object('id', a.id, 'name', a.name, 'phone', a.phone, 'email', a.email, 'birth_date', a.birth_date, 'notes', a.notes, 'created_at', a.created_at,
                                 'marketing_opt_out', coalesce(a.marketing_opt_out, false), 'marketing_consent', a.marketing_consent_at IS NOT NULL),
    'references', v_inv, 'conflicts', v_conf, 'version', public.crm_merge_version(p_keep, p_absorb),
    'blocked', EXISTS (SELECT 1 FROM jsonb_array_elements(v_conf) e WHERE (e->>'blocking')::boolean));
END $$;

CREATE OR REPLACE FUNCTION public.crm_merge_clients(p_salon uuid, p_keep uuid, p_absorb uuid, p_version text, p_request_key text, p_reason text DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE k clients; a clients; m crm_client_merges; v_prev jsonb; r record; v_n bigint; v_moved jsonb := '{}'::jsonb; v_fields jsonb; v_rels jsonb;
  v_opt boolean; v_consent timestamptz; v_id uuid;
BEGIN
  IF NOT public.tenant_can_manage(p_salon) THEN RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501'; END IF;
  IF NOT public.tenant_has_module(p_salon, 'crm') THEN RAISE EXCEPTION 'module_disabled'; END IF;
  IF p_request_key IS NULL OR p_request_key !~ '^[A-Za-z0-9_-]{16,80}$' THEN RAISE EXCEPTION 'invalid_request_key'; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('crm-merge:' || p_salon::text, 0));
  -- Repetição da mesma requisição: devolve o resultado já gravado.
  SELECT * INTO m FROM crm_client_merges WHERE salon_id = p_salon AND request_key = p_request_key;
  IF FOUND THEN
    IF m.kept_client_id <> p_keep OR m.absorbed_client_id <> p_absorb THEN RAISE EXCEPTION 'request_key_reused'; END IF;
    RETURN jsonb_build_object('merge_id', m.id, 'duplicate', true, 'moved', m.moved);
  END IF;
  IF p_keep = p_absorb THEN RAISE EXCEPTION 'same_client'; END IF;
  SELECT * INTO k FROM clients WHERE id = p_keep AND salon_id = p_salon FOR UPDATE;
  SELECT * INTO a FROM clients WHERE id = p_absorb AND salon_id = p_salon FOR UPDATE;
  IF k.id IS NULL OR a.id IS NULL THEN RAISE EXCEPTION 'client_not_found'; END IF;
  IF k.merged_into IS NOT NULL OR a.merged_into IS NOT NULL THEN RAISE EXCEPTION 'already_merged'; END IF;
  IF p_version IS DISTINCT FROM public.crm_merge_version(p_keep, p_absorb) THEN RAISE EXCEPTION 'stale_preview'; END IF;
  v_prev := public.crm_merge_preview(p_salon, p_keep, p_absorb);
  IF (v_prev->>'blocked')::boolean THEN RAISE EXCEPTION 'merge_blocked'; END IF;

  -- Delegações vivas que envolvem o absorvido: revogadas (nunca migradas). Histórico preservado.
  UPDATE crm_delegations SET status = 'revoked', revoked_by = auth.uid(), revoked_at = now(),
         revoke_reason = 'Cadastro unido a outro (fusão de duplicados)', accept_code_hash = NULL, accept_code_expires_at = NULL
   WHERE salon_id = p_salon AND status IN ('pending','approved','active') AND (represented_client_id = p_absorb OR delegate_client_id = p_absorb);
  GET DIAGNOSTICS v_n = ROW_COUNT;
  IF v_n > 0 THEN v_moved := v_moved || jsonb_build_object('crm_delegations.revoked', v_n); END IF;
  INSERT INTO crm_delegation_events(delegation_id, salon_id, action, actor, detail)
  SELECT id, salon_id, 'revoked', auth.uid(), 'fusão de cadastros' FROM crm_delegations
   WHERE salon_id = p_salon AND revoked_at >= now() - interval '1 second' AND revoke_reason = 'Cadastro unido a outro (fusão de duplicados)'
     AND (represented_client_id = p_absorb OR delegate_client_id = p_absorb);
  -- Delegações já encerradas do absorvido continuam apontando para ele (fato histórico, cadastro não é apagado).

  -- Vínculos: guarda os do absorvido no snapshot; descarta autovínculo; consolida repetidos sem ampliar permissões.
  SELECT coalesce(jsonb_agg(to_jsonb(x)), '[]'::jsonb) INTO v_rels FROM client_relationships x
   WHERE x.salon_id = p_salon AND (x.client_id = p_absorb OR x.related_client_id = p_absorb);
  DELETE FROM client_relationships WHERE salon_id = p_salon
     AND ((client_id = p_absorb AND related_client_id = p_keep) OR (client_id = p_keep AND related_client_id = p_absorb));
  UPDATE client_relationships k2 SET can_book = k2.can_book AND x.can_book, receives_notices = k2.receives_notices AND x.receives_notices
    FROM client_relationships x
   WHERE x.salon_id = p_salon AND k2.salon_id = p_salon AND x.kind = k2.kind
     AND ((x.client_id = p_absorb AND k2.client_id = p_keep AND x.related_client_id = k2.related_client_id)
       OR (x.related_client_id = p_absorb AND k2.related_client_id = p_keep AND x.client_id = k2.client_id));
  DELETE FROM client_relationships x WHERE x.salon_id = p_salon AND (
       (x.client_id = p_absorb AND EXISTS (SELECT 1 FROM client_relationships k2 WHERE k2.client_id = p_keep AND k2.related_client_id = x.related_client_id AND k2.kind = x.kind))
    OR (x.related_client_id = p_absorb AND EXISTS (SELECT 1 FROM client_relationships k2 WHERE k2.related_client_id = p_keep AND k2.client_id = x.client_id AND k2.kind = x.kind)));
  -- Vínculo é imutável (gatilho de 1700): recria apontando para o principal e apaga o antigo.
  INSERT INTO client_relationships(salon_id, client_id, related_client_id, kind, can_book, receives_notices, note, created_by, created_at)
  SELECT salon_id, CASE WHEN client_id = p_absorb THEN p_keep ELSE client_id END, CASE WHEN related_client_id = p_absorb THEN p_keep ELSE related_client_id END,
         kind, can_book, receives_notices, note, created_by, created_at
    FROM client_relationships WHERE salon_id = p_salon AND (client_id = p_absorb OR related_client_id = p_absorb)
  ON CONFLICT (client_id, related_client_id, kind) DO NOTHING;
  DELETE FROM client_relationships WHERE salon_id = p_salon AND (client_id = p_absorb OR related_client_id = p_absorb);
  v_moved := v_moved || jsonb_build_object('client_relationships', jsonb_array_length(v_rels));

  -- Campos personalizados: o principal vence em conflito; o do absorvido vai para o snapshot.
  SELECT coalesce(jsonb_object_agg(field_id, value), '{}'::jsonb) INTO v_fields FROM crm_client_field_values WHERE client_id = p_absorb;
  INSERT INTO crm_client_field_values(salon_id, client_id, field_id, value)
  SELECT salon_id, p_keep, field_id, value FROM crm_client_field_values WHERE client_id = p_absorb
  ON CONFLICT (client_id, field_id) DO NOTHING;
  DELETE FROM crm_client_field_values WHERE client_id = p_absorb;

  -- Unicidade por cliente.
  INSERT INTO crm_client_tags(salon_id, client_id, tag_id, created_by, created_at)
  SELECT salon_id, p_keep, tag_id, created_by, created_at FROM crm_client_tags WHERE client_id = p_absorb ON CONFLICT DO NOTHING;
  DELETE FROM crm_client_tags WHERE client_id = p_absorb;
  DELETE FROM group_enrollments g WHERE g.client_id = p_absorb AND EXISTS (SELECT 1 FROM group_enrollments x WHERE x.session_id = g.session_id AND x.client_id = p_keep);
  UPDATE group_enrollments SET client_id = p_keep WHERE client_id = p_absorb;
  IF to_regclass('public.lookbook_likes') IS NOT NULL THEN
    DELETE FROM lookbook_likes l WHERE l.client_id = p_absorb AND EXISTS (SELECT 1 FROM lookbook_likes x WHERE x.lookbook_item_id = l.lookbook_item_id AND x.client_id = p_keep);
    UPDATE lookbook_likes SET client_id = p_keep WHERE client_id = p_absorb;
  END IF;
  IF to_regclass('public.loyalty_points') IS NOT NULL THEN
    UPDATE loyalty_points k3 SET points = k3.points + x.points, lifetime_points = k3.lifetime_points + x.lifetime_points, updated_at = now()
      FROM loyalty_points x WHERE x.client_id = p_absorb AND k3.client_id = p_keep AND k3.salon_id = x.salon_id;
    DELETE FROM loyalty_points x WHERE x.client_id = p_absorb AND EXISTS (SELECT 1 FROM loyalty_points k3 WHERE k3.client_id = p_keep AND k3.salon_id = x.salon_id);
    UPDATE loyalty_points SET client_id = p_keep WHERE client_id = p_absorb;
  END IF;
  IF to_regclass('public.client_metrics') IS NOT NULL THEN
    -- Métrica é derivada: a do absorvido é descartada se o principal já tem (recalculada pelo processo existente).
    DELETE FROM client_metrics x WHERE x.client_id = p_absorb AND EXISTS (SELECT 1 FROM client_metrics k4 WHERE k4.client_id = p_keep);
    UPDATE client_metrics SET client_id = p_keep WHERE client_id = p_absorb;
  END IF;

  -- Demais referências: só o apontamento muda. Em agendamentos, só client_id muda (data, status e horário não), então os
  -- gatilhos de mensagem/aviso/agenda não disparam; os que reagem a client_id respeitam a flag crm.merging.
  PERFORM set_config('crm.merging', 'on', true);
  FOR r IN SELECT m2.tbl, m2.col FROM public.crm_merge_reference_map() m2
            WHERE m2.mode = 'move' AND to_regclass('public.' || m2.tbl) IS NOT NULL
              AND EXISTS (SELECT 1 FROM public.crm_merge_live_references() l WHERE l.tbl = m2.tbl AND l.col = m2.col) LOOP
    EXECUTE format('UPDATE public.%I SET %I = $1 WHERE %I = $2', r.tbl, r.col, r.col) USING p_keep, p_absorb;
    GET DIAGNOSTICS v_n = ROW_COUNT;
    IF v_n > 0 THEN v_moved := v_moved || jsonb_build_object(r.tbl || '.' || r.col, v_n); END IF;
  END LOOP;
  PERFORM set_config('crm.merging', 'off', true);

  -- Marketing: opt-out vence; consentimento nunca é criado nem herdado do absorvido.
  v_opt := coalesce(k.marketing_opt_out, false) OR coalesce(a.marketing_opt_out, false);
  v_consent := CASE WHEN v_opt THEN NULL ELSE k.marketing_consent_at END;
  -- Dados de contato: só completa o que está vazio no principal (nunca sobrescreve).
  UPDATE clients SET
    email = coalesce(nullif(btrim(k.email), ''), a.email),
    phone = coalesce(nullif(btrim(k.phone), ''), a.phone),
    phone_normalized = coalesce(k.phone_normalized, CASE WHEN nullif(btrim(k.phone), '') IS NULL THEN a.phone_normalized END),
    birth_date = coalesce(k.birth_date, a.birth_date),
    notes = CASE WHEN nullif(btrim(coalesce(a.notes, '')), '') IS NULL THEN k.notes
                 WHEN nullif(btrim(coalesce(k.notes, '')), '') IS NULL THEN a.notes
                 ELSE left(k.notes || E'\n— Do cadastro unido: ' || a.notes, 5000) END,
    total_visits = coalesce(k.total_visits, 0) + coalesce(a.total_visits, 0),
    total_spent = coalesce(k.total_spent, 0) + coalesce(a.total_spent, 0),
    last_visit_at = greatest(k.last_visit_at, a.last_visit_at),
    marketing_opt_out = v_opt, marketing_consent_at = v_consent
   WHERE id = p_keep;
  UPDATE clients SET merged_into = p_keep, merged_at = now(), marketing_consent_at = NULL,
         marketing_opt_out = coalesce(a.marketing_opt_out, false) OR coalesce(k.marketing_opt_out, false)
   WHERE id = p_absorb;

  INSERT INTO crm_client_merges(salon_id, kept_client_id, absorbed_client_id, request_key, actor, reason, kept_snapshot, absorbed_snapshot, moved)
  VALUES (p_salon, p_keep, p_absorb, p_request_key, auth.uid(), left(p_reason, 300), to_jsonb(k),
          to_jsonb(a) || jsonb_build_object('relationships', v_rels, 'custom_fields', v_fields), v_moved)
  RETURNING id INTO v_id;
  RETURN jsonb_build_object('merge_id', v_id, 'duplicate', false, 'moved', v_moved);
END $$;

-- Gatilhos que reagem a client_id em agendamentos: ignoram a troca de dono feita pela fusão (não é agendamento novo).
DO $patch$
DECLARE v_def text;
BEGIN
  v_def := pg_get_functiondef('public.crm_delegation_notice_trigger()'::regprocedure);
  IF position('crm.merging' IN v_def) = 0 THEN
    v_def := replace(v_def, $a$    IF NEW.client_id IS NULL THEN RETURN NULL; END IF;$a$,
      $b$    IF NEW.client_id IS NULL OR coalesce(current_setting('crm.merging', true), 'off') = 'on' THEN RETURN NULL; END IF;$b$);
    IF position('crm.merging' IN v_def) = 0 THEN RAISE EXCEPTION 'notice_patch_failed'; END IF;
    EXECUTE v_def;
  END IF;
  IF to_regprocedure('public.procedure_return_sync()') IS NOT NULL THEN
    v_def := pg_get_functiondef('public.procedure_return_sync()'::regprocedure);
    IF position('crm.merging' IN v_def) = 0 AND position('BEGIN' IN v_def) > 0 THEN
      -- Insere a guarda logo após o primeiro BEGIN do corpo (tolera \n e \r\n).
      v_def := regexp_replace(v_def, '(\r?\n)BEGIN(\r?\n)',
        E'\\1BEGIN\\2  IF TG_OP = ''UPDATE'' AND coalesce(current_setting(''crm.merging'', true), ''off'') = ''on'' THEN RETURN NEW; END IF;\\2');
      IF position('crm.merging' IN v_def) > 0 THEN EXECUTE v_def; END IF;
    END IF;
  END IF;
END $patch$;

-- Listas do CRM/painel continuam vendo o fundido só se pedirem; a RLS legada de clients não muda.
CREATE OR REPLACE FUNCTION public.crm_merge_history(p_salon uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT public.tenant_can_manage(p_salon) THEN RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501'; END IF;
  RETURN coalesce((SELECT jsonb_agg(jsonb_build_object('id', m.id, 'kept_client_id', m.kept_client_id, 'kept_name', kc.name,
           'absorbed_name', m.absorbed_snapshot->>'name', 'moved', m.moved, 'reason', m.reason, 'created_at', m.created_at) ORDER BY m.created_at DESC)
    FROM crm_client_merges m JOIN clients kc ON kc.id = m.kept_client_id WHERE m.salon_id = p_salon), '[]'::jsonb);
END $$;

-- Cadastro absorvido some de TODAS as telas (listas, buscas, agenda, campanhas) sem mexer em cada consulta:
-- política RESTRITIVA de leitura. Funções SECURITY DEFINER (fusão, histórico, linha do tempo) continuam vendo-o.
DROP POLICY IF EXISTS clients_hide_merged ON public.clients;
CREATE POLICY clients_hide_merged ON public.clients AS RESTRICTIVE FOR SELECT TO anon, authenticated USING (merged_into IS NULL);

ALTER TABLE public.crm_client_merges ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.crm_client_merges FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.crm_client_merges TO service_role;

REVOKE ALL ON FUNCTION public.crm_merge_reference_map(), public.crm_merge_live_references(), public.crm_merge_version(uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.crm_merge_reference_map(), public.crm_merge_live_references(), public.crm_merge_version(uuid, uuid) TO service_role;
REVOKE ALL ON FUNCTION public.crm_merge_candidates(uuid, int), public.crm_merge_preview(uuid, uuid, uuid),
  public.crm_merge_clients(uuid, uuid, uuid, text, text, text), public.crm_merge_history(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.crm_merge_candidates(uuid, int), public.crm_merge_preview(uuid, uuid, uuid),
  public.crm_merge_clients(uuid, uuid, uuid, text, text, text), public.crm_merge_history(uuid) TO authenticated, service_role;

COMMIT;

-- Rollback (manual; fusões já feitas ficam registradas em crm_client_merges — separar de novo exige revisão humana):
-- DROP FUNCTION IF EXISTS public.crm_merge_history(uuid), public.crm_merge_clients(uuid,uuid,uuid,text,text,text),
--   public.crm_merge_preview(uuid,uuid,uuid), public.crm_merge_candidates(uuid,int), public.crm_merge_version(uuid,uuid),
--   public.crm_merge_live_references(), public.crm_merge_reference_map();
-- DROP POLICY IF EXISTS clients_hide_merged ON public.clients;
-- DROP TABLE IF EXISTS public.crm_client_merges; (manter clients.merged_into/merged_at se houver fusões)
