-- Financeiro 2.0: contas a receber e a pagar, parcelas, baixas parciais, estornos, caixa e comissões.
--  * fin_entries: título (a receber ou a pagar), dividido em parcelas (fin_installments). Valores em centavos (bigint).
--    Origem: manual, ordem de serviço (uma vez por OS) ou fechamento de comissões.
--  * fin_payments: baixas. Imutáveis. Estorno = nova linha negativa ligada à original (uma vez só), com motivo.
--    Pagamento em dinheiro exige caixa aberto e entra nele.
--  * fin_cash_sessions / fin_cash_moves: caixa com abertura, sangria, suprimento e fechamento com valor contado e diferença.
--    Caixa fechado não muda.
--  * fin_commissions: na baixa de um título a receber com profissional, gera comissão pela taxa gravada no título
--    (padrão: professionals.commission_rate). Estorno gera comissão negativa. Fechamento vira conta a pagar.
--  * Somente dono e administrador (tenant_can_manage) com o módulo 'financeiro_completo'. Profissional não vê.
--  * O Financeiro atual (/admin/financial, receita calculada dos agendamentos) não muda. Nada é lançado automaticamente.
-- Aditiva e idempotente.
BEGIN;

CREATE TABLE IF NOT EXISTS public.fin_entries (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  salon_id uuid NOT NULL,
  kind text NOT NULL CHECK (kind IN ('receivable','payable')),
  client_id uuid,
  counterparty text CHECK (counterparty IS NULL OR length(counterparty) <= 160),
  professional_id uuid,
  commission_rate numeric(5,2) CHECK (commission_rate IS NULL OR commission_rate BETWEEN 0 AND 100),
  description text NOT NULL CHECK (length(btrim(description)) BETWEEN 2 AND 200),
  category text CHECK (category IS NULL OR length(category) <= 60),
  source text NOT NULL DEFAULT 'manual' CHECK (source IN ('manual','work_order','commission')),
  source_id uuid,
  total_cents bigint NOT NULL CHECK (total_cents > 0 AND total_cents <= 100000000000),
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open','partial','paid','cancelled')),
  cancelled_reason text CHECK (cancelled_reason IS NULL OR length(cancelled_reason) <= 500),
  created_by uuid DEFAULT auth.uid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (kind = 'receivable' OR professional_id IS NULL),
  FOREIGN KEY (salon_id, client_id) REFERENCES public.clients(salon_id, id) ON DELETE SET NULL (client_id)
);
CREATE INDEX IF NOT EXISTS fin_entries_salon ON public.fin_entries(salon_id, kind, status);
CREATE UNIQUE INDEX IF NOT EXISTS fin_entries_source ON public.fin_entries(source, source_id) WHERE source_id IS NOT NULL AND status <> 'cancelled';

CREATE TABLE IF NOT EXISTS public.fin_installments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  entry_id uuid NOT NULL REFERENCES public.fin_entries(id),
  salon_id uuid NOT NULL,
  number int NOT NULL CHECK (number BETWEEN 1 AND 60),
  due_date date NOT NULL,
  amount_cents bigint NOT NULL CHECK (amount_cents > 0),
  paid_cents bigint NOT NULL DEFAULT 0 CHECK (paid_cents >= 0),
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open','partial','paid','cancelled')),
  UNIQUE (entry_id, number),
  CHECK (paid_cents <= amount_cents)
);
CREATE INDEX IF NOT EXISTS fin_installments_due ON public.fin_installments(salon_id, status, due_date);

CREATE TABLE IF NOT EXISTS public.fin_cash_sessions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  salon_id uuid NOT NULL,
  opened_at timestamptz NOT NULL DEFAULT now(),
  opened_by uuid DEFAULT auth.uid(),
  opening_cents bigint NOT NULL CHECK (opening_cents >= 0),
  closed_at timestamptz,
  closed_by uuid,
  expected_cents bigint,
  counted_cents bigint CHECK (counted_cents IS NULL OR counted_cents >= 0),
  note text CHECK (note IS NULL OR length(note) <= 500)
);
CREATE UNIQUE INDEX IF NOT EXISTS fin_cash_one_open ON public.fin_cash_sessions(salon_id) WHERE closed_at IS NULL;

CREATE TABLE IF NOT EXISTS public.fin_payments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  salon_id uuid NOT NULL,
  entry_id uuid NOT NULL REFERENCES public.fin_entries(id),
  installment_id uuid NOT NULL REFERENCES public.fin_installments(id),
  amount_cents bigint NOT NULL CHECK (amount_cents <> 0),
  method text NOT NULL CHECK (method IN ('cash','pix','card','transfer','other')),
  paid_on date NOT NULL,
  cash_session_id uuid REFERENCES public.fin_cash_sessions(id),
  reversal_of uuid UNIQUE REFERENCES public.fin_payments(id),
  note text CHECK (note IS NULL OR length(note) <= 500),
  actor uuid DEFAULT auth.uid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK ((reversal_of IS NULL) = (amount_cents > 0))
);
CREATE INDEX IF NOT EXISTS fin_payments_entry ON public.fin_payments(entry_id, created_at);
CREATE INDEX IF NOT EXISTS fin_payments_session ON public.fin_payments(cash_session_id) WHERE cash_session_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS public.fin_cash_moves (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  salon_id uuid NOT NULL,
  session_id uuid NOT NULL REFERENCES public.fin_cash_sessions(id),
  kind text NOT NULL CHECK (kind IN ('withdrawal','deposit')),
  amount_cents bigint NOT NULL CHECK (amount_cents > 0),
  reason text NOT NULL CHECK (length(btrim(reason)) BETWEEN 3 AND 300),
  actor uuid DEFAULT auth.uid(),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.fin_commissions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  salon_id uuid NOT NULL,
  professional_id uuid NOT NULL,
  entry_id uuid NOT NULL REFERENCES public.fin_entries(id),
  payment_id uuid NOT NULL UNIQUE REFERENCES public.fin_payments(id),
  base_cents bigint NOT NULL,
  rate numeric(5,2) NOT NULL,
  amount_cents bigint NOT NULL,
  settlement_entry_id uuid REFERENCES public.fin_entries(id),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS fin_commissions_pro ON public.fin_commissions(salon_id, professional_id) WHERE settlement_entry_id IS NULL;

CREATE TABLE IF NOT EXISTS public.fin_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  salon_id uuid NOT NULL,
  entry_id uuid,
  action text NOT NULL,
  amount_cents bigint,
  actor uuid DEFAULT auth.uid(),
  detail text CHECK (detail IS NULL OR length(detail) <= 500),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS fin_events_entry ON public.fin_events(entry_id, created_at);

-- Imutabilidade --------------------------------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.fin_immutable() RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
BEGIN RAISE EXCEPTION 'history_immutable'; END $$;
DO $t$ DECLARE t text; BEGIN
  FOREACH t IN ARRAY ARRAY['fin_payments','fin_cash_moves','fin_events'] LOOP
    EXECUTE format('DROP TRIGGER IF EXISTS %1$s_immutable ON public.%1$I', t);
    EXECUTE format('CREATE TRIGGER %1$s_immutable BEFORE UPDATE OR DELETE ON public.%1$I FOR EACH ROW EXECUTE FUNCTION public.fin_immutable()', t);
  END LOOP;
END $t$;

-- Caixa fechado não muda.
CREATE OR REPLACE FUNCTION public.fin_cash_guard() RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  IF TG_OP = 'DELETE' OR OLD.closed_at IS NOT NULL OR NEW.salon_id IS DISTINCT FROM OLD.salon_id OR NEW.opening_cents IS DISTINCT FROM OLD.opening_cents
  THEN RAISE EXCEPTION 'history_immutable'; END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS fin_cash_guard ON public.fin_cash_sessions;
CREATE TRIGGER fin_cash_guard BEFORE UPDATE OR DELETE ON public.fin_cash_sessions FOR EACH ROW EXECUTE FUNCTION public.fin_cash_guard();

-- Comissão: só recebe o vínculo do fechamento (e o perde se o fechamento for cancelado).
CREATE OR REPLACE FUNCTION public.fin_commission_guard() RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  IF TG_OP = 'DELETE' OR (to_jsonb(NEW) - 'settlement_entry_id') <> (to_jsonb(OLD) - 'settlement_entry_id') THEN RAISE EXCEPTION 'history_immutable'; END IF;
  IF OLD.settlement_entry_id IS NOT NULL AND NEW.settlement_entry_id IS DISTINCT FROM OLD.settlement_entry_id
     AND coalesce(current_setting('fin.releasing', true), 'off') <> 'on' THEN RAISE EXCEPTION 'history_immutable'; END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS fin_commission_guard ON public.fin_commissions;
CREATE TRIGGER fin_commission_guard BEFORE UPDATE OR DELETE ON public.fin_commissions FOR EACH ROW EXECUTE FUNCTION public.fin_commission_guard();

-- Título: não troca de salão, de tipo nem de valor; cliente só pela fusão de cadastros (ou some se o cliente for apagado).
CREATE OR REPLACE FUNCTION public.fin_entries_guard() RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN RAISE EXCEPTION 'history_immutable'; END IF;
  IF NEW.salon_id IS DISTINCT FROM OLD.salon_id OR NEW.kind IS DISTINCT FROM OLD.kind OR NEW.total_cents IS DISTINCT FROM OLD.total_cents
     OR NEW.professional_id IS DISTINCT FROM OLD.professional_id OR NEW.commission_rate IS DISTINCT FROM OLD.commission_rate THEN RAISE EXCEPTION 'history_immutable'; END IF;
  IF NEW.client_id IS DISTINCT FROM OLD.client_id AND NEW.client_id IS NOT NULL AND coalesce(current_setting('crm.merging', true), 'off') <> 'on' THEN RAISE EXCEPTION 'client_locked'; END IF;
  IF OLD.status = 'cancelled' AND NEW.status <> 'cancelled' THEN RAISE EXCEPTION 'history_immutable'; END IF;
  NEW.updated_at := now();
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS fin_entries_guard ON public.fin_entries;
CREATE TRIGGER fin_entries_guard BEFORE UPDATE OR DELETE ON public.fin_entries FOR EACH ROW EXECUTE FUNCTION public.fin_entries_guard();

-- Auxiliares -----------------------------------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.fin_require(p_salon uuid) RETURNS void
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT public.tenant_can_manage(p_salon) THEN RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501'; END IF;
  IF NOT public.tenant_has_module(p_salon, 'financeiro_completo') THEN RAISE EXCEPTION 'module_disabled' USING ERRCODE = '42501'; END IF;
END $$;

-- Divide o total em n parcelas; os centavos que sobram vão para as primeiras.
CREATE OR REPLACE FUNCTION public.fin_split(p_total bigint, p_n int) RETURNS bigint[] LANGUAGE sql IMMUTABLE AS $$
  SELECT array_agg(p_total / p_n + CASE WHEN i <= p_total % p_n THEN 1 ELSE 0 END ORDER BY i) FROM generate_series(1, p_n) i;
$$;

CREATE OR REPLACE FUNCTION public.fin_log(p_salon uuid, p_entry uuid, p_action text, p_amount bigint DEFAULT NULL, p_detail text DEFAULT NULL) RETURNS void
LANGUAGE sql SECURITY DEFINER SET search_path = public AS $$
  INSERT INTO fin_events(salon_id, entry_id, action, amount_cents, detail) VALUES (p_salon, p_entry, p_action, p_amount, left(p_detail, 500));
$$;

-- Recalcula a situação das parcelas e do título a partir do que foi pago.
CREATE OR REPLACE FUNCTION public.fin_refresh(p_entry uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_cancelled boolean;
BEGIN
  SELECT status = 'cancelled' INTO v_cancelled FROM fin_entries WHERE id = p_entry;
  UPDATE fin_installments SET status = CASE WHEN v_cancelled THEN 'cancelled' WHEN paid_cents >= amount_cents THEN 'paid'
    WHEN paid_cents > 0 THEN 'partial' ELSE 'open' END WHERE entry_id = p_entry;
  IF NOT v_cancelled THEN
    UPDATE fin_entries e SET status = CASE
        WHEN NOT EXISTS (SELECT 1 FROM fin_installments i WHERE i.entry_id = e.id AND i.status <> 'paid') THEN 'paid'
        WHEN EXISTS (SELECT 1 FROM fin_installments i WHERE i.entry_id = e.id AND i.paid_cents > 0) THEN 'partial' ELSE 'open' END
     WHERE e.id = p_entry;
  END IF;
END $$;

CREATE OR REPLACE FUNCTION public.fin_cash_expected(p_session uuid) RETURNS bigint
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT s.opening_cents
    + coalesce((SELECT sum(CASE WHEN e.kind = 'receivable' THEN p.amount_cents ELSE -p.amount_cents END)
                  FROM fin_payments p JOIN fin_entries e ON e.id = p.entry_id WHERE p.cash_session_id = s.id), 0)
    + coalesce((SELECT sum(CASE WHEN m.kind = 'deposit' THEN m.amount_cents ELSE -m.amount_cents END) FROM fin_cash_moves m WHERE m.session_id = s.id), 0)
  FROM fin_cash_sessions s WHERE s.id = p_session;
$$;

-- Caixa aberto do salão (trava a linha). Sem caixa aberto: erro cash_closed.
CREATE OR REPLACE FUNCTION public.fin_open_session(p_salon uuid) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v uuid;
BEGIN
  SELECT id INTO v FROM fin_cash_sessions WHERE salon_id = p_salon AND closed_at IS NULL FOR UPDATE;
  IF v IS NULL THEN RAISE EXCEPTION 'cash_closed'; END IF;
  RETURN v;
END $$;

-- Cria título e parcelas. Toda validação fica aqui (criação manual, OS e comissões passam por ela).
CREATE OR REPLACE FUNCTION public.fin_insert_entry(p_salon uuid, p_kind text, p_description text, p_total bigint, p_n int, p_first_due date,
  p_client uuid, p_counterparty text, p_category text, p_professional uuid, p_rate numeric, p_source text, p_source_id uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_id uuid; v_parts bigint[]; v_rate numeric; v_pro_rate numeric;
BEGIN
  IF p_kind NOT IN ('receivable','payable') OR p_description IS NULL OR length(btrim(p_description)) NOT BETWEEN 2 AND 200
     OR p_total IS NULL OR p_total <= 0 OR p_total > 100000000000 OR p_n IS NULL OR p_n NOT BETWEEN 1 AND 60 OR p_first_due IS NULL
     OR length(coalesce(p_counterparty, '')) > 160 OR length(coalesce(p_category, '')) > 60 OR p_total < p_n THEN RAISE EXCEPTION 'invalid_entry'; END IF;
  IF p_first_due < current_date - 3650 OR p_first_due > current_date + 3650 THEN RAISE EXCEPTION 'invalid_entry'; END IF;
  IF p_client IS NOT NULL AND NOT EXISTS (SELECT 1 FROM clients WHERE id = p_client AND salon_id = p_salon) THEN RAISE EXCEPTION 'client_not_found'; END IF;
  IF p_professional IS NOT NULL THEN
    IF p_kind <> 'receivable' THEN RAISE EXCEPTION 'invalid_entry'; END IF;
    EXECUTE 'SELECT commission_rate FROM public.professionals WHERE id = $1 AND salon_id = $2' INTO v_pro_rate USING p_professional, p_salon;
    IF NOT EXISTS (SELECT 1 FROM professionals WHERE id = p_professional AND salon_id = p_salon) THEN RAISE EXCEPTION 'professional_not_found'; END IF;
    v_rate := coalesce(p_rate, v_pro_rate, 0);
    IF v_rate < 0 OR v_rate > 100 THEN RAISE EXCEPTION 'invalid_entry'; END IF;
  END IF;
  v_parts := public.fin_split(p_total, p_n);
  INSERT INTO fin_entries(salon_id, kind, client_id, counterparty, professional_id, commission_rate, description, category, source, source_id, total_cents)
  VALUES (p_salon, p_kind, p_client, nullif(btrim(coalesce(p_counterparty, '')), ''), p_professional, v_rate, btrim(p_description),
          nullif(btrim(coalesce(p_category, '')), ''), p_source, p_source_id, p_total)
  RETURNING id INTO v_id;
  INSERT INTO fin_installments(entry_id, salon_id, number, due_date, amount_cents)
  SELECT v_id, p_salon, i, (p_first_due + make_interval(months => i - 1))::date, v_parts[i] FROM generate_series(1, p_n) i;
  PERFORM public.fin_log(p_salon, v_id, 'created', p_total, CASE WHEN p_n > 1 THEN p_n || ' parcelas' END);
  RETURN v_id;
END $$;

-- RPCs: títulos ---------------------------------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.fin_create_entry(p_salon uuid, p_kind text, p_description text, p_total_cents bigint, p_installments int DEFAULT 1,
  p_first_due date DEFAULT NULL, p_client uuid DEFAULT NULL, p_counterparty text DEFAULT NULL, p_category text DEFAULT NULL,
  p_professional uuid DEFAULT NULL, p_commission_rate numeric DEFAULT NULL)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  PERFORM public.fin_require(p_salon);
  RETURN public.fin_insert_entry(p_salon, p_kind, p_description, p_total_cents, coalesce(p_installments, 1), coalesce(p_first_due, current_date),
    p_client, p_counterparty, p_category, p_professional, p_commission_rate, 'manual', NULL);
END $$;

-- A receber a partir de uma ordem de serviço (uma vez por OS; cancelar o título libera a OS).
CREATE OR REPLACE FUNCTION public.fin_from_work_order(p_salon uuid, p_wo uuid, p_installments int DEFAULT 1, p_first_due date DEFAULT NULL,
  p_professional uuid DEFAULT NULL)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE w record;
BEGIN
  PERFORM public.fin_require(p_salon);
  IF to_regclass('public.work_orders') IS NULL THEN RAISE EXCEPTION 'work_order_not_found'; END IF;
  EXECUTE 'SELECT id, number, title, client_id, status, total_cents FROM public.work_orders WHERE id = $1 AND salon_id = $2 FOR UPDATE' INTO w USING p_wo, p_salon;
  IF w.id IS NULL THEN RAISE EXCEPTION 'work_order_not_found'; END IF;
  IF w.status = 'cancelled' OR w.total_cents <= 0 THEN RAISE EXCEPTION 'work_order_not_billable'; END IF;
  IF EXISTS (SELECT 1 FROM fin_entries WHERE source = 'work_order' AND source_id = p_wo AND status <> 'cancelled') THEN RAISE EXCEPTION 'already_billed'; END IF;
  RETURN public.fin_insert_entry(p_salon, 'receivable', 'OS nº ' || w.number || ' — ' || w.title, w.total_cents, coalesce(p_installments, 1),
    coalesce(p_first_due, current_date), w.client_id, NULL, 'Ordens de serviço', p_professional, NULL, 'work_order', p_wo);
END $$;

CREATE OR REPLACE FUNCTION public.fin_billable_work_orders(p_salon uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE r jsonb;
BEGIN
  PERFORM public.fin_require(p_salon);
  IF to_regclass('public.work_orders') IS NULL OR NOT public.tenant_has_module(p_salon, 'ordens_servico') THEN RETURN '[]'::jsonb; END IF;
  EXECUTE $q$SELECT coalesce(jsonb_agg(jsonb_build_object('id', w.id, 'number', w.number, 'title', w.title, 'status', w.status,
      'total_cents', w.total_cents, 'client_name', c.name) ORDER BY w.number DESC), '[]'::jsonb)
    FROM public.work_orders w JOIN public.clients c ON c.id = w.client_id
   WHERE w.salon_id = $1 AND w.status <> 'cancelled' AND w.total_cents > 0
     AND NOT EXISTS (SELECT 1 FROM public.fin_entries e WHERE e.source = 'work_order' AND e.source_id = w.id AND e.status <> 'cancelled')$q$
  INTO r USING p_salon;
  RETURN r;
END $$;

-- Cancela título sem baixas líquidas. Fechamento de comissões cancelado devolve as comissões para "a pagar".
CREATE OR REPLACE FUNCTION public.fin_cancel_entry(p_salon uuid, p_entry uuid, p_reason text)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE e fin_entries;
BEGIN
  PERFORM public.fin_require(p_salon);
  IF p_reason IS NULL OR length(btrim(p_reason)) < 3 THEN RAISE EXCEPTION 'reason_required'; END IF;
  SELECT * INTO e FROM fin_entries WHERE id = p_entry AND salon_id = p_salon FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'entry_not_found'; END IF;
  IF e.status = 'cancelled' THEN RAISE EXCEPTION 'entry_cancelled'; END IF;
  IF coalesce((SELECT sum(amount_cents) FROM fin_payments WHERE entry_id = e.id), 0) <> 0 THEN RAISE EXCEPTION 'has_payments'; END IF;
  UPDATE fin_entries SET status = 'cancelled', cancelled_reason = left(btrim(p_reason), 500) WHERE id = e.id;
  PERFORM public.fin_refresh(e.id);
  IF e.source = 'commission' THEN
    PERFORM set_config('fin.releasing', 'on', true);
    UPDATE fin_commissions SET settlement_entry_id = NULL WHERE settlement_entry_id = e.id;
    PERFORM set_config('fin.releasing', 'off', true);
  END IF;
  PERFORM public.fin_log(p_salon, e.id, 'cancelled', NULL, p_reason);
  RETURN true;
END $$;

-- Baixa (total ou parcial) de uma parcela.
CREATE OR REPLACE FUNCTION public.fin_pay(p_salon uuid, p_installment uuid, p_amount_cents bigint, p_method text,
  p_paid_on date DEFAULT NULL, p_note text DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE i fin_installments; e fin_entries; v_session uuid; v_pay uuid; v_date date := coalesce(p_paid_on, current_date); v_comm bigint;
BEGIN
  PERFORM public.fin_require(p_salon);
  SELECT * INTO i FROM fin_installments WHERE id = p_installment AND salon_id = p_salon FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'installment_not_found'; END IF;
  SELECT * INTO e FROM fin_entries WHERE id = i.entry_id FOR UPDATE;
  IF e.status = 'cancelled' THEN RAISE EXCEPTION 'entry_cancelled'; END IF;
  IF p_amount_cents IS NULL OR p_amount_cents <= 0 THEN RAISE EXCEPTION 'invalid_amount'; END IF;
  IF p_amount_cents > i.amount_cents - i.paid_cents THEN RAISE EXCEPTION 'amount_exceeds_balance'; END IF;
  IF p_method IS NULL OR p_method NOT IN ('cash','pix','card','transfer','other') THEN RAISE EXCEPTION 'invalid_method'; END IF;
  IF v_date > current_date OR v_date < current_date - 3650 THEN RAISE EXCEPTION 'invalid_date'; END IF;
  IF p_method = 'cash' THEN
    v_session := public.fin_open_session(p_salon);
    IF e.kind = 'payable' AND public.fin_cash_expected(v_session) < p_amount_cents THEN RAISE EXCEPTION 'insufficient_cash'; END IF;
  END IF;
  INSERT INTO fin_payments(salon_id, entry_id, installment_id, amount_cents, method, paid_on, cash_session_id, note)
  VALUES (p_salon, e.id, i.id, p_amount_cents, p_method, v_date, v_session, left(nullif(btrim(coalesce(p_note, '')), ''), 500))
  RETURNING id INTO v_pay;
  UPDATE fin_installments SET paid_cents = paid_cents + p_amount_cents WHERE id = i.id;
  PERFORM public.fin_refresh(e.id);
  IF e.kind = 'receivable' AND e.professional_id IS NOT NULL AND coalesce(e.commission_rate, 0) > 0 THEN
    v_comm := round(p_amount_cents * e.commission_rate / 100);
    INSERT INTO fin_commissions(salon_id, professional_id, entry_id, payment_id, base_cents, rate, amount_cents)
    VALUES (p_salon, e.professional_id, e.id, v_pay, p_amount_cents, e.commission_rate, v_comm);
  END IF;
  PERFORM public.fin_log(p_salon, e.id, 'payment', p_amount_cents, 'Parcela ' || i.number || ' · ' || p_method);
  RETURN jsonb_build_object('payment_id', v_pay, 'installment_status', (SELECT status FROM fin_installments WHERE id = i.id),
    'entry_status', (SELECT status FROM fin_entries WHERE id = e.id));
END $$;

-- Estorno: linha negativa ligada à baixa original, uma vez só, com motivo. Comissão gerada é estornada junto.
CREATE OR REPLACE FUNCTION public.fin_reverse_payment(p_salon uuid, p_payment uuid, p_reason text)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE p fin_payments; e fin_entries; c fin_commissions; v_session uuid; v_id uuid;
BEGIN
  PERFORM public.fin_require(p_salon);
  IF p_reason IS NULL OR length(btrim(p_reason)) < 3 THEN RAISE EXCEPTION 'reason_required'; END IF;
  SELECT * INTO p FROM fin_payments WHERE id = p_payment AND salon_id = p_salon;
  IF NOT FOUND OR p.reversal_of IS NOT NULL THEN RAISE EXCEPTION 'payment_not_found'; END IF;
  SELECT * INTO e FROM fin_entries WHERE id = p.entry_id FOR UPDATE;
  PERFORM 1 FROM fin_installments WHERE id = p.installment_id FOR UPDATE;
  IF EXISTS (SELECT 1 FROM fin_payments WHERE reversal_of = p.id) THEN RAISE EXCEPTION 'already_reversed'; END IF;
  IF p.method = 'cash' THEN
    v_session := public.fin_open_session(p_salon);
    IF e.kind = 'receivable' AND public.fin_cash_expected(v_session) < p.amount_cents THEN RAISE EXCEPTION 'insufficient_cash'; END IF;
  END IF;
  INSERT INTO fin_payments(salon_id, entry_id, installment_id, amount_cents, method, paid_on, cash_session_id, reversal_of, note)
  VALUES (p_salon, p.entry_id, p.installment_id, -p.amount_cents, p.method, current_date, v_session, p.id, left(btrim(p_reason), 500))
  RETURNING id INTO v_id;
  UPDATE fin_installments SET paid_cents = paid_cents - p.amount_cents WHERE id = p.installment_id;
  PERFORM public.fin_refresh(e.id);
  SELECT * INTO c FROM fin_commissions WHERE payment_id = p.id;
  IF FOUND THEN
    INSERT INTO fin_commissions(salon_id, professional_id, entry_id, payment_id, base_cents, rate, amount_cents)
    VALUES (p_salon, c.professional_id, c.entry_id, v_id, -c.base_cents, c.rate, -c.amount_cents);
  END IF;
  PERFORM public.fin_log(p_salon, e.id, 'reversal', -p.amount_cents, p_reason);
  RETURN v_id;
END $$;

CREATE OR REPLACE FUNCTION public.fin_list(p_salon uuid, p_kind text DEFAULT NULL, p_status text DEFAULT NULL, p_from date DEFAULT NULL, p_to date DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  PERFORM public.fin_require(p_salon);
  RETURN coalesce((SELECT jsonb_agg(x.j ORDER BY x.due_date, x.created_at, x.number) FROM (
    SELECT i.due_date, e.created_at, i.number, jsonb_build_object('id', i.id, 'entry_id', e.id, 'kind', e.kind, 'description', e.description,
      'category', e.category, 'counterparty', coalesce(c.name, e.counterparty), 'client_id', e.client_id, 'number', i.number,
      'installments', (SELECT count(*) FROM fin_installments x WHERE x.entry_id = e.id), 'due_date', i.due_date, 'amount_cents', i.amount_cents,
      'paid_cents', i.paid_cents, 'status', i.status, 'overdue', i.status IN ('open','partial') AND i.due_date < current_date,
      'source', e.source, 'professional_id', e.professional_id) j
    FROM fin_installments i JOIN fin_entries e ON e.id = i.entry_id LEFT JOIN clients c ON c.id = e.client_id
   WHERE i.salon_id = p_salon AND (p_kind IS NULL OR e.kind = p_kind)
     AND (p_status IS NULL OR (p_status = 'pending' AND i.status IN ('open','partial'))
          OR (p_status = 'overdue' AND i.status IN ('open','partial') AND i.due_date < current_date) OR i.status = p_status)
     AND (p_from IS NULL OR i.due_date >= p_from) AND (p_to IS NULL OR i.due_date <= p_to)
   ORDER BY i.due_date, e.created_at, i.number LIMIT 2000) x), '[]'::jsonb);
END $$;

CREATE OR REPLACE FUNCTION public.fin_entry_get(p_salon uuid, p_entry uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE r jsonb;
BEGIN
  PERFORM public.fin_require(p_salon);
  SELECT to_jsonb(e) - 'salon_id' || jsonb_build_object(
      'client_name', (SELECT name FROM clients WHERE id = e.client_id),
      'installments', coalesce((SELECT jsonb_agg(to_jsonb(i) - 'salon_id' ORDER BY i.number) FROM fin_installments i WHERE i.entry_id = e.id), '[]'::jsonb),
      'payments', coalesce((SELECT jsonb_agg(jsonb_build_object('id', p.id, 'installment_id', p.installment_id, 'amount_cents', p.amount_cents,
          'method', p.method, 'paid_on', p.paid_on, 'note', p.note, 'reversal_of', p.reversal_of, 'created_at', p.created_at,
          'reversed', EXISTS (SELECT 1 FROM fin_payments r WHERE r.reversal_of = p.id)) ORDER BY p.created_at) FROM fin_payments p WHERE p.entry_id = e.id), '[]'::jsonb),
      'events', coalesce((SELECT jsonb_agg(jsonb_build_object('action', v.action, 'at', v.created_at, 'amount_cents', v.amount_cents, 'detail', v.detail)
          ORDER BY v.created_at) FROM fin_events v WHERE v.entry_id = e.id), '[]'::jsonb))
    INTO r FROM fin_entries e WHERE e.id = p_entry AND e.salon_id = p_salon;
  IF r IS NULL THEN RAISE EXCEPTION 'entry_not_found'; END IF;
  RETURN r;
END $$;

-- RPCs: caixa ----------------------------------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.fin_cash_open(p_salon uuid, p_opening_cents bigint)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v uuid;
BEGIN
  PERFORM public.fin_require(p_salon);
  IF p_opening_cents IS NULL OR p_opening_cents < 0 OR p_opening_cents > 10000000000 THEN RAISE EXCEPTION 'invalid_amount'; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('fin_cash:' || p_salon::text, 0));
  IF EXISTS (SELECT 1 FROM fin_cash_sessions WHERE salon_id = p_salon AND closed_at IS NULL) THEN RAISE EXCEPTION 'cash_already_open'; END IF;
  INSERT INTO fin_cash_sessions(salon_id, opening_cents) VALUES (p_salon, p_opening_cents) RETURNING id INTO v;
  PERFORM public.fin_log(p_salon, NULL, 'cash_opened', p_opening_cents);
  RETURN v;
END $$;

CREATE OR REPLACE FUNCTION public.fin_cash_move(p_salon uuid, p_kind text, p_amount_cents bigint, p_reason text)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_session uuid; v uuid;
BEGIN
  PERFORM public.fin_require(p_salon);
  IF p_kind NOT IN ('withdrawal','deposit') OR p_amount_cents IS NULL OR p_amount_cents <= 0 THEN RAISE EXCEPTION 'invalid_amount'; END IF;
  IF p_reason IS NULL OR length(btrim(p_reason)) < 3 THEN RAISE EXCEPTION 'reason_required'; END IF;
  v_session := public.fin_open_session(p_salon);
  IF p_kind = 'withdrawal' AND public.fin_cash_expected(v_session) < p_amount_cents THEN RAISE EXCEPTION 'insufficient_cash'; END IF;
  INSERT INTO fin_cash_moves(salon_id, session_id, kind, amount_cents, reason) VALUES (p_salon, v_session, p_kind, p_amount_cents, left(btrim(p_reason), 300))
  RETURNING id INTO v;
  PERFORM public.fin_log(p_salon, NULL, p_kind, p_amount_cents, p_reason);
  RETURN v;
END $$;

CREATE OR REPLACE FUNCTION public.fin_cash_close(p_salon uuid, p_counted_cents bigint, p_note text DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_session uuid; v_expected bigint;
BEGIN
  PERFORM public.fin_require(p_salon);
  IF p_counted_cents IS NULL OR p_counted_cents < 0 THEN RAISE EXCEPTION 'invalid_amount'; END IF;
  v_session := public.fin_open_session(p_salon);
  v_expected := public.fin_cash_expected(v_session);
  IF p_counted_cents <> v_expected AND (p_note IS NULL OR length(btrim(p_note)) < 3) THEN RAISE EXCEPTION 'reason_required'; END IF;
  UPDATE fin_cash_sessions SET closed_at = now(), closed_by = auth.uid(), expected_cents = v_expected, counted_cents = p_counted_cents,
    note = left(nullif(btrim(coalesce(p_note, '')), ''), 500) WHERE id = v_session;
  PERFORM public.fin_log(p_salon, NULL, 'cash_closed', p_counted_cents, 'Esperado ' || v_expected || ' · diferença ' || (p_counted_cents - v_expected));
  RETURN jsonb_build_object('expected_cents', v_expected, 'counted_cents', p_counted_cents, 'difference_cents', p_counted_cents - v_expected);
END $$;

CREATE OR REPLACE FUNCTION public.fin_cash_status(p_salon uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE s fin_cash_sessions;
BEGIN
  PERFORM public.fin_require(p_salon);
  SELECT * INTO s FROM fin_cash_sessions WHERE salon_id = p_salon AND closed_at IS NULL;
  RETURN jsonb_build_object(
    'open', CASE WHEN s.id IS NULL THEN NULL ELSE jsonb_build_object('id', s.id, 'opened_at', s.opened_at, 'opening_cents', s.opening_cents,
      'expected_cents', public.fin_cash_expected(s.id),
      'cash_in_cents', coalesce((SELECT sum(p.amount_cents) FROM fin_payments p JOIN fin_entries e ON e.id = p.entry_id WHERE p.cash_session_id = s.id AND e.kind = 'receivable'), 0),
      'cash_out_cents', coalesce((SELECT sum(p.amount_cents) FROM fin_payments p JOIN fin_entries e ON e.id = p.entry_id WHERE p.cash_session_id = s.id AND e.kind = 'payable'), 0),
      'moves', coalesce((SELECT jsonb_agg(jsonb_build_object('kind', m.kind, 'amount_cents', m.amount_cents, 'reason', m.reason, 'at', m.created_at) ORDER BY m.created_at)
                 FROM fin_cash_moves m WHERE m.session_id = s.id), '[]'::jsonb)) END,
    'recent', coalesce((SELECT jsonb_agg(jsonb_build_object('id', x.id, 'opened_at', x.opened_at, 'closed_at', x.closed_at, 'opening_cents', x.opening_cents,
        'expected_cents', x.expected_cents, 'counted_cents', x.counted_cents, 'difference_cents', x.counted_cents - x.expected_cents, 'note', x.note) ORDER BY x.closed_at DESC)
      FROM (SELECT * FROM fin_cash_sessions WHERE salon_id = p_salon AND closed_at IS NOT NULL ORDER BY closed_at DESC LIMIT 10) x), '[]'::jsonb));
END $$;

-- RPCs: comissões e resumo ---------------------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.fin_commissions_summary(p_salon uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  PERFORM public.fin_require(p_salon);
  RETURN coalesce((SELECT jsonb_agg(jsonb_build_object('professional_id', x.professional_id, 'name', x.name, 'pending_cents', x.pending,
      'settled_cents', x.settled, 'base_pending_cents', x.base_pending, 'count', x.n) ORDER BY x.name)
    FROM (SELECT c.professional_id, coalesce(p.name, 'Profissional removido') AS name,
                 coalesce(sum(c.amount_cents) FILTER (WHERE c.settlement_entry_id IS NULL), 0) AS pending,
                 coalesce(sum(c.amount_cents) FILTER (WHERE c.settlement_entry_id IS NOT NULL), 0) AS settled,
                 coalesce(sum(c.base_cents) FILTER (WHERE c.settlement_entry_id IS NULL), 0) AS base_pending, count(*) AS n
            FROM fin_commissions c LEFT JOIN professionals p ON p.id = c.professional_id
           WHERE c.salon_id = p_salon GROUP BY c.professional_id, p.name) x), '[]'::jsonb);
END $$;

-- Fecha as comissões pendentes de um profissional e cria a conta a pagar correspondente.
CREATE OR REPLACE FUNCTION public.fin_commission_settle(p_salon uuid, p_professional uuid, p_due date DEFAULT NULL)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_total bigint; v_name text; v_entry uuid;
BEGIN
  PERFORM public.fin_require(p_salon);
  PERFORM pg_advisory_xact_lock(hashtextextended('fin_comm:' || p_salon::text || p_professional::text, 0));
  SELECT coalesce(sum(amount_cents), 0) INTO v_total FROM fin_commissions WHERE salon_id = p_salon AND professional_id = p_professional AND settlement_entry_id IS NULL;
  IF v_total <= 0 THEN RAISE EXCEPTION 'nothing_to_settle'; END IF;
  SELECT name INTO v_name FROM professionals WHERE id = p_professional AND salon_id = p_salon;
  v_entry := public.fin_insert_entry(p_salon, 'payable', 'Comissões — ' || coalesce(v_name, 'profissional'), v_total, 1, coalesce(p_due, current_date),
    NULL, v_name, 'Comissões', NULL, NULL, 'commission', NULL);
  UPDATE fin_commissions SET settlement_entry_id = v_entry WHERE salon_id = p_salon AND professional_id = p_professional AND settlement_entry_id IS NULL;
  RETURN v_entry;
END $$;

CREATE OR REPLACE FUNCTION public.fin_summary(p_salon uuid, p_from date DEFAULT NULL, p_to date DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE v_from date := coalesce(p_from, date_trunc('month', current_date)::date); v_to date := coalesce(p_to, current_date);
BEGIN
  PERFORM public.fin_require(p_salon);
  RETURN jsonb_build_object('from', v_from, 'to', v_to,
    'received_cents', coalesce((SELECT sum(p.amount_cents) FROM fin_payments p JOIN fin_entries e ON e.id = p.entry_id
       WHERE p.salon_id = p_salon AND e.kind = 'receivable' AND p.paid_on BETWEEN v_from AND v_to), 0),
    'paid_cents', coalesce((SELECT sum(p.amount_cents) FROM fin_payments p JOIN fin_entries e ON e.id = p.entry_id
       WHERE p.salon_id = p_salon AND e.kind = 'payable' AND p.paid_on BETWEEN v_from AND v_to), 0),
    'receivable_open_cents', coalesce((SELECT sum(i.amount_cents - i.paid_cents) FROM fin_installments i JOIN fin_entries e ON e.id = i.entry_id
       WHERE i.salon_id = p_salon AND e.kind = 'receivable' AND i.status IN ('open','partial')), 0),
    'receivable_overdue_cents', coalesce((SELECT sum(i.amount_cents - i.paid_cents) FROM fin_installments i JOIN fin_entries e ON e.id = i.entry_id
       WHERE i.salon_id = p_salon AND e.kind = 'receivable' AND i.status IN ('open','partial') AND i.due_date < current_date), 0),
    'payable_open_cents', coalesce((SELECT sum(i.amount_cents - i.paid_cents) FROM fin_installments i JOIN fin_entries e ON e.id = i.entry_id
       WHERE i.salon_id = p_salon AND e.kind = 'payable' AND i.status IN ('open','partial')), 0),
    'payable_overdue_cents', coalesce((SELECT sum(i.amount_cents - i.paid_cents) FROM fin_installments i JOIN fin_entries e ON e.id = i.entry_id
       WHERE i.salon_id = p_salon AND e.kind = 'payable' AND i.status IN ('open','partial') AND i.due_date < current_date), 0),
    'commissions_pending_cents', coalesce((SELECT sum(amount_cents) FROM fin_commissions WHERE salon_id = p_salon AND settlement_entry_id IS NULL), 0));
END $$;

-- Fusão de cadastros: títulos passam ao cliente principal.
DO $m$
DECLARE v_def text; v_new text;
BEGIN
  IF to_regprocedure('public.crm_merge_reference_map()') IS NOT NULL
     AND position('fin_entries' IN pg_get_functiondef('public.crm_merge_reference_map()'::regprocedure)) = 0 THEN
    v_def := pg_get_functiondef('public.crm_merge_reference_map()'::regprocedure);
    v_new := replace(v_def, $a$('clients','merged_into','self'),$a$, $b$('clients','merged_into','self'), ('fin_entries','client_id','move'),$b$);
    IF v_new = v_def THEN RAISE EXCEPTION 'fin_patch_failed: crm_merge_reference_map'; END IF;
    EXECUTE v_new;
  END IF;
END $m$;

-- Catálogo: módulo passa a disponível.
UPDATE public.business_modules SET status = 'available', paths = ARRAY['/admin/finance'],
  description = 'Contas a pagar e a receber, parcelas, caixa, estornos e comissões.', updated_at = now()
 WHERE key = 'financeiro_completo' AND status = 'planned';

-- Permissões: só dono e administrador leem; escrita só pelas RPCs.
DO $p$ DECLARE t text; BEGIN
  FOREACH t IN ARRAY ARRAY['fin_entries','fin_installments','fin_cash_sessions','fin_payments','fin_cash_moves','fin_commissions','fin_events'] LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('REVOKE ALL ON public.%I FROM PUBLIC, anon, authenticated', t);
    EXECUTE format('GRANT ALL ON public.%I TO service_role', t);
    EXECUTE format('GRANT SELECT ON public.%I TO authenticated', t);
    EXECUTE format('DROP POLICY IF EXISTS %1$s_read ON public.%1$I', t);
    EXECUTE format('CREATE POLICY %1$s_read ON public.%1$I FOR SELECT TO authenticated USING (public.tenant_can_manage(salon_id))', t);
  END LOOP;
END $p$;

REVOKE ALL ON FUNCTION public.fin_immutable(), public.fin_cash_guard(), public.fin_commission_guard(), public.fin_entries_guard(),
  public.fin_require(uuid), public.fin_split(bigint, int), public.fin_log(uuid, uuid, text, bigint, text), public.fin_refresh(uuid),
  public.fin_cash_expected(uuid), public.fin_open_session(uuid),
  public.fin_insert_entry(uuid, text, text, bigint, int, date, uuid, text, text, uuid, numeric, text, uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.fin_create_entry(uuid, text, text, bigint, int, date, uuid, text, text, uuid, numeric),
  public.fin_from_work_order(uuid, uuid, int, date, uuid), public.fin_billable_work_orders(uuid), public.fin_cancel_entry(uuid, uuid, text),
  public.fin_pay(uuid, uuid, bigint, text, date, text), public.fin_reverse_payment(uuid, uuid, text),
  public.fin_list(uuid, text, text, date, date), public.fin_entry_get(uuid, uuid), public.fin_cash_open(uuid, bigint),
  public.fin_cash_move(uuid, text, bigint, text), public.fin_cash_close(uuid, bigint, text), public.fin_cash_status(uuid),
  public.fin_commissions_summary(uuid), public.fin_commission_settle(uuid, uuid, date), public.fin_summary(uuid, date, date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.fin_create_entry(uuid, text, text, bigint, int, date, uuid, text, text, uuid, numeric),
  public.fin_from_work_order(uuid, uuid, int, date, uuid), public.fin_billable_work_orders(uuid), public.fin_cancel_entry(uuid, uuid, text),
  public.fin_pay(uuid, uuid, bigint, text, date, text), public.fin_reverse_payment(uuid, uuid, text),
  public.fin_list(uuid, text, text, date, date), public.fin_entry_get(uuid, uuid), public.fin_cash_open(uuid, bigint),
  public.fin_cash_move(uuid, text, bigint, text), public.fin_cash_close(uuid, bigint, text), public.fin_cash_status(uuid),
  public.fin_commissions_summary(uuid), public.fin_commission_settle(uuid, uuid, date), public.fin_summary(uuid, date, date) TO authenticated;

COMMIT;

-- Rollback (manual, exportar os dados financeiros antes):
--  UPDATE public.business_modules SET status='planned', paths='{}' WHERE key='financeiro_completo';
--  recriar crm_merge_reference_map sem fin_entries;
--  DROP FUNCTION das RPCs fin_* acima;
--  DROP TABLE public.fin_events, public.fin_commissions, public.fin_cash_moves, public.fin_payments, public.fin_cash_sessions,
--    public.fin_installments, public.fin_entries;
