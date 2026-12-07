-- Estoque profissional (parte 2): consulta, alertas, ficha técnica de serviços, consumo por atendimento ou OS e
-- integração de compras com contas a pagar.
--  * Ficha técnica: quanto de cada insumo um serviço gasta (inv_service_materials).
--  * Consumo: baixa os materiais da ficha de um atendimento concluído ou de uma OS — uma vez só por origem
--    (inv_consumptions). Reabrir o atendimento NÃO devolve estoque; devolução é ação explícita com motivo.
--  * Compras → financeiro: lança a conta a pagar do que foi recebido, uma vez por pedido (fin_entries.source='purchase').
--  * Estoque não lê nada clínico: só agendamento (data, serviço) e OS (número), nunca anotações ou prontuário.
-- Aditiva e idempotente.
BEGIN;

CREATE TABLE IF NOT EXISTS public.inv_service_materials (
  salon_id uuid NOT NULL,
  service_id uuid NOT NULL,
  product_id uuid NOT NULL,
  quantity int NOT NULL CHECK (quantity BETWEEN 1 AND 100000),
  PRIMARY KEY (service_id, product_id)
);
CREATE INDEX IF NOT EXISTS inv_service_materials_salon ON public.inv_service_materials(salon_id, service_id);

CREATE TABLE IF NOT EXISTS public.inv_consumptions (
  salon_id uuid NOT NULL,
  ref_type text NOT NULL CHECK (ref_type IN ('appointment','work_order')),
  ref_id uuid NOT NULL,
  items jsonb NOT NULL,
  actor uuid DEFAULT auth.uid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (ref_type, ref_id)
);
DROP TRIGGER IF EXISTS inv_consumptions_immutable ON public.inv_consumptions;
CREATE TRIGGER inv_consumptions_immutable BEFORE UPDATE OR DELETE ON public.inv_consumptions FOR EACH ROW EXECUTE FUNCTION public.inv_immutable();

-- Financeiro: nova origem 'purchase' (pedido de compra). Uma conta por pedido (índice fin_entries_source já existe).
DO $s$
BEGIN
  IF to_regclass('public.fin_entries') IS NOT NULL THEN
    ALTER TABLE public.fin_entries DROP CONSTRAINT IF EXISTS fin_entries_source_check;
    ALTER TABLE public.fin_entries ADD CONSTRAINT fin_entries_source_check CHECK (source IN ('manual','work_order','commission','purchase'));
  END IF;
END $s$;

-- Ficha técnica ------------------------------------------------------------------------------------------------------
-- Substitui a ficha do serviço. p_items = [{product_id, quantity}] (lista vazia apaga).
CREATE OR REPLACE FUNCTION public.inv_set_recipe(p_salon uuid, p_service uuid, p_items jsonb)
RETURNS int LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE it jsonb;
BEGIN
  PERFORM public.inv_require(p_salon);
  IF NOT EXISTS (SELECT 1 FROM services WHERE id = p_service AND salon_id = p_salon) THEN RAISE EXCEPTION 'service_not_found'; END IF;
  IF p_items IS NULL OR jsonb_typeof(p_items) <> 'array' OR jsonb_array_length(p_items) > 50 THEN RAISE EXCEPTION 'invalid_items'; END IF;
  FOR it IN SELECT * FROM jsonb_array_elements(p_items) LOOP
    IF coalesce((it->>'quantity')::int, 0) < 1 THEN RAISE EXCEPTION 'invalid_items'; END IF;
    IF NOT EXISTS (SELECT 1 FROM products WHERE id = (it->>'product_id')::uuid AND salon_id = p_salon) THEN RAISE EXCEPTION 'product_not_found'; END IF;
  END LOOP;
  DELETE FROM inv_service_materials WHERE service_id = p_service AND salon_id = p_salon;
  INSERT INTO inv_service_materials(salon_id, service_id, product_id, quantity)
  SELECT p_salon, p_service, (e->>'product_id')::uuid, sum((e->>'quantity')::int) FROM jsonb_array_elements(p_items) e GROUP BY 3;
  RETURN (SELECT count(*) FROM inv_service_materials WHERE service_id = p_service)::int;
END $$;

-- Consumo -------------------------------------------------------------------------------------------------------------
-- Baixa os materiais da ficha técnica de um atendimento concluído (todos os serviços dele) ou de uma OS (serviços da OS).
-- Uma vez por origem: repetir devolve o registro anterior sem baixar de novo. Equipe do salão pode registrar.
CREATE OR REPLACE FUNCTION public.inv_consume(p_salon uuid, p_ref_type text, p_ref_id uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_prev inv_consumptions; v_items jsonb; m record; v_ok boolean;
BEGIN
  PERFORM public.inv_require_staff(p_salon);
  IF p_ref_type NOT IN ('appointment','work_order') THEN RAISE EXCEPTION 'invalid_reference'; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('inv_consume:' || p_ref_type || p_ref_id::text, 0));
  SELECT * INTO v_prev FROM inv_consumptions WHERE ref_type = p_ref_type AND ref_id = p_ref_id;
  IF FOUND THEN
    IF v_prev.salon_id <> p_salon THEN RAISE EXCEPTION 'invalid_reference'; END IF;
    RETURN jsonb_build_object('status', 'already_consumed', 'items', v_prev.items);
  END IF;
  IF p_ref_type = 'appointment' THEN
    EXECUTE 'SELECT EXISTS (SELECT 1 FROM public.appointments WHERE id = $1 AND salon_id = $2 AND status = ''completed'')' INTO v_ok USING p_ref_id, p_salon;
    IF NOT v_ok THEN RAISE EXCEPTION 'appointment_not_completed'; END IF;
    CREATE TEMP TABLE IF NOT EXISTS _inv_need(product_id uuid, quantity int) ON COMMIT DROP;
    DELETE FROM _inv_need;
    -- Serviços do atendimento: itens (Agenda 2.0) ou, se não houver, o serviço principal.
    IF to_regclass('public.appointment_items') IS NOT NULL AND EXISTS (SELECT 1 FROM appointment_items WHERE appointment_id = p_ref_id) THEN
      INSERT INTO _inv_need SELECT sm.product_id, sum(sm.quantity * ai.quantity)::int FROM appointment_items ai
        JOIN inv_service_materials sm ON sm.service_id = ai.service_id AND sm.salon_id = p_salon WHERE ai.appointment_id = p_ref_id GROUP BY 1;
    ELSE
      INSERT INTO _inv_need SELECT sm.product_id, sm.quantity FROM appointments a
        JOIN inv_service_materials sm ON sm.service_id = a.service_id AND sm.salon_id = p_salon WHERE a.id = p_ref_id;
    END IF;
  ELSE
    IF to_regclass('public.work_orders') IS NULL THEN RAISE EXCEPTION 'invalid_reference'; END IF;
    EXECUTE 'SELECT EXISTS (SELECT 1 FROM public.work_orders WHERE id = $1 AND salon_id = $2 AND status <> ''cancelled'')' INTO v_ok USING p_ref_id, p_salon;
    IF NOT v_ok THEN RAISE EXCEPTION 'work_order_not_found'; END IF;
    CREATE TEMP TABLE IF NOT EXISTS _inv_need(product_id uuid, quantity int) ON COMMIT DROP;
    DELETE FROM _inv_need;
    -- Serviços da OS: materiais da ficha. Produtos lançados como item da OS: a própria quantidade.
    EXECUTE $q$INSERT INTO _inv_need SELECT x.product_id, sum(x.q)::int FROM (
        SELECT sm.product_id, sm.quantity * ceil(i.quantity)::int AS q FROM public.work_order_items i
          JOIN public.inv_service_materials sm ON sm.service_id = i.service_id AND sm.salon_id = $2 WHERE i.work_order_id = $1 AND i.kind = 'service'
        UNION ALL SELECT i.product_id, ceil(i.quantity)::int FROM public.work_order_items i WHERE i.work_order_id = $1 AND i.kind = 'product') x
      GROUP BY 1$q$ USING p_ref_id, p_salon;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM _inv_need) THEN RAISE EXCEPTION 'no_recipe'; END IF;
  FOR m IN SELECT * FROM _inv_need ORDER BY product_id LOOP
    PERFORM public.inv_take(p_salon, m.product_id, m.quantity, 'consumption', p_ref_type, p_ref_id, NULL);
  END LOOP;
  SELECT jsonb_agg(jsonb_build_object('product_id', n.product_id, 'name', p.name, 'quantity', n.quantity, 'unit', p.unit) ORDER BY p.name)
    INTO v_items FROM _inv_need n JOIN products p ON p.id = n.product_id;
  INSERT INTO inv_consumptions(salon_id, ref_type, ref_id, items) VALUES (p_salon, p_ref_type, p_ref_id, v_items);
  RETURN jsonb_build_object('status', 'consumed', 'items', v_items);
END $$;

-- Compras → contas a pagar -------------------------------------------------------------------------------------------
-- Valor = soma do recebido × custo. Uma conta por pedido; cancelar a conta libera o pedido para lançar de novo.
CREATE OR REPLACE FUNCTION public.inv_bill_po(p_salon uuid, p_po uuid, p_installments int DEFAULT 1, p_first_due date DEFAULT NULL)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE po inv_purchase_orders; v_total bigint; v_sup text;
BEGIN
  PERFORM public.inv_require(p_salon);
  PERFORM public.fin_require(p_salon);
  SELECT * INTO po FROM inv_purchase_orders WHERE id = p_po AND salon_id = p_salon FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'po_not_found'; END IF;
  SELECT coalesce(sum(received * unit_cost_cents), 0) INTO v_total FROM inv_po_items WHERE po_id = po.id;
  IF v_total <= 0 THEN RAISE EXCEPTION 'nothing_received'; END IF;
  IF EXISTS (SELECT 1 FROM fin_entries WHERE source = 'purchase' AND source_id = po.id AND status <> 'cancelled') THEN RAISE EXCEPTION 'already_billed'; END IF;
  SELECT name INTO v_sup FROM inv_suppliers WHERE id = po.supplier_id;
  RETURN public.fin_insert_entry(p_salon, 'payable', 'Compra nº ' || po.number || ' — ' || v_sup, v_total, coalesce(p_installments, 1),
    coalesce(p_first_due, current_date), NULL, v_sup, 'Compras', NULL, NULL, 'purchase', po.id);
END $$;

-- Consulta ------------------------------------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.inv_overview(p_salon uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE v_fin boolean := public.tenant_has_module(p_salon, 'financeiro_completo') AND to_regclass('public.fin_entries') IS NOT NULL;
BEGIN
  PERFORM public.inv_require(p_salon);
  RETURN jsonb_build_object(
    'items', coalesce((SELECT jsonb_agg(jsonb_build_object('id', p.id, 'name', p.name, 'kind', p.item_kind, 'unit', p.unit, 'stock', coalesce(p.stock, 0),
        'min_stock', p.min_stock, 'cost_cents', p.cost_cents, 'price', p.price, 'low', coalesce(p.stock, 0) <= p.min_stock AND p.min_stock > 0,
        'next_expiry', (SELECT min(l.expires_on) FROM inv_lots l WHERE l.product_id = p.id AND l.quantity > 0)) ORDER BY p.name)
      FROM products p WHERE p.salon_id = p_salon), '[]'::jsonb),
    'suppliers', coalesce((SELECT jsonb_agg(jsonb_build_object('id', id, 'name', name, 'document', document, 'phone', phone) ORDER BY name)
      FROM inv_suppliers WHERE salon_id = p_salon AND NOT archived), '[]'::jsonb),
    'orders', coalesce((SELECT jsonb_agg(jsonb_build_object('id', o.id, 'number', o.number, 'supplier_name', s.name, 'status', o.status, 'created_at', o.created_at,
        'total_cents', (SELECT sum(quantity * unit_cost_cents) FROM inv_po_items WHERE po_id = o.id),
        'received_cents', (SELECT sum(received * unit_cost_cents) FROM inv_po_items WHERE po_id = o.id),
        'billed', CASE WHEN v_fin THEN EXISTS (SELECT 1 FROM fin_entries f WHERE f.source = 'purchase' AND f.source_id = o.id AND f.status <> 'cancelled') ELSE NULL END,
        'items', (SELECT jsonb_agg(jsonb_build_object('id', i.id, 'product_id', i.product_id, 'name', p.name, 'unit', p.unit, 'quantity', i.quantity,
                   'received', i.received, 'unit_cost_cents', i.unit_cost_cents) ORDER BY p.name) FROM inv_po_items i JOIN products p ON p.id = i.product_id WHERE i.po_id = o.id))
        ORDER BY o.number DESC)
      FROM inv_purchase_orders o JOIN inv_suppliers s ON s.id = o.supplier_id WHERE o.salon_id = p_salon), '[]'::jsonb),
    'expiring', coalesce((SELECT jsonb_agg(jsonb_build_object('product_id', l.product_id, 'name', p.name, 'lot', l.code, 'expires_on', l.expires_on,
        'quantity', l.quantity, 'expired', l.expires_on < current_date) ORDER BY l.expires_on)
      FROM inv_lots l JOIN products p ON p.id = l.product_id WHERE l.salon_id = p_salon AND l.quantity > 0 AND l.expires_on <= current_date + 30), '[]'::jsonb),
    'finance_enabled', v_fin);
END $$;

CREATE OR REPLACE FUNCTION public.inv_movements_list(p_salon uuid, p_product uuid DEFAULT NULL, p_limit int DEFAULT 100)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  PERFORM public.inv_require(p_salon);
  RETURN coalesce((SELECT jsonb_agg(x.j ORDER BY x.created_at DESC) FROM (
    SELECT m.created_at, jsonb_build_object('id', m.id, 'product_id', m.product_id, 'name', p.name, 'unit', p.unit, 'kind', m.kind, 'quantity', m.quantity,
      'stock_after', m.stock_after, 'lot', l.code, 'reason', m.reason, 'ref_type', m.ref_type, 'at', m.created_at) j
    FROM inv_movements m JOIN products p ON p.id = m.product_id LEFT JOIN inv_lots l ON l.id = m.lot_id
   WHERE m.salon_id = p_salon AND (p_product IS NULL OR m.product_id = p_product)
   ORDER BY m.created_at DESC LIMIT least(greatest(coalesce(p_limit, 100), 1), 500)) x), '[]'::jsonb);
END $$;

-- Relatório de consumo: saídas por item no período (consumo, venda, ajuste, devolução ao fornecedor).
CREATE OR REPLACE FUNCTION public.inv_usage_report(p_salon uuid, p_from date DEFAULT NULL, p_to date DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE v_from date := coalesce(p_from, date_trunc('month', current_date)::date); v_to date := coalesce(p_to, current_date);
BEGIN
  PERFORM public.inv_require(p_salon);
  RETURN jsonb_build_object('from', v_from, 'to', v_to, 'rows', coalesce((SELECT jsonb_agg(jsonb_build_object('product_id', x.product_id, 'name', x.name, 'unit', x.unit,
      'consumption', x.c, 'sale', x.s, 'adjustment', x.a, 'returned', x.r, 'cost_cents', x.cost) ORDER BY x.name) FROM (
    SELECT m.product_id, p.name, p.unit,
      -coalesce(sum(m.quantity) FILTER (WHERE m.kind = 'consumption'), 0) AS c, -coalesce(sum(m.quantity) FILTER (WHERE m.kind = 'sale'), 0) AS s,
      -coalesce(sum(m.quantity) FILTER (WHERE m.kind IN ('adjustment','count') AND m.quantity < 0), 0) AS a,
      -coalesce(sum(m.quantity) FILTER (WHERE m.kind = 'return_supplier'), 0) AS r,
      -coalesce(sum(m.quantity) FILTER (WHERE m.kind = 'consumption'), 0) * coalesce(p.cost_cents, 0) AS cost
    FROM inv_movements m JOIN products p ON p.id = m.product_id
   WHERE m.salon_id = p_salon AND m.quantity < 0 AND m.created_at::date BETWEEN v_from AND v_to GROUP BY m.product_id, p.name, p.unit, p.cost_cents) x), '[]'::jsonb));
END $$;

CREATE OR REPLACE FUNCTION public.inv_recipes(p_salon uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  PERFORM public.inv_require(p_salon);
  RETURN coalesce((SELECT jsonb_agg(jsonb_build_object('service_id', s.id, 'service_name', s.name,
      'items', coalesce((SELECT jsonb_agg(jsonb_build_object('product_id', m.product_id, 'name', p.name, 'unit', p.unit, 'quantity', m.quantity) ORDER BY p.name)
        FROM inv_service_materials m JOIN products p ON p.id = m.product_id WHERE m.service_id = s.id), '[]'::jsonb)) ORDER BY s.name)
    FROM services s WHERE s.salon_id = p_salon), '[]'::jsonb);
END $$;

-- Permissões ----------------------------------------------------------------------------------------------------------
DO $g$ DECLARE t text; BEGIN
  FOREACH t IN ARRAY ARRAY['inv_service_materials','inv_consumptions'] LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('REVOKE ALL ON public.%I FROM PUBLIC, anon, authenticated', t);
    EXECUTE format('GRANT ALL ON public.%I TO service_role', t);
    EXECUTE format('GRANT SELECT ON public.%I TO authenticated', t);
    EXECUTE format('DROP POLICY IF EXISTS %1$s_read ON public.%1$I', t);
    EXECUTE format('CREATE POLICY %1$s_read ON public.%1$I FOR SELECT TO authenticated USING (public.tenant_can_manage(salon_id))', t);
  END LOOP;
END $g$;
REVOKE ALL ON FUNCTION public.inv_set_recipe(uuid, uuid, jsonb), public.inv_consume(uuid, text, uuid), public.inv_bill_po(uuid, uuid, int, date),
  public.inv_overview(uuid), public.inv_movements_list(uuid, uuid, int), public.inv_usage_report(uuid, date, date), public.inv_recipes(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.inv_set_recipe(uuid, uuid, jsonb), public.inv_consume(uuid, text, uuid), public.inv_bill_po(uuid, uuid, int, date),
  public.inv_overview(uuid), public.inv_movements_list(uuid, uuid, int), public.inv_usage_report(uuid, date, date), public.inv_recipes(uuid) TO authenticated;

COMMIT;

-- Rollback (manual): DROP FUNCTION das RPCs acima; DROP TABLE public.inv_consumptions, public.inv_service_materials;
--  restaurar fin_entries_source_check sem 'purchase' (antes, cancelar contas com source='purchase').
