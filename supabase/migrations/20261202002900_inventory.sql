-- Estoque profissional (parte 1): itens, fornecedores, pedidos de compra com vários itens, recebimento integral ou parcial
-- com lote/validade/custo, saídas FEFO, devoluções, ajustes com motivo, inventário e histórico imutável.
--  * Um motor só para todos os segmentos: o item é o produto do salão (products), com tipo (revenda, insumo ou ambos),
--    unidade, estoque mínimo e custo. Quantidades inteiras na menor unidade (un, ml, g).
--  * Saldo em products.stock, sempre mudado junto com uma linha de inv_movements, com trava na linha do produto.
--  * Módulo 'estoque' é OPT-IN: só vale quando a plataforma libera (tenant_modules.enabled + granted_by_platform), nem no
--    legado nem por sugestão de segmento. Nenhuma empresa existente muda de comportamento com esta migration.
--  * Repetição segura: cada operação de escrita aceita chave de requisição (inv_requests); repetir devolve o mesmo resultado.
-- Aditiva e idempotente.
BEGIN;

-- Catálogo: módulo opt-in --------------------------------------------------------------------------------------------
ALTER TABLE public.business_modules ADD COLUMN IF NOT EXISTS opt_in boolean NOT NULL DEFAULT false;

DO $p$
DECLARE v_def text; v_new text;
BEGIN
  v_def := pg_get_functiondef('public.tenant_active_modules(uuid)'::regprocedure);
  IF position('opt_in' IN v_def) = 0 THEN
    v_new := replace(v_def, $a$     WHERE m.status IN ('available','beta')
       AND (m.is_core OR NOT EXISTS$a$, $b$     WHERE m.status IN ('available','beta')
       AND (NOT m.opt_in OR EXISTS (SELECT 1 FROM tenant_modules o WHERE o.salon_id = p_salon AND o.module_key = m.key AND o.enabled AND o.granted_by_platform))
       AND (m.is_core OR NOT EXISTS$b$);
    v_new := replace(v_new, $a$   WHERE m.is_core OR (
     NOT EXISTS$a$, $b$   WHERE m.is_core OR (
     (NOT m.opt_in OR EXISTS (SELECT 1 FROM tenant_modules o WHERE o.salon_id = p_salon AND o.module_key = c.key AND o.enabled AND o.granted_by_platform))
     AND NOT EXISTS$b$);
    IF length(v_new) - length(v_def) < 300 THEN RAISE EXCEPTION 'inv_patch_failed: tenant_active_modules'; END IF;
    EXECUTE v_new;
  END IF;
END $p$;

-- Estabelecimento não liga módulo opt-in sozinho: nem pelo painel (set_tenant_module) nem pelo onboarding (provision_tenant).
-- Só a plataforma (sa_set_tenant_module, com motivo e auditoria). Desligar continua livre.
DO $o$
DECLARE f text; v_def text; v_new text;
BEGIN
  FOREACH f IN ARRAY ARRAY['public.set_tenant_module(uuid,text,boolean)', 'public.provision_tenant(uuid,text,text[],jsonb,jsonb,boolean,text)'] LOOP
    v_def := pg_get_functiondef(f::regprocedure);
    CONTINUE WHEN position('module_requires_platform' IN v_def) > 0;
    IF f LIKE '%set_tenant_module%' THEN
      v_new := replace(v_def, $a$IF p_enabled AND m.status NOT IN ('available','beta') THEN RAISE EXCEPTION 'module_unavailable'; END IF;$a$,
        $b$IF p_enabled AND m.status NOT IN ('available','beta') THEN RAISE EXCEPTION 'module_unavailable'; END IF;
  IF p_enabled AND m.opt_in THEN RAISE EXCEPTION 'module_requires_platform'; END IF;$b$);
    ELSE
      v_new := replace(v_def, $a$    INSERT INTO tenant_modules (salon_id, module_key, enabled, updated_by) VALUES (p_salon, v_item->>'key', (v_item->>'enabled')::boolean, auth.uid())$a$,
        $b$    IF (v_item->>'enabled')::boolean AND EXISTS (SELECT 1 FROM business_modules WHERE key = v_item->>'key' AND opt_in) THEN
      RAISE EXCEPTION 'module_requires_platform';
    END IF;
    INSERT INTO tenant_modules (salon_id, module_key, enabled, updated_by) VALUES (p_salon, v_item->>'key', (v_item->>'enabled')::boolean, auth.uid())$b$);
    END IF;
    IF v_new = v_def THEN RAISE EXCEPTION 'inv_patch_failed: %', f; END IF;
    EXECUTE v_new;
  END LOOP;
END $o$;

-- Perfil do painel: overrides passam a dizer se foram liberados pela plataforma (o front aplica a mesma regra de opt-in).
DO $f$
DECLARE v_def text; v_new text;
BEGIN
  v_def := pg_get_functiondef('public.get_tenant_profile(uuid)'::regprocedure);
  IF position('granted_by_platform' IN v_def) = 0 THEN
    v_new := replace(v_def, $a$jsonb_build_object('key', module_key, 'enabled', enabled)$a$,
      $b$jsonb_build_object('key', module_key, 'enabled', enabled, 'grantedByPlatform', granted_by_platform)$b$);
    IF v_new = v_def THEN RAISE EXCEPTION 'inv_patch_failed: get_tenant_profile'; END IF;
    EXECUTE v_new;
  END IF;
END $f$;

UPDATE public.business_modules SET status = 'available', opt_in = true, paths = ARRAY['/admin/inventory'],
  description = 'Fornecedores, compras, lotes, validade, movimentações, inventário e ficha técnica.', updated_at = now()
 WHERE key = 'estoque' AND status = 'planned';

-- Item: colunas novas no produto (não mudam a loja nem o cadastro atual) ----------------------------------------------
DO $c$
BEGIN
  IF to_regclass('public.products') IS NOT NULL THEN
    ALTER TABLE public.products ADD COLUMN IF NOT EXISTS item_kind text NOT NULL DEFAULT 'resale';
    ALTER TABLE public.products ADD COLUMN IF NOT EXISTS unit text NOT NULL DEFAULT 'un';
    ALTER TABLE public.products ADD COLUMN IF NOT EXISTS min_stock integer NOT NULL DEFAULT 0;
    ALTER TABLE public.products ADD COLUMN IF NOT EXISTS cost_cents bigint;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'products_inv_check') THEN
      ALTER TABLE public.products ADD CONSTRAINT products_inv_check CHECK (item_kind IN ('resale','supply','both')
        AND unit IN ('un','ml','g','cm','par','cx') AND min_stock >= 0 AND (cost_cents IS NULL OR cost_cents >= 0));
    END IF;
  END IF;
END $c$;

-- Tabelas -----------------------------------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.inv_suppliers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  salon_id uuid NOT NULL,
  name text NOT NULL CHECK (length(btrim(name)) BETWEEN 2 AND 160),
  document text CHECK (document IS NULL OR length(document) <= 20),
  phone text CHECK (phone IS NULL OR length(phone) <= 30),
  archived boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (salon_id, id)
);
CREATE UNIQUE INDEX IF NOT EXISTS inv_suppliers_name ON public.inv_suppliers(salon_id, lower(btrim(name)));

CREATE TABLE IF NOT EXISTS public.inv_purchase_orders (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  salon_id uuid NOT NULL,
  number int NOT NULL,
  supplier_id uuid NOT NULL,
  status text NOT NULL DEFAULT 'ordered' CHECK (status IN ('ordered','partial','received','closed','cancelled')),
  note text CHECK (note IS NULL OR length(note) <= 500),
  closed_reason text CHECK (closed_reason IS NULL OR length(closed_reason) <= 500),
  created_by uuid DEFAULT auth.uid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (salon_id, number),
  FOREIGN KEY (salon_id, supplier_id) REFERENCES public.inv_suppliers(salon_id, id)
);

CREATE TABLE IF NOT EXISTS public.inv_po_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  po_id uuid NOT NULL REFERENCES public.inv_purchase_orders(id),
  salon_id uuid NOT NULL,
  product_id uuid NOT NULL,
  quantity int NOT NULL CHECK (quantity BETWEEN 1 AND 1000000),
  received int NOT NULL DEFAULT 0 CHECK (received >= 0),
  unit_cost_cents bigint NOT NULL CHECK (unit_cost_cents >= 0 AND unit_cost_cents <= 100000000),
  CHECK (received <= quantity)
);
CREATE INDEX IF NOT EXISTS inv_po_items_po ON public.inv_po_items(po_id);

CREATE TABLE IF NOT EXISTS public.inv_lots (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  salon_id uuid NOT NULL,
  product_id uuid NOT NULL,
  code text NOT NULL CHECK (length(btrim(code)) BETWEEN 1 AND 60),
  expires_on date,
  quantity int NOT NULL DEFAULT 0 CHECK (quantity >= 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (salon_id, product_id, code)
);
CREATE INDEX IF NOT EXISTS inv_lots_fefo ON public.inv_lots(salon_id, product_id, expires_on) WHERE quantity > 0;

CREATE TABLE IF NOT EXISTS public.inv_movements (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  salon_id uuid NOT NULL,
  product_id uuid NOT NULL,
  lot_id uuid REFERENCES public.inv_lots(id),
  kind text NOT NULL CHECK (kind IN ('receipt','sale','consumption','return_supplier','return_customer','adjustment','count')),
  quantity int NOT NULL CHECK (quantity <> 0),
  stock_after int NOT NULL CHECK (stock_after >= 0),
  unit_cost_cents bigint,
  ref_type text CHECK (ref_type IS NULL OR ref_type IN ('purchase_order','appointment','work_order','sale','manual')),
  ref_id uuid,
  reason text CHECK (reason IS NULL OR length(reason) <= 300),
  actor uuid DEFAULT auth.uid(),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS inv_movements_product ON public.inv_movements(salon_id, product_id, created_at DESC);
CREATE INDEX IF NOT EXISTS inv_movements_ref ON public.inv_movements(ref_type, ref_id) WHERE ref_id IS NOT NULL;

-- Repetição segura: uma chave por empresa guarda a ação e o resultado.
CREATE TABLE IF NOT EXISTS public.inv_requests (
  salon_id uuid NOT NULL,
  request_key text NOT NULL CHECK (length(request_key) BETWEEN 8 AND 80),
  action text NOT NULL,
  target uuid,
  result jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (salon_id, request_key)
);

CREATE OR REPLACE FUNCTION public.inv_immutable() RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
BEGIN RAISE EXCEPTION 'history_immutable'; END $$;
DO $t$ DECLARE t text; BEGIN
  FOREACH t IN ARRAY ARRAY['inv_movements','inv_requests'] LOOP
    EXECUTE format('DROP TRIGGER IF EXISTS %1$s_immutable ON public.%1$I', t);
    EXECUTE format('CREATE TRIGGER %1$s_immutable BEFORE UPDATE OR DELETE ON public.%1$I FOR EACH ROW EXECUTE FUNCTION public.inv_immutable()', t);
  END LOOP;
END $t$;

-- Auxiliares ----------------------------------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.inv_require(p_salon uuid) RETURNS void LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT public.tenant_can_manage(p_salon) THEN RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501'; END IF;
  IF NOT public.tenant_has_module(p_salon, 'estoque') THEN RAISE EXCEPTION 'module_disabled' USING ERRCODE = '42501'; END IF;
END $$;

-- Equipe (dono, administrador, profissional): baixa de consumo do próprio atendimento.
CREATE OR REPLACE FUNCTION public.inv_require_staff(p_salon uuid) RETURNS void LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT public.salon_staff_can_read(p_salon) THEN RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501'; END IF;
  IF NOT public.tenant_has_module(p_salon, 'estoque') THEN RAISE EXCEPTION 'module_disabled' USING ERRCODE = '42501'; END IF;
END $$;

-- Chave já usada: devolve o resultado guardado (mesma ação) ou recusa (outra ação). Trava por chave contra corrida.
CREATE OR REPLACE FUNCTION public.inv_request_get(p_salon uuid, p_key text, p_action text, p_target uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE r inv_requests;
BEGIN
  IF p_key IS NULL OR length(p_key) NOT BETWEEN 8 AND 80 THEN RAISE EXCEPTION 'invalid_request_key'; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('inv:' || p_salon::text || ':' || p_key, 0));
  SELECT * INTO r FROM inv_requests WHERE salon_id = p_salon AND request_key = p_key;
  IF NOT FOUND THEN RETURN NULL; END IF;
  IF r.action <> p_action OR r.target IS DISTINCT FROM p_target THEN RAISE EXCEPTION 'request_key_conflict'; END IF;
  RETURN r.result;
END $$;

CREATE OR REPLACE FUNCTION public.inv_request_put(p_salon uuid, p_key text, p_action text, p_target uuid, p_result jsonb) RETURNS jsonb
LANGUAGE sql SECURITY DEFINER SET search_path = public AS $$
  INSERT INTO inv_requests(salon_id, request_key, action, target, result) VALUES (p_salon, p_key, p_action, p_target, p_result) RETURNING result;
$$;

-- Uma movimentação: trava o produto, confere saldo (nunca negativo), atualiza produto e lote, grava o histórico.
CREATE OR REPLACE FUNCTION public.inv_move(p_salon uuid, p_product uuid, p_kind text, p_qty int, p_lot uuid, p_ref_type text, p_ref_id uuid,
  p_reason text, p_cost bigint) RETURNS int LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_stock int; v_lot inv_lots;
BEGIN
  IF p_qty IS NULL OR p_qty = 0 THEN RAISE EXCEPTION 'invalid_quantity'; END IF;
  SELECT coalesce(stock, 0) INTO v_stock FROM products WHERE id = p_product AND salon_id = p_salon FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'product_not_found'; END IF;
  IF v_stock + p_qty < 0 THEN RAISE EXCEPTION 'insufficient_stock'; END IF;
  IF p_lot IS NOT NULL THEN
    SELECT * INTO v_lot FROM inv_lots WHERE id = p_lot AND salon_id = p_salon AND product_id = p_product FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'lot_not_found'; END IF;
    IF v_lot.quantity + p_qty < 0 THEN RAISE EXCEPTION 'insufficient_stock'; END IF;
    UPDATE inv_lots SET quantity = quantity + p_qty WHERE id = p_lot;
  ELSIF p_qty < 0 AND v_stock - coalesce((SELECT sum(quantity) FROM inv_lots WHERE salon_id = p_salon AND product_id = p_product), 0) + p_qty < 0 THEN
    RAISE EXCEPTION 'insufficient_stock';
  END IF;
  UPDATE products SET stock = v_stock + p_qty WHERE id = p_product;
  INSERT INTO inv_movements(salon_id, product_id, lot_id, kind, quantity, stock_after, unit_cost_cents, ref_type, ref_id, reason)
  VALUES (p_salon, p_product, p_lot, p_kind, p_qty, v_stock + p_qty, p_cost, p_ref_type, p_ref_id, left(nullif(btrim(coalesce(p_reason, '')), ''), 300));
  RETURN v_stock + p_qty;
END $$;

-- Saída por FEFO: primeiro os lotes válidos que vencem antes, depois o saldo sem lote. Lote vencido não sai sem ajuste.
CREATE OR REPLACE FUNCTION public.inv_take(p_salon uuid, p_product uuid, p_qty int, p_kind text, p_ref_type text, p_ref_id uuid, p_reason text)
RETURNS int LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_left int := p_qty; v_take int; v_stock int; l record;
BEGIN
  IF p_qty IS NULL OR p_qty <= 0 THEN RAISE EXCEPTION 'invalid_quantity'; END IF;
  SELECT coalesce(stock, 0) INTO v_stock FROM products WHERE id = p_product AND salon_id = p_salon FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'product_not_found'; END IF;
  IF v_stock < p_qty THEN RAISE EXCEPTION 'insufficient_stock'; END IF;
  FOR l IN SELECT id, quantity FROM inv_lots WHERE salon_id = p_salon AND product_id = p_product AND quantity > 0
            AND (expires_on IS NULL OR expires_on >= current_date) ORDER BY expires_on NULLS LAST, created_at FOR UPDATE LOOP
    EXIT WHEN v_left = 0;
    v_take := least(v_left, l.quantity);
    v_stock := public.inv_move(p_salon, p_product, p_kind, -v_take, l.id, p_ref_type, p_ref_id, p_reason, NULL);
    v_left := v_left - v_take;
  END LOOP;
  IF v_left > 0 THEN v_stock := public.inv_move(p_salon, p_product, p_kind, -v_left, NULL, p_ref_type, p_ref_id, p_reason, NULL); END IF;
  RETURN v_stock;
END $$;

-- Itens e fornecedores ------------------------------------------------------------------------------------------------
-- Cria ou altera o item. O saldo não muda aqui (só por movimentação). Insumo puro não aparece na loja (is_active = false).
CREATE OR REPLACE FUNCTION public.inv_upsert_item(p_salon uuid, p_product uuid, p_name text, p_kind text, p_unit text, p_min_stock int,
  p_cost_cents bigint DEFAULT NULL, p_price numeric DEFAULT NULL) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_id uuid;
BEGIN
  PERFORM public.inv_require(p_salon);
  IF p_name IS NULL OR length(btrim(p_name)) NOT BETWEEN 2 AND 120 OR p_kind NOT IN ('resale','supply','both')
     OR p_unit NOT IN ('un','ml','g','cm','par','cx') OR coalesce(p_min_stock, 0) < 0 OR coalesce(p_cost_cents, 0) < 0
     OR coalesce(p_price, 0) < 0 THEN RAISE EXCEPTION 'invalid_item'; END IF;
  IF p_product IS NULL THEN
    INSERT INTO products(salon_id, name, price, stock, item_kind, unit, min_stock, cost_cents, is_active)
    VALUES (p_salon, btrim(p_name), coalesce(p_price, 0), 0, p_kind, p_unit, coalesce(p_min_stock, 0), p_cost_cents, p_kind <> 'supply')
    RETURNING id INTO v_id;
  ELSE
    UPDATE products SET name = btrim(p_name), item_kind = p_kind, unit = p_unit, min_stock = coalesce(p_min_stock, 0),
      cost_cents = coalesce(p_cost_cents, cost_cents), price = coalesce(p_price, price),
      is_active = CASE WHEN p_kind = 'supply' THEN false ELSE is_active END
     WHERE id = p_product AND salon_id = p_salon RETURNING id INTO v_id;
    IF v_id IS NULL THEN RAISE EXCEPTION 'product_not_found'; END IF;
  END IF;
  RETURN v_id;
END $$;

CREATE OR REPLACE FUNCTION public.inv_add_supplier(p_salon uuid, p_name text, p_document text DEFAULT NULL, p_phone text DEFAULT NULL)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_id uuid;
BEGIN
  PERFORM public.inv_require(p_salon);
  IF p_name IS NULL OR length(btrim(p_name)) NOT BETWEEN 2 AND 160 THEN RAISE EXCEPTION 'invalid_supplier'; END IF;
  IF EXISTS (SELECT 1 FROM inv_suppliers WHERE salon_id = p_salon AND lower(btrim(name)) = lower(btrim(p_name))) THEN RAISE EXCEPTION 'supplier_exists'; END IF;
  INSERT INTO inv_suppliers(salon_id, name, document, phone)
  VALUES (p_salon, btrim(p_name), nullif(regexp_replace(coalesce(p_document, ''), '[^0-9A-Za-z]', '', 'g'), ''), nullif(btrim(coalesce(p_phone, '')), ''))
  RETURNING id INTO v_id;
  RETURN v_id;
END $$;

-- Pedidos de compra ---------------------------------------------------------------------------------------------------
-- p_items = [{product_id, quantity, unit_cost_cents}]
CREATE OR REPLACE FUNCTION public.inv_create_po(p_salon uuid, p_supplier uuid, p_items jsonb, p_note text DEFAULT NULL)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_id uuid; it jsonb;
BEGIN
  PERFORM public.inv_require(p_salon);
  IF NOT EXISTS (SELECT 1 FROM inv_suppliers WHERE id = p_supplier AND salon_id = p_salon AND NOT archived) THEN RAISE EXCEPTION 'supplier_not_found'; END IF;
  IF p_items IS NULL OR jsonb_typeof(p_items) <> 'array' OR jsonb_array_length(p_items) NOT BETWEEN 1 AND 100 THEN RAISE EXCEPTION 'invalid_items'; END IF;
  FOR it IN SELECT * FROM jsonb_array_elements(p_items) LOOP
    IF coalesce((it->>'quantity')::int, 0) < 1 OR coalesce((it->>'unit_cost_cents')::bigint, -1) < 0 THEN RAISE EXCEPTION 'invalid_items'; END IF;
    IF NOT EXISTS (SELECT 1 FROM products WHERE id = (it->>'product_id')::uuid AND salon_id = p_salon) THEN RAISE EXCEPTION 'product_not_found'; END IF;
  END LOOP;
  INSERT INTO inv_purchase_orders(salon_id, number, supplier_id, note)
  VALUES (p_salon, public.qo_next_number(p_salon, 'inv_purchase_orders'), p_supplier, left(nullif(btrim(coalesce(p_note, '')), ''), 500))
  RETURNING id INTO v_id;
  INSERT INTO inv_po_items(po_id, salon_id, product_id, quantity, unit_cost_cents)
  SELECT v_id, p_salon, (e->>'product_id')::uuid, (e->>'quantity')::int, (e->>'unit_cost_cents')::bigint FROM jsonb_array_elements(p_items) e;
  RETURN v_id;
END $$;

-- Recebimento integral ou parcial. p_lines = [{item_id, quantity, lot, expires_on}]. Chave repetida devolve o mesmo resultado.
CREATE OR REPLACE FUNCTION public.inv_receive(p_salon uuid, p_po uuid, p_lines jsonb, p_request_key text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE po inv_purchase_orders; ln jsonb; it inv_po_items; v_lot inv_lots; v_lot_id uuid; v_qty int; v_exp date; v_code text; v_prev jsonb; v_status text;
BEGIN
  PERFORM public.inv_require(p_salon);
  v_prev := public.inv_request_get(p_salon, p_request_key, 'receive', p_po);
  IF v_prev IS NOT NULL THEN RETURN v_prev; END IF;
  SELECT * INTO po FROM inv_purchase_orders WHERE id = p_po AND salon_id = p_salon FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'po_not_found'; END IF;
  IF po.status NOT IN ('ordered','partial') THEN RAISE EXCEPTION 'po_locked'; END IF;
  IF p_lines IS NULL OR jsonb_typeof(p_lines) <> 'array' OR jsonb_array_length(p_lines) = 0 THEN RAISE EXCEPTION 'invalid_items'; END IF;
  FOR ln IN SELECT * FROM jsonb_array_elements(p_lines) LOOP
    SELECT * INTO it FROM inv_po_items WHERE id = (ln->>'item_id')::uuid AND po_id = po.id FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'invalid_items'; END IF;
    v_qty := coalesce((ln->>'quantity')::int, 0);
    IF v_qty < 1 THEN RAISE EXCEPTION 'invalid_quantity'; END IF;
    IF v_qty > it.quantity - it.received THEN RAISE EXCEPTION 'exceeds_ordered'; END IF;
    v_code := nullif(btrim(coalesce(ln->>'lot', '')), '');
    v_exp := nullif(ln->>'expires_on', '')::date;
    IF v_exp IS NOT NULL AND v_exp < current_date THEN RAISE EXCEPTION 'lot_expired'; END IF;
    v_lot_id := NULL;
    IF v_code IS NOT NULL THEN
      SELECT * INTO v_lot FROM inv_lots WHERE salon_id = p_salon AND product_id = it.product_id AND code = v_code FOR UPDATE;
      IF FOUND THEN
        IF v_lot.expires_on IS DISTINCT FROM v_exp THEN RAISE EXCEPTION 'lot_expiry_mismatch'; END IF;
        v_lot_id := v_lot.id;
      ELSE
        INSERT INTO inv_lots(salon_id, product_id, code, expires_on) VALUES (p_salon, it.product_id, v_code, v_exp) RETURNING id INTO v_lot_id;
      END IF;
    ELSIF v_exp IS NOT NULL THEN RAISE EXCEPTION 'lot_required';
    END IF;
    PERFORM public.inv_move(p_salon, it.product_id, 'receipt', v_qty, v_lot_id, 'purchase_order', po.id, 'Pedido nº ' || po.number, it.unit_cost_cents);
    UPDATE inv_po_items SET received = received + v_qty WHERE id = it.id;
    UPDATE products SET cost_cents = it.unit_cost_cents WHERE id = it.product_id;
  END LOOP;
  v_status := CASE WHEN NOT EXISTS (SELECT 1 FROM inv_po_items WHERE po_id = po.id AND received < quantity) THEN 'received' ELSE 'partial' END;
  UPDATE inv_purchase_orders SET status = v_status WHERE id = po.id;
  RETURN public.inv_request_put(p_salon, p_request_key, 'receive', p_po, jsonb_build_object('status', v_status,
    'remaining', (SELECT coalesce(sum(quantity - received), 0) FROM inv_po_items WHERE po_id = po.id)));
END $$;

-- Encerra o pedido: sem nada recebido vira cancelado; com recebimento parcial vira encerrado (o restante não vem mais).
CREATE OR REPLACE FUNCTION public.inv_close_po(p_salon uuid, p_po uuid, p_reason text)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE po inv_purchase_orders; v_status text;
BEGIN
  PERFORM public.inv_require(p_salon);
  IF p_reason IS NULL OR length(btrim(p_reason)) < 3 THEN RAISE EXCEPTION 'reason_required'; END IF;
  SELECT * INTO po FROM inv_purchase_orders WHERE id = p_po AND salon_id = p_salon FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'po_not_found'; END IF;
  IF po.status NOT IN ('ordered','partial') THEN RAISE EXCEPTION 'po_locked'; END IF;
  v_status := CASE WHEN po.status = 'ordered' THEN 'cancelled' ELSE 'closed' END;
  UPDATE inv_purchase_orders SET status = v_status, closed_reason = left(btrim(p_reason), 500) WHERE id = po.id;
  RETURN v_status;
END $$;

-- Ajustes, devoluções e inventário -----------------------------------------------------------------------------------
-- Ajuste com motivo: positivo entra (no lote, se informado); negativo sai do lote informado ou por FEFO.
CREATE OR REPLACE FUNCTION public.inv_adjust(p_salon uuid, p_product uuid, p_delta int, p_reason text, p_lot uuid, p_request_key text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_prev jsonb; v_stock int;
BEGIN
  PERFORM public.inv_require(p_salon);
  IF p_reason IS NULL OR length(btrim(p_reason)) < 3 THEN RAISE EXCEPTION 'reason_required'; END IF;
  IF p_delta IS NULL OR p_delta = 0 THEN RAISE EXCEPTION 'invalid_quantity'; END IF;
  v_prev := public.inv_request_get(p_salon, p_request_key, 'adjust', p_product);
  IF v_prev IS NOT NULL THEN RETURN v_prev; END IF;
  IF p_delta > 0 OR p_lot IS NOT NULL THEN
    v_stock := public.inv_move(p_salon, p_product, 'adjustment', p_delta, p_lot, 'manual', NULL, p_reason, NULL);
  ELSE
    v_stock := public.inv_take(p_salon, p_product, -p_delta, 'adjustment', 'manual', NULL, p_reason);
  END IF;
  RETURN public.inv_request_put(p_salon, p_request_key, 'adjust', p_product, jsonb_build_object('stock', v_stock));
END $$;

-- Devolução ao fornecedor (sai) ou do cliente (entra), sempre com motivo e rastreável.
CREATE OR REPLACE FUNCTION public.inv_return(p_salon uuid, p_product uuid, p_direction text, p_qty int, p_reason text, p_lot uuid, p_request_key text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_prev jsonb; v_stock int;
BEGIN
  PERFORM public.inv_require(p_salon);
  IF p_direction NOT IN ('to_supplier','from_customer') OR p_qty IS NULL OR p_qty <= 0 THEN RAISE EXCEPTION 'invalid_quantity'; END IF;
  IF p_reason IS NULL OR length(btrim(p_reason)) < 3 THEN RAISE EXCEPTION 'reason_required'; END IF;
  v_prev := public.inv_request_get(p_salon, p_request_key, 'return', p_product);
  IF v_prev IS NOT NULL THEN RETURN v_prev; END IF;
  IF p_direction = 'from_customer' THEN
    v_stock := public.inv_move(p_salon, p_product, 'return_customer', p_qty, p_lot, 'manual', NULL, p_reason, NULL);
  ELSIF p_lot IS NOT NULL THEN
    v_stock := public.inv_move(p_salon, p_product, 'return_supplier', -p_qty, p_lot, 'manual', NULL, p_reason, NULL);
  ELSE
    v_stock := public.inv_take(p_salon, p_product, p_qty, 'return_supplier', 'manual', NULL, p_reason);
  END IF;
  RETURN public.inv_request_put(p_salon, p_request_key, 'return', p_product, jsonb_build_object('stock', v_stock));
END $$;

-- Inventário: p_counts = [{product_id, counted}]. A diferença vira movimentação 'count' com o motivo.
CREATE OR REPLACE FUNCTION public.inv_count(p_salon uuid, p_counts jsonb, p_reason text, p_request_key text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_prev jsonb; c jsonb; v_stock int; v_counted int; v_changed int := 0;
BEGIN
  PERFORM public.inv_require(p_salon);
  IF p_reason IS NULL OR length(btrim(p_reason)) < 3 THEN RAISE EXCEPTION 'reason_required'; END IF;
  IF p_counts IS NULL OR jsonb_typeof(p_counts) <> 'array' OR jsonb_array_length(p_counts) = 0 THEN RAISE EXCEPTION 'invalid_items'; END IF;
  v_prev := public.inv_request_get(p_salon, p_request_key, 'count', NULL);
  IF v_prev IS NOT NULL THEN RETURN v_prev; END IF;
  FOR c IN SELECT * FROM jsonb_array_elements(p_counts) LOOP
    v_counted := (c->>'counted')::int;
    IF v_counted IS NULL OR v_counted < 0 THEN RAISE EXCEPTION 'invalid_quantity'; END IF;
    SELECT coalesce(stock, 0) INTO v_stock FROM products WHERE id = (c->>'product_id')::uuid AND salon_id = p_salon FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'product_not_found'; END IF;
    IF v_counted > v_stock THEN
      PERFORM public.inv_move(p_salon, (c->>'product_id')::uuid, 'count', v_counted - v_stock, NULL, 'manual', NULL, p_reason, NULL);
      v_changed := v_changed + 1;
    ELSIF v_counted < v_stock THEN
      PERFORM public.inv_take(p_salon, (c->>'product_id')::uuid, v_stock - v_counted, 'count', 'manual', NULL, p_reason);
      v_changed := v_changed + 1;
    END IF;
  END LOOP;
  RETURN public.inv_request_put(p_salon, p_request_key, 'count', NULL, jsonb_build_object('changed', v_changed));
END $$;

-- Permissões ----------------------------------------------------------------------------------------------------------
DO $g$ DECLARE t text; BEGIN
  FOREACH t IN ARRAY ARRAY['inv_suppliers','inv_purchase_orders','inv_po_items','inv_lots','inv_movements','inv_requests'] LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('REVOKE ALL ON public.%I FROM PUBLIC, anon, authenticated', t);
    EXECUTE format('GRANT ALL ON public.%I TO service_role', t);
    EXECUTE format('GRANT SELECT ON public.%I TO authenticated', t);
    EXECUTE format('DROP POLICY IF EXISTS %1$s_read ON public.%1$I', t);
    EXECUTE format('CREATE POLICY %1$s_read ON public.%1$I FOR SELECT TO authenticated USING (public.tenant_can_manage(salon_id))', t);
  END LOOP;
END $g$;

REVOKE ALL ON FUNCTION public.inv_immutable(), public.inv_require(uuid), public.inv_require_staff(uuid), public.inv_request_get(uuid, text, text, uuid),
  public.inv_request_put(uuid, text, text, uuid, jsonb), public.inv_move(uuid, uuid, text, int, uuid, text, uuid, text, bigint),
  public.inv_take(uuid, uuid, int, text, text, uuid, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.inv_upsert_item(uuid, uuid, text, text, text, int, bigint, numeric), public.inv_add_supplier(uuid, text, text, text),
  public.inv_create_po(uuid, uuid, jsonb, text), public.inv_receive(uuid, uuid, jsonb, text), public.inv_close_po(uuid, uuid, text),
  public.inv_adjust(uuid, uuid, int, text, uuid, text), public.inv_return(uuid, uuid, text, int, text, uuid, text),
  public.inv_count(uuid, jsonb, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.inv_upsert_item(uuid, uuid, text, text, text, int, bigint, numeric), public.inv_add_supplier(uuid, text, text, text),
  public.inv_create_po(uuid, uuid, jsonb, text), public.inv_receive(uuid, uuid, jsonb, text), public.inv_close_po(uuid, uuid, text),
  public.inv_adjust(uuid, uuid, int, text, uuid, text), public.inv_return(uuid, uuid, text, int, text, uuid, text),
  public.inv_count(uuid, jsonb, text, text) TO authenticated;

COMMIT;

-- Rollback (manual; exportar movimentações antes e conciliar products.stock — não subtrair entradas automaticamente):
--  UPDATE public.business_modules SET status='planned', paths='{}' WHERE key='estoque';
--  recriar tenant_active_modules como em 20261202002500 (sem opt_in); ALTER TABLE public.business_modules DROP COLUMN opt_in;
--  DROP FUNCTION das RPCs inv_* acima; DROP TABLE public.inv_requests, public.inv_movements, public.inv_lots, public.inv_po_items,
--    public.inv_purchase_orders, public.inv_suppliers;
--  ALTER TABLE public.products DROP CONSTRAINT products_inv_check, DROP COLUMN item_kind, DROP COLUMN unit, DROP COLUMN min_stock, DROP COLUMN cost_cents;
