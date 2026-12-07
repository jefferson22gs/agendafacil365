-- Comanda (salão, barbearia, manicure, estética avançada; outros segmentos pelo Super Admin): conta do cliente no balcão com serviços e produtos, por profissional.
--  * tabs: abertas por cliente (opcionalmente a partir de um agendamento). Itens com profissional (comissão) e quantidade.
--  * Fechar (tab_close) é atômico e único: baixa os PRODUTOS do estoque (FEFO, se o estoque estiver ativo; sem estoque,
--    desconta de products.stock como a loja faz hoje), gera um título a receber por profissional (comissão pela taxa dele),
--    registra o pagamento informado e conclui o agendamento vinculado. Repetir o fechamento devolve o mesmo resultado.
--  * Cancelar só comanda aberta, com motivo. Comanda fechada não muda (estorno é pelo financeiro).
--  * Requer o módulo 'financeiro_completo' (títulos e comissões). Módulo 'comandas' disponível para segmentos de beleza.
-- Aditiva e idempotente.
BEGIN;

INSERT INTO public.business_modules(key, label, description, status, is_core, sensitive, paths)
VALUES ('comandas', 'Comandas', 'Conta do cliente no balcão com serviços, produtos, comissões e pagamento.', 'available', false, false, ARRAY['/admin/tabs'])
ON CONFLICT (key) DO NOTHING;
INSERT INTO public.module_dependencies(module_key, requires_key) VALUES ('comandas', 'financeiro_completo'), ('comandas', 'agenda') ON CONFLICT DO NOTHING;
INSERT INTO public.segment_modules(segment_key, module_key)
SELECT s, 'comandas' FROM unnest(ARRAY['salao_beleza','barbearia','manicure','estetica_avancada']) s
 WHERE EXISTS (SELECT 1 FROM public.business_segments WHERE key = s) ON CONFLICT DO NOTHING;

CREATE TABLE IF NOT EXISTS public.tabs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  salon_id uuid NOT NULL,
  number int NOT NULL,
  client_id uuid NOT NULL,
  appointment_id uuid,
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open','closed','cancelled')),
  discount_cents bigint NOT NULL DEFAULT 0 CHECK (discount_cents >= 0),
  total_cents bigint,
  payment_method text,
  closed_at timestamptz,
  closed_by uuid,
  cancelled_reason text CHECK (cancelled_reason IS NULL OR length(cancelled_reason) <= 300),
  created_by uuid DEFAULT auth.uid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (salon_id, number),
  FOREIGN KEY (salon_id, client_id) REFERENCES public.clients(salon_id, id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS tabs_open ON public.tabs(salon_id, status, created_at DESC);
-- Um agendamento vira no máximo uma comanda ativa.
CREATE UNIQUE INDEX IF NOT EXISTS tabs_appointment ON public.tabs(appointment_id) WHERE appointment_id IS NOT NULL AND status <> 'cancelled';

CREATE TABLE IF NOT EXISTS public.tab_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tab_id uuid NOT NULL REFERENCES public.tabs(id) ON DELETE CASCADE,
  salon_id uuid NOT NULL,
  kind text NOT NULL CHECK (kind IN ('service','product')),
  service_id uuid,
  product_id uuid,
  professional_id uuid,
  description text NOT NULL CHECK (length(btrim(description)) BETWEEN 1 AND 200),
  quantity int NOT NULL DEFAULT 1 CHECK (quantity BETWEEN 1 AND 1000),
  unit_cents bigint NOT NULL CHECK (unit_cents >= 0 AND unit_cents <= 100000000),
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK ((kind = 'service') = (service_id IS NOT NULL)),
  CHECK ((kind = 'product') = (product_id IS NOT NULL))
);
CREATE INDEX IF NOT EXISTS tab_items_tab ON public.tab_items(tab_id);

-- Financeiro: nova origem 'tab'.
DO $s$
BEGIN
  IF to_regclass('public.fin_entries') IS NOT NULL THEN
    ALTER TABLE public.fin_entries DROP CONSTRAINT IF EXISTS fin_entries_source_check;
    ALTER TABLE public.fin_entries ADD CONSTRAINT fin_entries_source_check CHECK (source IN ('manual','work_order','commission','purchase','membership','tab'));
  END IF;
END $s$;

-- Comanda fechada/cancelada não muda; itens só em comanda aberta.
CREATE OR REPLACE FUNCTION public.tabs_guard() RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN RAISE EXCEPTION 'history_immutable'; END IF;
  IF OLD.status <> 'open' THEN RAISE EXCEPTION 'tab_locked'; END IF;
  IF NEW.client_id IS DISTINCT FROM OLD.client_id AND coalesce(current_setting('crm.merging', true), 'off') <> 'on' THEN RAISE EXCEPTION 'client_locked'; END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS tabs_guard ON public.tabs;
CREATE TRIGGER tabs_guard BEFORE UPDATE OR DELETE ON public.tabs FOR EACH ROW EXECUTE FUNCTION public.tabs_guard();

CREATE OR REPLACE FUNCTION public.tab_items_guard() RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM tabs WHERE id = coalesce(NEW.tab_id, OLD.tab_id) AND status = 'open') THEN RAISE EXCEPTION 'tab_locked'; END IF;
  RETURN coalesce(NEW, OLD);
END $$;
DROP TRIGGER IF EXISTS tab_items_guard ON public.tab_items;
CREATE TRIGGER tab_items_guard BEFORE INSERT OR UPDATE OR DELETE ON public.tab_items FOR EACH ROW EXECUTE FUNCTION public.tab_items_guard();

CREATE OR REPLACE FUNCTION public.tab_require(p_salon uuid) RETURNS void LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT public.tenant_can(p_salon, 'schedule.manage') THEN RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501'; END IF;
  IF NOT public.tenant_has_module(p_salon, 'comandas') THEN RAISE EXCEPTION 'module_disabled' USING ERRCODE = '42501'; END IF;
END $$;

-- RPCs ----------------------------------------------------------------------------------------------------------------
-- Abre a comanda. Com agendamento: traz os serviços dele (itens da Agenda 2.0 ou o serviço principal) e o profissional.
CREATE OR REPLACE FUNCTION public.tab_open(p_salon uuid, p_client uuid, p_appointment uuid DEFAULT NULL)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_id uuid; a record;
BEGIN
  PERFORM public.tab_require(p_salon);
  IF NOT EXISTS (SELECT 1 FROM clients WHERE id = p_client AND salon_id = p_salon) THEN RAISE EXCEPTION 'client_not_found'; END IF;
  IF p_appointment IS NOT NULL THEN
    SELECT id, client_id, service_id, professional_id INTO a FROM appointments WHERE id = p_appointment AND salon_id = p_salon;
    IF a.id IS NULL OR a.client_id IS DISTINCT FROM p_client THEN RAISE EXCEPTION 'appointment_not_found'; END IF;
    SELECT id INTO v_id FROM tabs WHERE appointment_id = p_appointment AND status <> 'cancelled';
    IF v_id IS NOT NULL THEN RETURN v_id; END IF;
  END IF;
  INSERT INTO tabs(salon_id, number, client_id, appointment_id) VALUES (p_salon, public.qo_next_number(p_salon, 'tabs'), p_client, p_appointment) RETURNING id INTO v_id;
  IF p_appointment IS NOT NULL THEN
    IF to_regclass('public.appointment_items') IS NOT NULL AND EXISTS (SELECT 1 FROM appointment_items WHERE appointment_id = p_appointment) THEN
      INSERT INTO tab_items(tab_id, salon_id, kind, service_id, professional_id, description, quantity, unit_cents)
      SELECT v_id, p_salon, 'service', ai.service_id, a.professional_id, s.name, ai.quantity, round(ai.unit_price * 100)::bigint
        FROM appointment_items ai JOIN services s ON s.id = ai.service_id WHERE ai.appointment_id = p_appointment ORDER BY ai.position;
    ELSIF a.service_id IS NOT NULL THEN
      INSERT INTO tab_items(tab_id, salon_id, kind, service_id, professional_id, description, quantity, unit_cents)
      SELECT v_id, p_salon, 'service', s.id, a.professional_id, s.name, 1, round(coalesce(s.price, 0) * 100)::bigint FROM services s WHERE s.id = a.service_id;
    END IF;
  END IF;
  RETURN v_id;
END $$;

CREATE OR REPLACE FUNCTION public.tab_add_item(p_salon uuid, p_tab uuid, p_kind text, p_ref uuid, p_professional uuid, p_quantity int, p_unit_cents bigint DEFAULT NULL)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_id uuid; v_name text; v_price numeric;
BEGIN
  PERFORM public.tab_require(p_salon);
  IF NOT EXISTS (SELECT 1 FROM tabs WHERE id = p_tab AND salon_id = p_salon AND status = 'open') THEN RAISE EXCEPTION 'tab_locked'; END IF;
  IF p_kind NOT IN ('service','product') OR coalesce(p_quantity, 0) NOT BETWEEN 1 AND 1000 OR coalesce(p_unit_cents, 0) < 0 THEN RAISE EXCEPTION 'invalid_item'; END IF;
  IF p_kind = 'service' THEN SELECT name, price INTO v_name, v_price FROM services WHERE id = p_ref AND salon_id = p_salon;
  ELSE SELECT name, price INTO v_name, v_price FROM products WHERE id = p_ref AND salon_id = p_salon; END IF;
  IF v_name IS NULL THEN RAISE EXCEPTION 'item_not_found'; END IF;
  IF p_professional IS NOT NULL AND NOT EXISTS (SELECT 1 FROM professionals WHERE id = p_professional AND salon_id = p_salon) THEN RAISE EXCEPTION 'professional_not_found'; END IF;
  INSERT INTO tab_items(tab_id, salon_id, kind, service_id, product_id, professional_id, description, quantity, unit_cents)
  VALUES (p_tab, p_salon, p_kind, CASE WHEN p_kind = 'service' THEN p_ref END, CASE WHEN p_kind = 'product' THEN p_ref END, p_professional, v_name,
          p_quantity, coalesce(p_unit_cents, round(coalesce(v_price, 0) * 100)::bigint))
  RETURNING id INTO v_id;
  RETURN v_id;
END $$;

CREATE OR REPLACE FUNCTION public.tab_remove_item(p_salon uuid, p_item uuid)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  PERFORM public.tab_require(p_salon);
  DELETE FROM tab_items WHERE id = p_item AND salon_id = p_salon;
  RETURN FOUND;
END $$;

-- Fecha: atômico e único. Produtos saem do estoque; um título por profissional (sem profissional: título sem comissão);
-- desconto rateado na proporção de cada grupo; pagamento registrado; agendamento vinculado concluído.
CREATE OR REPLACE FUNCTION public.tab_close(p_salon uuid, p_tab uuid, p_discount_cents bigint, p_method text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE t tabs; v_sub bigint; v_total bigint; g record; v_entry uuid; v_inst uuid; v_left bigint; v_part bigint; v_stock_mode boolean; it record; v_groups int; v_i int := 0;
BEGIN
  PERFORM public.tab_require(p_salon);
  PERFORM public.fin_require(p_salon);
  SELECT * INTO t FROM tabs WHERE id = p_tab AND salon_id = p_salon FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'tab_not_found'; END IF;
  IF t.status = 'closed' THEN RETURN jsonb_build_object('status', 'closed', 'total_cents', t.total_cents, 'repeated', true); END IF;
  IF t.status <> 'open' THEN RAISE EXCEPTION 'tab_locked'; END IF;
  IF p_method IS NULL OR p_method NOT IN ('cash','pix','card','transfer','other') THEN RAISE EXCEPTION 'invalid_method'; END IF;
  SELECT coalesce(sum(quantity * unit_cents), 0) INTO v_sub FROM tab_items WHERE tab_id = t.id;
  IF v_sub <= 0 THEN RAISE EXCEPTION 'empty_tab'; END IF;
  IF coalesce(p_discount_cents, 0) < 0 OR coalesce(p_discount_cents, 0) > v_sub THEN RAISE EXCEPTION 'invalid_discount'; END IF;
  v_total := v_sub - coalesce(p_discount_cents, 0);
  -- Produtos: estoque profissional (FEFO) se ativo; senão, o saldo simples de products.stock (como a loja). Nunca negativo.
  v_stock_mode := public.tenant_has_module(p_salon, 'estoque');
  FOR it IN SELECT product_id, sum(quantity)::int q FROM tab_items WHERE tab_id = t.id AND kind = 'product' GROUP BY product_id LOOP
    IF v_stock_mode THEN PERFORM public.inv_take(p_salon, it.product_id, it.q, 'sale', 'sale', t.id, 'Comanda nº ' || t.number);
    ELSE
      UPDATE products SET stock = stock - it.q WHERE id = it.product_id AND salon_id = p_salon AND coalesce(stock, 0) >= it.q;
      IF NOT FOUND THEN RAISE EXCEPTION 'insufficient_stock'; END IF;
    END IF;
  END LOOP;
  -- Títulos por profissional, desconto rateado (o último grupo absorve o arredondamento).
  SELECT count(DISTINCT coalesce(professional_id::text, '-')) INTO v_groups FROM tab_items WHERE tab_id = t.id;
  v_left := coalesce(p_discount_cents, 0);
  FOR g IN SELECT professional_id, sum(quantity * unit_cents)::bigint s FROM tab_items WHERE tab_id = t.id GROUP BY professional_id ORDER BY professional_id NULLS LAST LOOP
    v_i := v_i + 1;
    v_part := CASE WHEN v_i = v_groups THEN v_left ELSE round(coalesce(p_discount_cents, 0)::numeric * g.s / v_sub)::bigint END;
    v_left := v_left - v_part;
    CONTINUE WHEN g.s - v_part <= 0;
    v_entry := public.fin_insert_entry(p_salon, 'receivable', 'Comanda nº ' || t.number, g.s - v_part, 1, current_date, t.client_id, NULL,
      'Comandas', g.professional_id, NULL, 'tab', CASE WHEN v_i = 1 THEN t.id ELSE gen_random_uuid() END);
    SELECT id INTO v_inst FROM fin_installments WHERE entry_id = v_entry;
    PERFORM public.fin_pay(p_salon, v_inst, g.s - v_part, p_method, current_date, 'Comanda nº ' || t.number);
  END LOOP;
  UPDATE tabs SET status = 'closed', discount_cents = coalesce(p_discount_cents, 0), total_cents = v_total, payment_method = p_method, closed_at = now(), closed_by = auth.uid() WHERE id = t.id;
  IF t.appointment_id IS NOT NULL THEN UPDATE appointments SET status = 'completed' WHERE id = t.appointment_id AND salon_id = p_salon AND status IN ('pending','confirmed'); END IF;
  RETURN jsonb_build_object('status', 'closed', 'total_cents', v_total, 'repeated', false);
END $$;

CREATE OR REPLACE FUNCTION public.tab_cancel(p_salon uuid, p_tab uuid, p_reason text)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  PERFORM public.tab_require(p_salon);
  IF p_reason IS NULL OR length(btrim(p_reason)) < 3 THEN RAISE EXCEPTION 'reason_required'; END IF;
  UPDATE tabs SET status = 'cancelled', cancelled_reason = left(btrim(p_reason), 300) WHERE id = p_tab AND salon_id = p_salon AND status = 'open';
  IF NOT FOUND THEN RAISE EXCEPTION 'tab_locked'; END IF;
  RETURN true;
END $$;

CREATE OR REPLACE FUNCTION public.tab_list(p_salon uuid, p_status text DEFAULT 'open')
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  PERFORM public.tab_require(p_salon);
  RETURN coalesce((SELECT jsonb_agg(jsonb_build_object('id', t.id, 'number', t.number, 'client_id', t.client_id, 'client_name', c.name, 'status', t.status,
      'appointment_id', t.appointment_id, 'created_at', t.created_at, 'closed_at', t.closed_at, 'discount_cents', t.discount_cents, 'total_cents', t.total_cents,
      'payment_method', t.payment_method,
      'subtotal_cents', (SELECT coalesce(sum(quantity * unit_cents), 0) FROM tab_items WHERE tab_id = t.id),
      'items', coalesce((SELECT jsonb_agg(jsonb_build_object('id', i.id, 'kind', i.kind, 'description', i.description, 'quantity', i.quantity, 'unit_cents', i.unit_cents,
          'professional_id', i.professional_id, 'professional_name', p.name) ORDER BY i.created_at) FROM tab_items i LEFT JOIN professionals p ON p.id = i.professional_id WHERE i.tab_id = t.id), '[]'::jsonb))
      ORDER BY t.created_at DESC)
    FROM tabs t JOIN clients c ON c.id = t.client_id WHERE t.salon_id = p_salon AND (p_status IS NULL OR t.status = p_status) AND t.created_at > now() - interval '60 days'), '[]'::jsonb);
END $$;

-- Fusão de cadastros: comandas passam ao cliente principal.
DO $m$
DECLARE v_def text; v_new text;
BEGIN
  IF to_regprocedure('public.crm_merge_reference_map()') IS NOT NULL
     AND position('''tabs''' IN pg_get_functiondef('public.crm_merge_reference_map()'::regprocedure)) = 0 THEN
    v_def := pg_get_functiondef('public.crm_merge_reference_map()'::regprocedure);
    v_new := replace(v_def, $a$('clients','merged_into','self'),$a$, $b$('clients','merged_into','self'), ('tabs','client_id','move'),$b$);
    IF v_new = v_def THEN RAISE EXCEPTION 'tab_patch_failed: crm_merge_reference_map'; END IF;
    EXECUTE v_new;
  END IF;
END $m$;

DO $g$ DECLARE t text; BEGIN
  FOREACH t IN ARRAY ARRAY['tabs','tab_items'] LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('REVOKE ALL ON public.%I FROM PUBLIC, anon, authenticated', t);
    EXECUTE format('GRANT ALL ON public.%I TO service_role', t);
    EXECUTE format('GRANT SELECT ON public.%I TO authenticated', t);
    EXECUTE format('DROP POLICY IF EXISTS %1$s_read ON public.%1$I', t);
    EXECUTE format('CREATE POLICY %1$s_read ON public.%1$I FOR SELECT TO authenticated USING (public.tenant_can_manage(salon_id))', t);
  END LOOP;
END $g$;
REVOKE ALL ON FUNCTION public.tabs_guard(), public.tab_items_guard(), public.tab_require(uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.tab_open(uuid, uuid, uuid), public.tab_add_item(uuid, uuid, text, uuid, uuid, int, bigint), public.tab_remove_item(uuid, uuid),
  public.tab_close(uuid, uuid, bigint, text), public.tab_cancel(uuid, uuid, text), public.tab_list(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.tab_open(uuid, uuid, uuid), public.tab_add_item(uuid, uuid, text, uuid, uuid, int, bigint), public.tab_remove_item(uuid, uuid),
  public.tab_close(uuid, uuid, bigint, text), public.tab_cancel(uuid, uuid, text), public.tab_list(uuid, text) TO authenticated;

COMMIT;

-- Rollback (manual; exportar comandas antes): DELETE FROM segment_modules/module_dependencies/business_modules WHERE key 'comandas';
--  restaurar fin_entries_source_check sem 'tab'; recriar crm_merge_reference_map sem tabs; DROP FUNCTION das RPCs tab_*; DROP TABLE public.tab_items, public.tabs.
