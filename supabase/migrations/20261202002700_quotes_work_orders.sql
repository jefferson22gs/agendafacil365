-- Orçamentos e ordens de serviço (OS).
--  * quotes: orçamento para um cliente, com itens (serviço do catálogo, produto ou item livre), descontos e validade.
--    Cada envio congela uma versão (quote_versions: itens + totais + hash), e o cliente aprova por link público de uso único,
--    podendo aprovar SÓ PARTE dos itens (odontologia, oficina). Valores em centavos (bigint): sem erro de arredondamento.
--    Estados: draft → sent → approved | partially_approved | rejected | expired | cancelled.
--  * work_orders: OS gerada do orçamento aprovado (só os itens aprovados) ou criada direto. Etapas configuráveis por OS
--    (checklist), estados: open → in_progress → waiting_parts | waiting_client → ready → delivered | cancelled.
--    Liga-se a cliente, animal/veículo (crm_assets), agendamento e responsável da equipe. Entrega registra quem retirou.
--  * Financeiro: a OS entregue fica com total e saldo; o lançamento em contas a receber vem no Financeiro 2.0 (2800).
--  * Histórico imutável (quote_events, work_order_events). Fusão de cadastros: orçamentos e OS passam ao principal.
--  * Módulos 'orcamentos' e 'ordens_servico' passam a 'available' (paths /admin/quotes e /admin/work-orders).
-- Aditiva e idempotente.
BEGIN;

-- Orçamentos -------------------------------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.quotes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  salon_id uuid NOT NULL,
  client_id uuid NOT NULL,
  number int NOT NULL,
  title text NOT NULL CHECK (length(btrim(title)) BETWEEN 2 AND 160),
  notes text CHECK (notes IS NULL OR length(notes) <= 4000),
  asset_id uuid,
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','sent','approved','partially_approved','rejected','expired','cancelled')),
  valid_until date,
  discount_cents bigint NOT NULL DEFAULT 0 CHECK (discount_cents >= 0),
  current_version int NOT NULL DEFAULT 0 CHECK (current_version >= 0),
  token_hash text CHECK (token_hash IS NULL OR token_hash ~ '^[0-9a-f]{64}$'),
  token_expires_at timestamptz,
  decided_at timestamptz,
  decided_name text CHECK (decided_name IS NULL OR length(decided_name) BETWEEN 3 AND 160),
  decision_note text CHECK (decision_note IS NULL OR length(decision_note) <= 500),
  created_by uuid DEFAULT auth.uid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (salon_id, number),
  FOREIGN KEY (salon_id, client_id) REFERENCES public.clients(salon_id, id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS quotes_client ON public.quotes(salon_id, client_id, created_at DESC);
CREATE UNIQUE INDEX IF NOT EXISTS quotes_token ON public.quotes(token_hash) WHERE token_hash IS NOT NULL;

-- Itens editáveis enquanto o orçamento é rascunho; ao enviar viram versão congelada.
CREATE TABLE IF NOT EXISTS public.quote_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  quote_id uuid NOT NULL REFERENCES public.quotes(id) ON DELETE CASCADE,
  salon_id uuid NOT NULL,
  position int NOT NULL DEFAULT 0,
  kind text NOT NULL CHECK (kind IN ('service','product','custom')),
  service_id uuid,
  product_id uuid,
  description text NOT NULL CHECK (length(btrim(description)) BETWEEN 1 AND 300),
  quantity numeric(12,3) NOT NULL DEFAULT 1 CHECK (quantity > 0 AND quantity <= 100000),
  unit_cents bigint NOT NULL CHECK (unit_cents >= 0 AND unit_cents <= 100000000000),
  discount_cents bigint NOT NULL DEFAULT 0 CHECK (discount_cents >= 0),
  optional boolean NOT NULL DEFAULT false,
  CHECK ((kind = 'service') = (service_id IS NOT NULL)),
  CHECK ((kind = 'product') = (product_id IS NOT NULL))
);
CREATE INDEX IF NOT EXISTS quote_items_quote ON public.quote_items(quote_id, position);

CREATE TABLE IF NOT EXISTS public.quote_versions (
  quote_id uuid NOT NULL REFERENCES public.quotes(id) ON DELETE CASCADE,
  version int NOT NULL CHECK (version > 0),
  salon_id uuid NOT NULL,
  items jsonb NOT NULL CHECK (jsonb_typeof(items) = 'array'),
  subtotal_cents bigint NOT NULL,
  discount_cents bigint NOT NULL,
  total_cents bigint NOT NULL,
  content_hash text NOT NULL CHECK (content_hash ~ '^[0-9a-f]{64}$'),
  approved_item_ids uuid[],
  approved_total_cents bigint,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (quote_id, version)
);

CREATE TABLE IF NOT EXISTS public.quote_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  quote_id uuid NOT NULL REFERENCES public.quotes(id) ON DELETE CASCADE,
  salon_id uuid NOT NULL,
  action text NOT NULL CHECK (action IN ('created','sent','viewed','approved','partially_approved','rejected','cancelled','expired','link_renewed','converted')),
  actor uuid,
  detail text CHECK (detail IS NULL OR length(detail) <= 500),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS quote_events_quote ON public.quote_events(quote_id, created_at);

-- Ordens de serviço ------------------------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.work_orders (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  salon_id uuid NOT NULL,
  client_id uuid NOT NULL,
  number int NOT NULL,
  quote_id uuid REFERENCES public.quotes(id) ON DELETE SET NULL,
  asset_id uuid,
  appointment_id uuid,
  assigned_to uuid,
  title text NOT NULL CHECK (length(btrim(title)) BETWEEN 2 AND 160),
  description text CHECK (description IS NULL OR length(description) <= 4000),
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open','in_progress','waiting_parts','waiting_client','ready','delivered','cancelled')),
  total_cents bigint NOT NULL DEFAULT 0 CHECK (total_cents >= 0),
  due_at timestamptz,
  started_at timestamptz,
  ready_at timestamptz,
  delivered_at timestamptz,
  delivered_to text CHECK (delivered_to IS NULL OR length(delivered_to) BETWEEN 3 AND 160),
  delivery_note text CHECK (delivery_note IS NULL OR length(delivery_note) <= 500),
  cancelled_reason text CHECK (cancelled_reason IS NULL OR length(cancelled_reason) <= 500),
  created_by uuid DEFAULT auth.uid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (salon_id, number),
  FOREIGN KEY (salon_id, client_id) REFERENCES public.clients(salon_id, id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS work_orders_status ON public.work_orders(salon_id, status, created_at DESC);
CREATE UNIQUE INDEX IF NOT EXISTS work_orders_from_quote ON public.work_orders(quote_id) WHERE quote_id IS NOT NULL AND status <> 'cancelled';

CREATE TABLE IF NOT EXISTS public.work_order_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  work_order_id uuid NOT NULL REFERENCES public.work_orders(id) ON DELETE CASCADE,
  salon_id uuid NOT NULL,
  position int NOT NULL DEFAULT 0,
  kind text NOT NULL CHECK (kind IN ('service','product','custom')),
  service_id uuid,
  product_id uuid,
  description text NOT NULL CHECK (length(btrim(description)) BETWEEN 1 AND 300),
  quantity numeric(12,3) NOT NULL CHECK (quantity > 0),
  unit_cents bigint NOT NULL CHECK (unit_cents >= 0),
  discount_cents bigint NOT NULL DEFAULT 0 CHECK (discount_cents >= 0)
);

-- Etapas/checklist da OS (entrada do veículo, banho, secagem, pronto, revisão...).
CREATE TABLE IF NOT EXISTS public.work_order_steps (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  work_order_id uuid NOT NULL REFERENCES public.work_orders(id) ON DELETE CASCADE,
  salon_id uuid NOT NULL,
  position int NOT NULL DEFAULT 0,
  label text NOT NULL CHECK (length(btrim(label)) BETWEEN 1 AND 160),
  done_at timestamptz,
  done_by uuid,
  note text CHECK (note IS NULL OR length(note) <= 500)
);
CREATE INDEX IF NOT EXISTS work_order_steps_wo ON public.work_order_steps(work_order_id, position);

CREATE TABLE IF NOT EXISTS public.work_order_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  work_order_id uuid NOT NULL REFERENCES public.work_orders(id) ON DELETE CASCADE,
  salon_id uuid NOT NULL,
  action text NOT NULL,
  actor uuid,
  detail text CHECK (detail IS NULL OR length(detail) <= 500),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS work_order_events_wo ON public.work_order_events(work_order_id, created_at);

-- Imutáveis
CREATE OR REPLACE FUNCTION public.qo_immutable() RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
BEGIN RAISE EXCEPTION 'history_immutable'; END $$;
DO $t$ DECLARE t text; BEGIN
  FOREACH t IN ARRAY ARRAY['quote_events','work_order_events'] LOOP
    EXECUTE format('DROP TRIGGER IF EXISTS %1$s_immutable ON public.%1$I', t);
    EXECUTE format('CREATE TRIGGER %1$s_immutable BEFORE UPDATE OR DELETE ON public.%1$I FOR EACH ROW EXECUTE FUNCTION public.qo_immutable()', t);
  END LOOP;
END $t$;
-- Versão de orçamento: só pode receber a decisão do cliente (aprovação parcial), nada mais.
CREATE OR REPLACE FUNCTION public.quote_versions_guard() RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  IF TG_OP = 'DELETE' OR (to_jsonb(NEW) - 'approved_item_ids' - 'approved_total_cents') <> (to_jsonb(OLD) - 'approved_item_ids' - 'approved_total_cents')
     OR OLD.approved_item_ids IS NOT NULL THEN RAISE EXCEPTION 'history_immutable'; END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS quote_versions_guard ON public.quote_versions;
CREATE TRIGGER quote_versions_guard BEFORE UPDATE OR DELETE ON public.quote_versions FOR EACH ROW EXECUTE FUNCTION public.quote_versions_guard();

-- Cliente só muda pela fusão de cadastros (2200).
CREATE OR REPLACE FUNCTION public.qo_client_guard() RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  IF NEW.salon_id IS DISTINCT FROM OLD.salon_id THEN RAISE EXCEPTION 'cross_tenant_crm'; END IF;
  IF NEW.client_id IS DISTINCT FROM OLD.client_id AND coalesce(current_setting('crm.merging', true), 'off') <> 'on' THEN RAISE EXCEPTION 'client_locked'; END IF;
  NEW.updated_at := now();
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS quotes_client_guard ON public.quotes;
CREATE TRIGGER quotes_client_guard BEFORE UPDATE ON public.quotes FOR EACH ROW EXECUTE FUNCTION public.qo_client_guard();
DROP TRIGGER IF EXISTS work_orders_client_guard ON public.work_orders;
CREATE TRIGGER work_orders_client_guard BEFORE UPDATE ON public.work_orders FOR EACH ROW EXECUTE FUNCTION public.qo_client_guard();

-- Auxiliares --------------------------------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.qo_require(p_salon uuid, p_module text) RETURNS void
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT public.salon_staff_can_read(p_salon) THEN RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501'; END IF;
  IF NOT public.tenant_has_module(p_salon, p_module) THEN RAISE EXCEPTION 'module_disabled' USING ERRCODE = '42501'; END IF;
END $$;

-- Numeração sequencial por salão, sem buracos por concorrência (trava por salão).
CREATE OR REPLACE FUNCTION public.qo_next_number(p_salon uuid, p_table text) RETURNS int
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE n int;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtextextended(p_table || ':' || p_salon::text, 0));
  EXECUTE format('SELECT coalesce(max(number), 0) + 1 FROM public.%I WHERE salon_id = $1', p_table) INTO n USING p_salon;
  RETURN n;
END $$;

CREATE OR REPLACE FUNCTION public.qo_item_total(p_qty numeric, p_unit bigint, p_disc bigint) RETURNS bigint LANGUAGE sql IMMUTABLE AS $$
  SELECT greatest(round(p_qty * p_unit)::bigint - p_disc, 0);
$$;

CREATE OR REPLACE FUNCTION public.qo_check_links(p_salon uuid, p_client uuid, p_asset uuid, p_appointment uuid) RETURNS void
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE ok boolean;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM clients WHERE id = p_client AND salon_id = p_salon) THEN RAISE EXCEPTION 'client_not_found'; END IF;
  IF p_asset IS NOT NULL THEN
    IF to_regclass('public.crm_assets') IS NULL THEN RAISE EXCEPTION 'cross_tenant_crm'; END IF;
    EXECUTE 'SELECT EXISTS (SELECT 1 FROM public.crm_assets WHERE id = $1 AND salon_id = $2 AND client_id = $3)' INTO ok USING p_asset, p_salon, p_client;
    IF NOT ok THEN RAISE EXCEPTION 'cross_tenant_crm'; END IF;
  END IF;
  IF p_appointment IS NOT NULL THEN
    EXECUTE 'SELECT EXISTS (SELECT 1 FROM public.appointments WHERE id = $1 AND salon_id = $2 AND client_id = $3)' INTO ok USING p_appointment, p_salon, p_client;
    IF NOT ok THEN RAISE EXCEPTION 'cross_tenant_crm'; END IF;
  END IF;
END $$;

-- Itens: valida catálogo do mesmo salão. p_items = [{kind, service_id|product_id, description, quantity, unit_cents, discount_cents, optional}]
CREATE OR REPLACE FUNCTION public.qo_validate_items(p_salon uuid, p_items jsonb) RETURNS void
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE it jsonb; ok boolean;
BEGIN
  IF p_items IS NULL OR jsonb_typeof(p_items) <> 'array' OR jsonb_array_length(p_items) NOT BETWEEN 1 AND 200 THEN RAISE EXCEPTION 'invalid_items'; END IF;
  FOR it IN SELECT * FROM jsonb_array_elements(p_items) LOOP
    IF it->>'kind' NOT IN ('service','product','custom') OR length(btrim(coalesce(it->>'description', ''))) NOT BETWEEN 1 AND 300
       OR coalesce((it->>'quantity')::numeric, 0) <= 0 OR coalesce((it->>'unit_cents')::bigint, -1) < 0
       OR coalesce((it->>'discount_cents')::bigint, 0) < 0 THEN RAISE EXCEPTION 'invalid_items'; END IF;
    IF it->>'kind' = 'service' THEN
      SELECT EXISTS (SELECT 1 FROM services WHERE id = (it->>'service_id')::uuid AND salon_id = p_salon) INTO ok;
      IF NOT ok THEN RAISE EXCEPTION 'cross_tenant_crm'; END IF;
    ELSIF it->>'kind' = 'product' THEN
      IF to_regclass('public.products') IS NULL THEN RAISE EXCEPTION 'invalid_items'; END IF;
      EXECUTE 'SELECT EXISTS (SELECT 1 FROM public.products WHERE id = $1 AND salon_id = $2)' INTO ok USING (it->>'product_id')::uuid, p_salon;
      IF NOT ok THEN RAISE EXCEPTION 'cross_tenant_crm'; END IF;
    END IF;
  END LOOP;
END $$;

-- Orçamentos: RPCs ----------------------------------------------------------------------------------------------------
-- Cria (p_quote NULL) ou altera rascunho, substituindo os itens.
CREATE OR REPLACE FUNCTION public.quote_save(p_salon uuid, p_quote uuid, p_client uuid, p_title text, p_items jsonb,
  p_discount_cents bigint DEFAULT 0, p_valid_until date DEFAULT NULL, p_notes text DEFAULT NULL, p_asset uuid DEFAULT NULL)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE q quotes; v_id uuid;
BEGIN
  PERFORM public.qo_require(p_salon, 'orcamentos');
  IF p_title IS NULL OR length(btrim(p_title)) NOT BETWEEN 2 AND 160 OR coalesce(p_discount_cents, 0) < 0 THEN RAISE EXCEPTION 'invalid_quote'; END IF;
  IF p_valid_until IS NOT NULL AND p_valid_until < current_date THEN RAISE EXCEPTION 'invalid_quote'; END IF;
  PERFORM public.qo_check_links(p_salon, p_client, p_asset, NULL);
  PERFORM public.qo_validate_items(p_salon, p_items);
  IF p_quote IS NULL THEN
    INSERT INTO quotes(salon_id, client_id, number, title, notes, asset_id, discount_cents, valid_until)
    VALUES (p_salon, p_client, public.qo_next_number(p_salon, 'quotes'), btrim(p_title), p_notes, p_asset, coalesce(p_discount_cents, 0), p_valid_until)
    RETURNING id INTO v_id;
    INSERT INTO quote_events(quote_id, salon_id, action, actor) VALUES (v_id, p_salon, 'created', auth.uid());
  ELSE
    SELECT * INTO q FROM quotes WHERE id = p_quote AND salon_id = p_salon FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'quote_not_found'; END IF;
    IF q.status <> 'draft' THEN RAISE EXCEPTION 'quote_locked'; END IF;
    IF q.client_id <> p_client THEN RAISE EXCEPTION 'client_locked'; END IF;
    UPDATE quotes SET title = btrim(p_title), notes = p_notes, asset_id = p_asset, discount_cents = coalesce(p_discount_cents, 0), valid_until = p_valid_until WHERE id = q.id;
    DELETE FROM quote_items WHERE quote_id = q.id;
    v_id := q.id;
  END IF;
  INSERT INTO quote_items(quote_id, salon_id, position, kind, service_id, product_id, description, quantity, unit_cents, discount_cents, optional)
  SELECT v_id, p_salon, ord::int, it->>'kind', nullif(it->>'service_id', '')::uuid, nullif(it->>'product_id', '')::uuid, btrim(it->>'description'),
         (it->>'quantity')::numeric, (it->>'unit_cents')::bigint, coalesce((it->>'discount_cents')::bigint, 0), coalesce((it->>'optional')::boolean, false)
    FROM jsonb_array_elements(p_items) WITH ORDINALITY AS x(it, ord);
  RETURN v_id;
END $$;

-- Envia: congela a versão (itens + totais + hash) e gera o link de aprovação (token devolvido uma vez).
CREATE OR REPLACE FUNCTION public.quote_send(p_salon uuid, p_quote uuid, p_days int DEFAULT 7)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE q quotes; v_items jsonb; v_sub bigint; v_total bigint; v_ver int; v_token text;
  v_exp timestamptz := now() + make_interval(days => least(greatest(coalesce(p_days, 7), 1), 30));
BEGIN
  PERFORM public.qo_require(p_salon, 'orcamentos');
  SELECT * INTO q FROM quotes WHERE id = p_quote AND salon_id = p_salon FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'quote_not_found'; END IF;
  IF q.status NOT IN ('draft','sent') THEN RAISE EXCEPTION 'quote_locked'; END IF;
  IF q.status = 'draft' THEN
    SELECT jsonb_agg(jsonb_build_object('id', i.id, 'kind', i.kind, 'service_id', i.service_id, 'product_id', i.product_id, 'description', i.description,
             'quantity', i.quantity, 'unit_cents', i.unit_cents, 'discount_cents', i.discount_cents, 'optional', i.optional,
             'total_cents', public.qo_item_total(i.quantity, i.unit_cents, i.discount_cents)) ORDER BY i.position),
           coalesce(sum(public.qo_item_total(i.quantity, i.unit_cents, i.discount_cents)) FILTER (WHERE NOT i.optional), 0)
      INTO v_items, v_sub FROM quote_items i WHERE i.quote_id = q.id;
    IF v_items IS NULL THEN RAISE EXCEPTION 'invalid_items'; END IF;
    v_total := greatest(v_sub - q.discount_cents, 0);
    v_ver := q.current_version + 1;
    INSERT INTO quote_versions(quote_id, version, salon_id, items, subtotal_cents, discount_cents, total_cents, content_hash)
    VALUES (q.id, v_ver, p_salon, v_items, v_sub, q.discount_cents, v_total,
            encode(sha256(convert_to(q.title || '|' || v_items::text || '|' || v_total::text, 'UTF8')), 'hex'));
    UPDATE quotes SET current_version = v_ver WHERE id = q.id;
  END IF;
  v_token := replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', '');
  UPDATE quotes SET status = 'sent', token_hash = encode(sha256(convert_to(v_token, 'UTF8')), 'hex'), token_expires_at = v_exp WHERE id = q.id;
  INSERT INTO quote_events(quote_id, salon_id, action, actor) VALUES (q.id, p_salon, CASE WHEN q.status = 'sent' THEN 'link_renewed' ELSE 'sent' END, auth.uid());
  RETURN jsonb_build_object('token', v_token, 'expires_at', v_exp, 'version', coalesce(v_ver, q.current_version));
END $$;

-- Volta para rascunho (ajustar e reenviar). O link anterior deixa de valer; a versão enviada fica no histórico.
CREATE OR REPLACE FUNCTION public.quote_reopen(p_salon uuid, p_quote uuid)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  PERFORM public.qo_require(p_salon, 'orcamentos');
  UPDATE quotes SET status = 'draft', token_hash = NULL, token_expires_at = NULL WHERE id = p_quote AND salon_id = p_salon AND status IN ('sent','expired');
  IF NOT FOUND THEN RAISE EXCEPTION 'quote_locked'; END IF;
  RETURN true;
END $$;

CREATE OR REPLACE FUNCTION public.quote_cancel(p_salon uuid, p_quote uuid, p_reason text)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  PERFORM public.qo_require(p_salon, 'orcamentos');
  IF p_reason IS NULL OR length(btrim(p_reason)) < 3 THEN RAISE EXCEPTION 'reason_required'; END IF;
  UPDATE quotes SET status = 'cancelled', token_hash = NULL, decision_note = left(btrim(p_reason), 500)
   WHERE id = p_quote AND salon_id = p_salon AND status IN ('draft','sent','expired');
  IF NOT FOUND THEN RAISE EXCEPTION 'quote_locked'; END IF;
  INSERT INTO quote_events(quote_id, salon_id, action, actor, detail) VALUES (p_quote, p_salon, 'cancelled', auth.uid(), left(p_reason, 500));
  RETURN true;
END $$;

CREATE OR REPLACE FUNCTION public.quote_list(p_salon uuid, p_status text DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  PERFORM public.qo_require(p_salon, 'orcamentos');
  RETURN coalesce((SELECT jsonb_agg(jsonb_build_object('id', q.id, 'number', q.number, 'title', q.title, 'client_id', q.client_id, 'client_name', c.name,
      'status', CASE WHEN q.status = 'sent' AND q.token_expires_at < now() THEN 'expired' ELSE q.status END,
      'total_cents', coalesce(v.approved_total_cents, v.total_cents, (SELECT coalesce(sum(public.qo_item_total(i.quantity, i.unit_cents, i.discount_cents)) FILTER (WHERE NOT i.optional), 0) - q.discount_cents FROM quote_items i WHERE i.quote_id = q.id)),
      'valid_until', q.valid_until, 'created_at', q.created_at, 'decided_at', q.decided_at,
      'work_order_id', (SELECT w.id FROM work_orders w WHERE w.quote_id = q.id AND w.status <> 'cancelled')) ORDER BY q.number DESC)
    FROM quotes q JOIN clients c ON c.id = q.client_id LEFT JOIN quote_versions v ON v.quote_id = q.id AND v.version = q.current_version
   WHERE q.salon_id = p_salon AND (p_status IS NULL OR q.status = p_status)), '[]'::jsonb);
END $$;

CREATE OR REPLACE FUNCTION public.quote_get(p_salon uuid, p_quote uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE r jsonb;
BEGIN
  PERFORM public.qo_require(p_salon, 'orcamentos');
  SELECT jsonb_build_object('id', q.id, 'number', q.number, 'title', q.title, 'notes', q.notes, 'client_id', q.client_id, 'asset_id', q.asset_id,
      'status', CASE WHEN q.status = 'sent' AND q.token_expires_at < now() THEN 'expired' ELSE q.status END, 'discount_cents', q.discount_cents,
      'valid_until', q.valid_until, 'current_version', q.current_version, 'decided_name', q.decided_name, 'decided_at', q.decided_at, 'decision_note', q.decision_note,
      'items', coalesce((SELECT jsonb_agg(to_jsonb(i) - 'salon_id' - 'quote_id' ORDER BY i.position) FROM quote_items i WHERE i.quote_id = q.id), '[]'::jsonb),
      'version', (SELECT to_jsonb(v) - 'salon_id' FROM quote_versions v WHERE v.quote_id = q.id AND v.version = q.current_version),
      'events', coalesce((SELECT jsonb_agg(jsonb_build_object('action', e.action, 'at', e.created_at, 'detail', e.detail) ORDER BY e.created_at) FROM quote_events e WHERE e.quote_id = q.id), '[]'::jsonb))
    INTO r FROM quotes q WHERE q.id = p_quote AND q.salon_id = p_salon;
  IF r IS NULL THEN RAISE EXCEPTION 'quote_not_found'; END IF;
  RETURN r;
END $$;

-- Lado público (anon): só pelo token. Mostra a versão congelada.
CREATE OR REPLACE FUNCTION public.quote_public_get(p_token text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE q quotes; v quote_versions;
BEGIN
  IF p_token IS NULL OR p_token !~ '^[0-9a-f]{64}$' THEN RAISE EXCEPTION 'invalid_link'; END IF;
  SELECT * INTO q FROM quotes WHERE token_hash = encode(sha256(convert_to(p_token, 'UTF8')), 'hex');
  IF NOT FOUND THEN RAISE EXCEPTION 'invalid_link'; END IF;
  IF q.token_expires_at < now() THEN RAISE EXCEPTION 'link_expired'; END IF;
  SELECT * INTO v FROM quote_versions WHERE quote_id = q.id AND version = q.current_version;
  INSERT INTO quote_events(quote_id, salon_id, action) VALUES (q.id, q.salon_id, 'viewed');
  RETURN jsonb_build_object('number', q.number, 'title', q.title, 'notes', q.notes, 'valid_until', q.valid_until,
    'salon', (SELECT name FROM salons WHERE id = q.salon_id), 'items', v.items, 'subtotal_cents', v.subtotal_cents,
    'discount_cents', v.discount_cents, 'total_cents', v.total_cents, 'content_hash', v.content_hash,
    'client_initials', (SELECT string_agg(left(w, 1), '') FROM regexp_split_to_table((SELECT name FROM clients WHERE id = q.client_id), '\s+') w WHERE w <> ''));
END $$;

-- Decisão (interna): aplica a escolha de itens à versão atual. Usada pelo link público e pelo registro da equipe.
CREATE OR REPLACE FUNCTION public.quote_apply_decision(p_quote uuid, p_hash text, p_item_ids uuid[], p_name text, p_note text, p_actor uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE q quotes; v quote_versions; v_all uuid[]; v_ok uuid[]; v_total bigint; v_status text; v_full boolean;
BEGIN
  SELECT * INTO q FROM quotes WHERE id = p_quote FOR UPDATE;
  SELECT * INTO v FROM quote_versions WHERE quote_id = q.id AND version = q.current_version FOR UPDATE;
  IF v.quote_id IS NULL THEN RAISE EXCEPTION 'invalid_items'; END IF;
  IF p_hash IS DISTINCT FROM v.content_hash THEN RAISE EXCEPTION 'stale_version'; END IF;
  SELECT array_agg((e->>'id')::uuid) INTO v_all FROM jsonb_array_elements(v.items) e;
  v_ok := ARRAY(SELECT DISTINCT x FROM unnest(coalesce(p_item_ids, '{}')) x WHERE x = ANY (v_all));
  IF cardinality(ARRAY(SELECT DISTINCT x FROM unnest(coalesce(p_item_ids, '{}')) x)) <> cardinality(v_ok) THEN RAISE EXCEPTION 'invalid_items'; END IF;
  -- Completo = todos os itens obrigatórios escolhidos (opcionais podem entrar ou não). Desconto geral só vale no completo.
  v_full := NOT EXISTS (SELECT 1 FROM jsonb_array_elements(v.items) x WHERE NOT (x->>'optional')::boolean AND NOT ((x->>'id')::uuid = ANY (v_ok)));
  IF cardinality(v_ok) = 0 THEN
    v_status := 'rejected'; v_total := 0;
  ELSE
    SELECT greatest(coalesce(sum((e->>'total_cents')::bigint), 0) - CASE WHEN v_full THEN v.discount_cents ELSE 0 END, 0)
      INTO v_total FROM jsonb_array_elements(v.items) e WHERE (e->>'id')::uuid = ANY (v_ok);
    v_status := CASE WHEN v_full THEN 'approved' ELSE 'partially_approved' END;
  END IF;
  UPDATE quote_versions SET approved_item_ids = v_ok, approved_total_cents = v_total WHERE quote_id = q.id AND version = v.version;
  UPDATE quotes SET status = v_status, decided_at = now(), decided_name = left(btrim(p_name), 160),
    decision_note = left(nullif(btrim(coalesce(p_note, '')), ''), 500), token_hash = NULL WHERE id = q.id;
  INSERT INTO quote_events(quote_id, salon_id, action, actor, detail) VALUES (q.id, q.salon_id, v_status, p_actor, left(p_note, 500));
  RETURN jsonb_build_object('status', v_status, 'approved_total_cents', v_total, 'at', now());
END $$;

-- Decisão do cliente pelo link: confere prazo, texto (hash) e nome completo do titular.
CREATE OR REPLACE FUNCTION public.quote_public_decide(p_token text, p_hash text, p_item_ids uuid[], p_name text, p_note text DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE q quotes; v_client text; norm text;
BEGIN
  IF p_token IS NULL OR p_token !~ '^[0-9a-f]{64}$' THEN RAISE EXCEPTION 'invalid_link'; END IF;
  SELECT * INTO q FROM quotes WHERE token_hash = encode(sha256(convert_to(p_token, 'UTF8')), 'hex') FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'invalid_link'; END IF;
  IF q.status <> 'sent' THEN RAISE EXCEPTION 'already_answered'; END IF;
  IF q.token_expires_at < now() OR (q.valid_until IS NOT NULL AND q.valid_until < current_date) THEN RAISE EXCEPTION 'link_expired'; END IF;
  SELECT name INTO v_client FROM clients WHERE id = q.client_id;
  norm := lower(regexp_replace(btrim(coalesce(p_name, '')), '\s+', ' ', 'g'));
  IF length(norm) < 3 OR norm <> lower(regexp_replace(btrim(coalesce(v_client, '')), '\s+', ' ', 'g')) THEN RAISE EXCEPTION 'name_mismatch'; END IF;
  RETURN public.quote_apply_decision(q.id, p_hash, p_item_ids, p_name, p_note, NULL);
END $$;

-- Decisão registrada pela equipe (cliente decidiu pessoalmente ou por telefone): exige motivo e fica com o autor.
CREATE OR REPLACE FUNCTION public.quote_record_decision(p_salon uuid, p_quote uuid, p_item_ids uuid[], p_note text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE q quotes;
BEGIN
  PERFORM public.qo_require(p_salon, 'orcamentos');
  IF p_note IS NULL OR length(btrim(p_note)) < 3 THEN RAISE EXCEPTION 'reason_required'; END IF;
  SELECT * INTO q FROM quotes WHERE id = p_quote AND salon_id = p_salon;
  IF NOT FOUND THEN RAISE EXCEPTION 'quote_not_found'; END IF;
  IF q.status = 'draft' THEN PERFORM public.quote_send(p_salon, p_quote, 1); SELECT * INTO q FROM quotes WHERE id = p_quote; END IF;
  IF q.status NOT IN ('sent', 'expired') THEN RAISE EXCEPTION 'already_answered'; END IF;
  RETURN public.quote_apply_decision(q.id, (SELECT content_hash FROM quote_versions WHERE quote_id = q.id AND version = q.current_version),
    p_item_ids, (SELECT name FROM clients WHERE id = q.client_id), 'Registrado pela equipe: ' || btrim(p_note), auth.uid());
END $$;

-- Ordens de serviço: RPCs -------------------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.wo_log(p_wo uuid, p_salon uuid, p_action text, p_detail text DEFAULT NULL) RETURNS void
LANGUAGE sql SECURITY DEFINER SET search_path = public AS $$
  INSERT INTO work_order_events(work_order_id, salon_id, action, actor, detail) VALUES (p_wo, p_salon, p_action, auth.uid(), left(p_detail, 500));
$$;

-- OS a partir do orçamento aprovado: leva só os itens aprovados. Uma OS ativa por orçamento.
CREATE OR REPLACE FUNCTION public.wo_from_quote(p_salon uuid, p_quote uuid, p_steps text[] DEFAULT NULL, p_assigned uuid DEFAULT NULL, p_due timestamptz DEFAULT NULL)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE q quotes; v quote_versions; v_id uuid;
BEGIN
  PERFORM public.qo_require(p_salon, 'ordens_servico');
  SELECT * INTO q FROM quotes WHERE id = p_quote AND salon_id = p_salon FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'quote_not_found'; END IF;
  IF q.status NOT IN ('approved','partially_approved') THEN RAISE EXCEPTION 'quote_not_approved'; END IF;
  IF EXISTS (SELECT 1 FROM work_orders WHERE quote_id = q.id AND status <> 'cancelled') THEN RAISE EXCEPTION 'already_converted'; END IF;
  SELECT * INTO v FROM quote_versions WHERE quote_id = q.id AND version = q.current_version;
  INSERT INTO work_orders(salon_id, client_id, number, quote_id, asset_id, assigned_to, title, description, total_cents, due_at)
  VALUES (p_salon, q.client_id, public.qo_next_number(p_salon, 'work_orders'), q.id, q.asset_id, p_assigned, q.title, q.notes, coalesce(v.approved_total_cents, 0), p_due)
  RETURNING id INTO v_id;
  INSERT INTO work_order_items(work_order_id, salon_id, position, kind, service_id, product_id, description, quantity, unit_cents, discount_cents)
  SELECT v_id, p_salon, ord::int, e->>'kind', nullif(e->>'service_id', '')::uuid, nullif(e->>'product_id', '')::uuid, e->>'description',
         (e->>'quantity')::numeric, (e->>'unit_cents')::bigint, (e->>'discount_cents')::bigint
    FROM jsonb_array_elements(v.items) WITH ORDINALITY AS x(e, ord) WHERE (e->>'id')::uuid = ANY (v.approved_item_ids);
  INSERT INTO work_order_steps(work_order_id, salon_id, position, label)
  SELECT v_id, p_salon, ord::int, btrim(s) FROM unnest(coalesce(p_steps, '{}')) WITH ORDINALITY AS x(s, ord) WHERE length(btrim(s)) > 0;
  INSERT INTO quote_events(quote_id, salon_id, action, actor) VALUES (q.id, p_salon, 'converted', auth.uid());
  PERFORM public.wo_log(v_id, p_salon, 'created', 'A partir do orçamento nº ' || q.number);
  RETURN v_id;
END $$;

-- OS avulsa (sem orçamento): serviço rápido, entrada de animal, veículo...
CREATE OR REPLACE FUNCTION public.wo_create(p_salon uuid, p_client uuid, p_title text, p_items jsonb, p_steps text[] DEFAULT NULL,
  p_asset uuid DEFAULT NULL, p_appointment uuid DEFAULT NULL, p_assigned uuid DEFAULT NULL, p_due timestamptz DEFAULT NULL, p_description text DEFAULT NULL)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_id uuid;
BEGIN
  PERFORM public.qo_require(p_salon, 'ordens_servico');
  IF p_title IS NULL OR length(btrim(p_title)) NOT BETWEEN 2 AND 160 THEN RAISE EXCEPTION 'invalid_work_order'; END IF;
  PERFORM public.qo_check_links(p_salon, p_client, p_asset, p_appointment);
  IF p_items IS NOT NULL AND jsonb_array_length(p_items) > 0 THEN PERFORM public.qo_validate_items(p_salon, p_items); END IF;
  IF p_assigned IS NOT NULL AND NOT EXISTS (SELECT 1 FROM user_roles WHERE user_id = p_assigned AND salon_id = p_salon AND role IN ('admin','professional'))
     AND NOT EXISTS (SELECT 1 FROM salons WHERE id = p_salon AND owner_id = p_assigned) THEN RAISE EXCEPTION 'invalid_assignee'; END IF;
  INSERT INTO work_orders(salon_id, client_id, number, asset_id, appointment_id, assigned_to, title, description, due_at)
  VALUES (p_salon, p_client, public.qo_next_number(p_salon, 'work_orders'), p_asset, p_appointment, p_assigned, btrim(p_title), p_description, p_due)
  RETURNING id INTO v_id;
  IF p_items IS NOT NULL THEN
    INSERT INTO work_order_items(work_order_id, salon_id, position, kind, service_id, product_id, description, quantity, unit_cents, discount_cents)
    SELECT v_id, p_salon, ord::int, it->>'kind', nullif(it->>'service_id', '')::uuid, nullif(it->>'product_id', '')::uuid, btrim(it->>'description'),
           (it->>'quantity')::numeric, (it->>'unit_cents')::bigint, coalesce((it->>'discount_cents')::bigint, 0)
      FROM jsonb_array_elements(p_items) WITH ORDINALITY AS x(it, ord);
  END IF;
  UPDATE work_orders SET total_cents = coalesce((SELECT sum(public.qo_item_total(quantity, unit_cents, discount_cents)) FROM work_order_items WHERE work_order_id = v_id), 0) WHERE id = v_id;
  INSERT INTO work_order_steps(work_order_id, salon_id, position, label)
  SELECT v_id, p_salon, ord::int, btrim(s) FROM unnest(coalesce(p_steps, '{}')) WITH ORDINALITY AS x(s, ord) WHERE length(btrim(s)) > 0;
  PERFORM public.wo_log(v_id, p_salon, 'created');
  RETURN v_id;
END $$;

-- Transições permitidas. Entrega exige quem retirou; cancelamento exige motivo. Entregue/cancelada não mudam mais.
CREATE OR REPLACE FUNCTION public.wo_set_status(p_salon uuid, p_wo uuid, p_status text, p_note text DEFAULT NULL, p_delivered_to text DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE w work_orders;
BEGIN
  PERFORM public.qo_require(p_salon, 'ordens_servico');
  SELECT * INTO w FROM work_orders WHERE id = p_wo AND salon_id = p_salon FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'work_order_not_found'; END IF;
  IF w.status IN ('delivered','cancelled') THEN RAISE EXCEPTION 'work_order_locked'; END IF;
  IF p_status NOT IN ('open','in_progress','waiting_parts','waiting_client','ready','delivered','cancelled') THEN RAISE EXCEPTION 'invalid_status'; END IF;
  IF p_status = 'delivered' AND (w.status <> 'ready' OR p_delivered_to IS NULL OR length(btrim(p_delivered_to)) < 3) THEN RAISE EXCEPTION 'delivery_requires_ready_and_name'; END IF;
  IF p_status = 'cancelled' AND (p_note IS NULL OR length(btrim(p_note)) < 3) THEN RAISE EXCEPTION 'reason_required'; END IF;
  UPDATE work_orders SET status = p_status,
    started_at = CASE WHEN p_status = 'in_progress' THEN coalesce(started_at, now()) ELSE started_at END,
    ready_at = CASE WHEN p_status = 'ready' THEN now() ELSE ready_at END,
    delivered_at = CASE WHEN p_status = 'delivered' THEN now() ELSE delivered_at END,
    delivered_to = CASE WHEN p_status = 'delivered' THEN left(btrim(p_delivered_to), 160) ELSE delivered_to END,
    delivery_note = CASE WHEN p_status = 'delivered' THEN left(p_note, 500) ELSE delivery_note END,
    cancelled_reason = CASE WHEN p_status = 'cancelled' THEN left(btrim(p_note), 500) ELSE cancelled_reason END
   WHERE id = w.id;
  PERFORM public.wo_log(w.id, p_salon, p_status, coalesce(p_delivered_to, p_note));
  RETURN jsonb_build_object('status', p_status);
END $$;

CREATE OR REPLACE FUNCTION public.wo_toggle_step(p_salon uuid, p_step uuid, p_done boolean, p_note text DEFAULT NULL)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE s work_order_steps; w work_orders;
BEGIN
  PERFORM public.qo_require(p_salon, 'ordens_servico');
  SELECT * INTO s FROM work_order_steps WHERE id = p_step AND salon_id = p_salon FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'step_not_found'; END IF;
  SELECT * INTO w FROM work_orders WHERE id = s.work_order_id;
  IF w.status IN ('delivered','cancelled') THEN RAISE EXCEPTION 'work_order_locked'; END IF;
  UPDATE work_order_steps SET done_at = CASE WHEN p_done THEN now() END, done_by = CASE WHEN p_done THEN auth.uid() END, note = left(p_note, 500) WHERE id = s.id;
  PERFORM public.wo_log(w.id, p_salon, CASE WHEN p_done THEN 'step_done' ELSE 'step_undone' END, s.label);
  RETURN p_done;
END $$;

CREATE OR REPLACE FUNCTION public.wo_list(p_salon uuid, p_status text DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  PERFORM public.qo_require(p_salon, 'ordens_servico');
  RETURN coalesce((SELECT jsonb_agg(jsonb_build_object('id', w.id, 'number', w.number, 'title', w.title, 'client_id', w.client_id, 'client_name', c.name,
      'status', w.status, 'total_cents', w.total_cents, 'due_at', w.due_at, 'created_at', w.created_at, 'quote_id', w.quote_id, 'asset_id', w.asset_id,
      'assigned_to', w.assigned_to,
      'steps_total', (SELECT count(*) FROM work_order_steps s WHERE s.work_order_id = w.id),
      'steps_done', (SELECT count(*) FROM work_order_steps s WHERE s.work_order_id = w.id AND s.done_at IS NOT NULL)) ORDER BY w.number DESC)
    FROM work_orders w JOIN clients c ON c.id = w.client_id
   WHERE w.salon_id = p_salon AND (p_status IS NULL OR w.status = p_status)), '[]'::jsonb);
END $$;

CREATE OR REPLACE FUNCTION public.wo_get(p_salon uuid, p_wo uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE r jsonb;
BEGIN
  PERFORM public.qo_require(p_salon, 'ordens_servico');
  SELECT to_jsonb(w) - 'salon_id' || jsonb_build_object(
      'client_name', (SELECT name FROM clients WHERE id = w.client_id),
      'items', coalesce((SELECT jsonb_agg(to_jsonb(i) - 'salon_id' - 'work_order_id' || jsonb_build_object('total_cents', public.qo_item_total(i.quantity, i.unit_cents, i.discount_cents)) ORDER BY i.position) FROM work_order_items i WHERE i.work_order_id = w.id), '[]'::jsonb),
      'steps', coalesce((SELECT jsonb_agg(to_jsonb(s) - 'salon_id' - 'work_order_id' ORDER BY s.position) FROM work_order_steps s WHERE s.work_order_id = w.id), '[]'::jsonb),
      'events', coalesce((SELECT jsonb_agg(jsonb_build_object('action', e.action, 'at', e.created_at, 'detail', e.detail) ORDER BY e.created_at) FROM work_order_events e WHERE e.work_order_id = w.id), '[]'::jsonb))
    INTO r FROM work_orders w WHERE w.id = p_wo AND w.salon_id = p_salon;
  IF r IS NULL THEN RAISE EXCEPTION 'work_order_not_found'; END IF;
  RETURN r;
END $$;

-- Fusão de cadastros: orçamentos e OS passam ao principal (gatilhos respeitam crm.merging).
DO $m$
DECLARE v_def text; v_new text;
BEGIN
  IF to_regprocedure('public.crm_merge_reference_map()') IS NOT NULL
     AND position('work_orders' IN pg_get_functiondef('public.crm_merge_reference_map()'::regprocedure)) = 0 THEN
    v_def := pg_get_functiondef('public.crm_merge_reference_map()'::regprocedure);
    v_new := replace(v_def, $a$('clients','merged_into','self'),$a$, $b$('clients','merged_into','self'), ('quotes','client_id','move'), ('work_orders','client_id','move'),$b$);
    IF v_new = v_def THEN RAISE EXCEPTION 'qo_patch_failed: crm_merge_reference_map'; END IF;
    EXECUTE v_new;
  END IF;
END $m$;

-- Catálogo: módulos passam a disponíveis.
UPDATE public.business_modules SET status = 'available', paths = ARRAY['/admin/quotes'],
  description = 'Orçamentos com itens, versões e aprovação total ou parcial por link.', updated_at = now()
 WHERE key = 'orcamentos' AND status = 'planned';
UPDATE public.business_modules SET status = 'available', paths = ARRAY['/admin/work-orders'],
  description = 'Ordens de serviço com etapas, responsável e entrega registrada.', updated_at = now()
 WHERE key = 'ordens_servico' AND status = 'planned';

-- Permissões --------------------------------------------------------------------------------------------------------
DO $p$ DECLARE t text; BEGIN
  FOREACH t IN ARRAY ARRAY['quotes','quote_items','quote_versions','quote_events','work_orders','work_order_items','work_order_steps','work_order_events'] LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('REVOKE ALL ON public.%I FROM PUBLIC, anon, authenticated', t);
    EXECUTE format('GRANT ALL ON public.%I TO service_role', t);
    EXECUTE format('DROP POLICY IF EXISTS %1$s_read ON public.%1$I', t);
    EXECUTE format('CREATE POLICY %1$s_read ON public.%1$I FOR SELECT TO authenticated USING (public.salon_staff_can_read(salon_id))', t);
    IF t <> 'quotes' THEN EXECUTE format('GRANT SELECT ON public.%I TO authenticated', t); END IF;
  END LOOP;
END $p$;
-- quotes: sem o hash do token.
GRANT SELECT (id, salon_id, client_id, number, title, notes, asset_id, status, valid_until, discount_cents, current_version, token_expires_at,
  decided_at, decided_name, decision_note, created_by, created_at, updated_at) ON public.quotes TO authenticated;

REVOKE ALL ON FUNCTION public.qo_immutable(), public.quote_versions_guard(), public.qo_client_guard(), public.qo_require(uuid, text),
  public.qo_next_number(uuid, text), public.qo_item_total(numeric, bigint, bigint), public.qo_check_links(uuid, uuid, uuid, uuid),
  public.qo_validate_items(uuid, jsonb), public.wo_log(uuid, uuid, text, text), public.quote_apply_decision(uuid, text, uuid[], text, text, uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.quote_save(uuid, uuid, uuid, text, jsonb, bigint, date, text, uuid), public.quote_send(uuid, uuid, int),
  public.quote_reopen(uuid, uuid), public.quote_cancel(uuid, uuid, text), public.quote_list(uuid, text), public.quote_get(uuid, uuid),
  public.quote_record_decision(uuid, uuid, uuid[], text), public.wo_from_quote(uuid, uuid, text[], uuid, timestamptz),
  public.wo_create(uuid, uuid, text, jsonb, text[], uuid, uuid, uuid, timestamptz, text), public.wo_set_status(uuid, uuid, text, text, text),
  public.wo_toggle_step(uuid, uuid, boolean, text), public.wo_list(uuid, text), public.wo_get(uuid, uuid),
  public.quote_public_get(text), public.quote_public_decide(text, text, uuid[], text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.quote_save(uuid, uuid, uuid, text, jsonb, bigint, date, text, uuid), public.quote_send(uuid, uuid, int),
  public.quote_reopen(uuid, uuid), public.quote_cancel(uuid, uuid, text), public.quote_list(uuid, text), public.quote_get(uuid, uuid),
  public.quote_record_decision(uuid, uuid, uuid[], text), public.wo_from_quote(uuid, uuid, text[], uuid, timestamptz),
  public.wo_create(uuid, uuid, text, jsonb, text[], uuid, uuid, uuid, timestamptz, text), public.wo_set_status(uuid, uuid, text, text, text),
  public.wo_toggle_step(uuid, uuid, boolean, text), public.wo_list(uuid, text), public.wo_get(uuid, uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.quote_public_get(text), public.quote_public_decide(text, text, uuid[], text, text) TO anon, authenticated;

COMMIT;

-- Rollback (manual, preservar evidências antes):
--  UPDATE public.business_modules SET status='planned', paths='{}' WHERE key IN ('orcamentos','ordens_servico');
--  recriar crm_merge_reference_map sem quotes/work_orders;
--  DROP FUNCTION das RPCs acima; DROP TABLE public.work_order_events, public.work_order_steps, public.work_order_items, public.work_orders,
--    public.quote_events, public.quote_versions, public.quote_items, public.quotes;
