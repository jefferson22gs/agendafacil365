-- Matrículas, planos, mensalidades e frequência (academia, pilates, personal, professores, barbearia por assinatura).
-- Reaproveita turmas (1000): presença em group_enrollments. Nada muda nas turmas de quem não usa matrículas.
--  * mb_plans: plano mensal (aulas por semana, ou ilimitado) ou pacote de créditos (N aulas com validade em dias).
--  * mb_memberships: matrícula do aluno num plano, com início/fim, status e saldo de créditos (pacote) e reposições.
--  * mb_attendance: presença registrada por aula; consome crédito do pacote UMA vez (único por inscrição na aula).
--    Falta com aviso gera direito a reposição (limite por plano); falta sem aviso não.
--  * mb_charges: mensalidade por competência (AAAA-MM), uma por matrícula e mês. Se o Financeiro completo estiver ativo,
--    vira conta a receber (fin_entries.source='membership'). Nada é cobrado automaticamente do aluno.
-- Aditiva e idempotente.
BEGIN;

CREATE TABLE IF NOT EXISTS public.mb_plans (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  salon_id uuid NOT NULL,
  name text NOT NULL CHECK (length(btrim(name)) BETWEEN 2 AND 80),
  kind text NOT NULL CHECK (kind IN ('monthly','credits')),
  price_cents bigint NOT NULL CHECK (price_cents >= 0 AND price_cents <= 100000000),
  classes_per_week int CHECK (classes_per_week IS NULL OR classes_per_week BETWEEN 1 AND 14),
  credits int CHECK (credits IS NULL OR credits BETWEEN 1 AND 500),
  validity_days int CHECK (validity_days IS NULL OR validity_days BETWEEN 1 AND 730),
  makeups_per_month int NOT NULL DEFAULT 0 CHECK (makeups_per_month BETWEEN 0 AND 20),
  archived boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK ((kind = 'credits') = (credits IS NOT NULL AND validity_days IS NOT NULL))
);

CREATE TABLE IF NOT EXISTS public.mb_memberships (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  salon_id uuid NOT NULL,
  client_id uuid NOT NULL,
  plan_id uuid NOT NULL REFERENCES public.mb_plans(id),
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active','paused','ended')),
  starts_on date NOT NULL,
  ends_on date,
  credits_left int CHECK (credits_left IS NULL OR credits_left >= 0),
  makeups_left int NOT NULL DEFAULT 0 CHECK (makeups_left >= 0),
  price_cents bigint NOT NULL,
  ended_reason text CHECK (ended_reason IS NULL OR length(ended_reason) <= 300),
  created_by uuid DEFAULT auth.uid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (salon_id, client_id) REFERENCES public.clients(salon_id, id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS mb_memberships_client ON public.mb_memberships(salon_id, client_id, status);
-- Uma matrícula ativa por aluno e plano.
CREATE UNIQUE INDEX IF NOT EXISTS mb_memberships_one_active ON public.mb_memberships(client_id, plan_id) WHERE status = 'active';

CREATE TABLE IF NOT EXISTS public.mb_attendance (
  enrollment_id uuid PRIMARY KEY REFERENCES public.group_enrollments(id) ON DELETE CASCADE,
  salon_id uuid NOT NULL,
  membership_id uuid REFERENCES public.mb_memberships(id),
  status text NOT NULL CHECK (status IN ('present','absent_notice','absent')),
  credit_used boolean NOT NULL DEFAULT false,
  makeup boolean NOT NULL DEFAULT false,
  actor uuid DEFAULT auth.uid(),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.mb_charges (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  salon_id uuid NOT NULL,
  membership_id uuid NOT NULL REFERENCES public.mb_memberships(id),
  period text NOT NULL CHECK (period ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'),
  amount_cents bigint NOT NULL CHECK (amount_cents >= 0),
  fin_entry_id uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (membership_id, period)
);

DROP TRIGGER IF EXISTS mb_attendance_immutable ON public.mb_attendance;
CREATE TRIGGER mb_attendance_immutable BEFORE UPDATE OR DELETE ON public.mb_attendance FOR EACH ROW EXECUTE FUNCTION public.qo_immutable();

-- Financeiro: nova origem 'membership'.
DO $s$
BEGIN
  IF to_regclass('public.fin_entries') IS NOT NULL THEN
    ALTER TABLE public.fin_entries DROP CONSTRAINT IF EXISTS fin_entries_source_check;
    ALTER TABLE public.fin_entries ADD CONSTRAINT fin_entries_source_check CHECK (source IN ('manual','work_order','commission','purchase','membership'));
  END IF;
END $s$;

-- Catálogo: módulo disponível (segue a sugestão dos segmentos; legado já tem todos os disponíveis, sem efeito sem cadastro).
UPDATE public.business_modules SET status = 'available', paths = ARRAY['/admin/memberships'],
  description = 'Planos, matrículas, créditos, presença, reposições e mensalidades.', updated_at = now()
 WHERE key = 'matriculas' AND status = 'planned';

-- Auxiliares ----------------------------------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.mb_require(p_salon uuid, p_manage boolean) RETURNS void LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF p_manage AND NOT public.tenant_can_manage(p_salon) THEN RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501'; END IF;
  IF NOT p_manage AND NOT public.salon_staff_can_read(p_salon) THEN RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501'; END IF;
  IF NOT public.tenant_has_module(p_salon, 'matriculas') THEN RAISE EXCEPTION 'module_disabled' USING ERRCODE = '42501'; END IF;
END $$;

-- Vencimento: pacote vencido ou matrícula encerrada pelo fim → 'ended'. Chamado antes de usar a matrícula.
CREATE OR REPLACE FUNCTION public.mb_refresh(p_membership uuid) RETURNS mb_memberships LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE m mb_memberships;
BEGIN
  SELECT * INTO m FROM mb_memberships WHERE id = p_membership FOR UPDATE;
  IF m.status = 'active' AND m.ends_on IS NOT NULL AND m.ends_on < current_date THEN
    UPDATE mb_memberships SET status = 'ended', ended_reason = 'Vencida' WHERE id = m.id RETURNING * INTO m;
  END IF;
  RETURN m;
END $$;

-- RPCs ----------------------------------------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.mb_save_plan(p_salon uuid, p_plan uuid, p_name text, p_kind text, p_price_cents bigint,
  p_classes_per_week int, p_credits int, p_validity_days int, p_makeups int)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_id uuid;
BEGIN
  PERFORM public.mb_require(p_salon, true);
  IF p_name IS NULL OR length(btrim(p_name)) NOT BETWEEN 2 AND 80 OR p_kind NOT IN ('monthly','credits') OR coalesce(p_price_cents, -1) < 0
     OR (p_kind = 'credits' AND (coalesce(p_credits, 0) < 1 OR coalesce(p_validity_days, 0) < 1))
     OR coalesce(p_makeups, 0) NOT BETWEEN 0 AND 20 THEN RAISE EXCEPTION 'invalid_plan'; END IF;
  IF p_plan IS NULL THEN
    INSERT INTO mb_plans(salon_id, name, kind, price_cents, classes_per_week, credits, validity_days, makeups_per_month)
    VALUES (p_salon, btrim(p_name), p_kind, p_price_cents, CASE WHEN p_kind = 'monthly' THEN p_classes_per_week END,
            CASE WHEN p_kind = 'credits' THEN p_credits END, CASE WHEN p_kind = 'credits' THEN p_validity_days END, coalesce(p_makeups, 0))
    RETURNING id INTO v_id;
  ELSE
    -- Plano existente: muda só para matrículas novas (cada matrícula guarda preço e créditos próprios).
    UPDATE mb_plans SET name = btrim(p_name), price_cents = p_price_cents, classes_per_week = CASE WHEN kind = 'monthly' THEN p_classes_per_week END,
      credits = CASE WHEN kind = 'credits' THEN p_credits END, validity_days = CASE WHEN kind = 'credits' THEN p_validity_days END, makeups_per_month = coalesce(p_makeups, 0)
     WHERE id = p_plan AND salon_id = p_salon AND kind = p_kind RETURNING id INTO v_id;
    IF v_id IS NULL THEN RAISE EXCEPTION 'plan_not_found'; END IF;
  END IF;
  RETURN v_id;
END $$;

CREATE OR REPLACE FUNCTION public.mb_enroll(p_salon uuid, p_client uuid, p_plan uuid, p_starts_on date DEFAULT NULL)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE p mb_plans; v_id uuid; v_start date := coalesce(p_starts_on, current_date);
BEGIN
  PERFORM public.mb_require(p_salon, true);
  IF NOT EXISTS (SELECT 1 FROM clients WHERE id = p_client AND salon_id = p_salon) THEN RAISE EXCEPTION 'client_not_found'; END IF;
  SELECT * INTO p FROM mb_plans WHERE id = p_plan AND salon_id = p_salon AND NOT archived;
  IF NOT FOUND THEN RAISE EXCEPTION 'plan_not_found'; END IF;
  IF v_start < current_date - 60 OR v_start > current_date + 365 THEN RAISE EXCEPTION 'invalid_date'; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('mb:' || p_client::text || p_plan::text, 0));
  IF EXISTS (SELECT 1 FROM mb_memberships WHERE client_id = p_client AND plan_id = p_plan AND status = 'active') THEN RAISE EXCEPTION 'already_enrolled'; END IF;
  INSERT INTO mb_memberships(salon_id, client_id, plan_id, starts_on, ends_on, credits_left, makeups_left, price_cents)
  VALUES (p_salon, p_client, p_plan, v_start, CASE WHEN p.kind = 'credits' THEN v_start + p.validity_days END,
          CASE WHEN p.kind = 'credits' THEN p.credits END, p.makeups_per_month, p.price_cents)
  RETURNING id INTO v_id;
  RETURN v_id;
END $$;

CREATE OR REPLACE FUNCTION public.mb_set_status(p_salon uuid, p_membership uuid, p_status text, p_reason text)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE m mb_memberships;
BEGIN
  PERFORM public.mb_require(p_salon, true);
  IF p_status NOT IN ('active','paused','ended') THEN RAISE EXCEPTION 'invalid_status'; END IF;
  IF p_status IN ('paused','ended') AND (p_reason IS NULL OR length(btrim(p_reason)) < 3) THEN RAISE EXCEPTION 'reason_required'; END IF;
  SELECT * INTO m FROM mb_memberships WHERE id = p_membership AND salon_id = p_salon FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'membership_not_found'; END IF;
  IF m.status = 'ended' THEN RAISE EXCEPTION 'membership_ended'; END IF;
  UPDATE mb_memberships SET status = p_status, ended_reason = CASE WHEN p_status <> 'active' THEN left(btrim(p_reason), 300) END,
    ends_on = CASE WHEN p_status = 'ended' THEN least(coalesce(ends_on, current_date), current_date) ELSE ends_on END WHERE id = m.id;
  RETURN p_status;
END $$;

-- Presença numa aula: present (consome crédito do pacote), absent_notice (gera reposição até o limite), absent.
-- Uma marcação por inscrição: repetir com o mesmo status devolve o mesmo resultado; outro status é recusado.
CREATE OR REPLACE FUNCTION public.mb_mark_attendance(p_salon uuid, p_enrollment uuid, p_status text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE e group_enrollments; g group_sessions; prev mb_attendance; m mb_memberships; v_credit boolean := false; v_mk boolean := false;
BEGIN
  PERFORM public.mb_require(p_salon, false);
  IF p_status NOT IN ('present','absent_notice','absent') THEN RAISE EXCEPTION 'invalid_status'; END IF;
  SELECT * INTO e FROM group_enrollments WHERE id = p_enrollment AND salon_id = p_salon FOR UPDATE;
  IF NOT FOUND OR e.status = 'cancelled' THEN RAISE EXCEPTION 'enrollment_not_found'; END IF;
  SELECT * INTO prev FROM mb_attendance WHERE enrollment_id = e.id;
  IF FOUND THEN
    IF prev.status <> p_status THEN RAISE EXCEPTION 'attendance_already_marked'; END IF;
    RETURN jsonb_build_object('status', prev.status, 'credit_used', prev.credit_used, 'makeup', prev.makeup, 'repeated', true);
  END IF;
  SELECT * INTO g FROM group_sessions WHERE id = e.session_id;
  IF g.session_date > current_date THEN RAISE EXCEPTION 'session_in_future'; END IF;
  -- Matrícula ativa do aluno que cobre a data (pacote com crédito tem prioridade sobre mensal).
  SELECT * INTO m FROM mb_memberships WHERE client_id = e.client_id AND salon_id = p_salon AND status = 'active'
     AND starts_on <= g.session_date AND (ends_on IS NULL OR ends_on >= g.session_date)
   ORDER BY (credits_left IS NOT NULL AND credits_left > 0) DESC, created_at LIMIT 1 FOR UPDATE;
  IF p_status = 'present' THEN
    IF m.id IS NOT NULL AND m.credits_left IS NOT NULL THEN
      IF m.credits_left < 1 THEN RAISE EXCEPTION 'no_credits'; END IF;
      UPDATE mb_memberships SET credits_left = credits_left - 1 WHERE id = m.id;
      v_credit := true;
    END IF;
  ELSIF p_status = 'absent_notice' AND m.id IS NOT NULL AND m.makeups_left > 0 THEN
    UPDATE mb_memberships SET makeups_left = makeups_left - 1 WHERE id = m.id;
    v_mk := true;
  END IF;
  INSERT INTO mb_attendance(enrollment_id, salon_id, membership_id, status, credit_used, makeup) VALUES (e.id, p_salon, m.id, p_status, v_credit, v_mk);
  UPDATE group_enrollments SET status = CASE WHEN p_status = 'present' THEN 'attended' ELSE 'no_show' END WHERE id = e.id;
  RETURN jsonb_build_object('status', p_status, 'credit_used', v_credit, 'makeup', v_mk, 'repeated', false);
END $$;

-- Mensalidades da competência: uma cobrança por matrícula mensal ativa no mês; com Financeiro completo vira conta a receber.
CREATE OR REPLACE FUNCTION public.mb_generate_charges(p_salon uuid, p_period text, p_due_day int DEFAULT 10)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE r record; v_first date; v_last date; v_due date; v_entry uuid; v_new int := 0; v_fin boolean;
BEGIN
  PERFORM public.mb_require(p_salon, true);
  IF p_period IS NULL OR p_period !~ '^[0-9]{4}-(0[1-9]|1[0-2])$' OR coalesce(p_due_day, 0) NOT BETWEEN 1 AND 28 THEN RAISE EXCEPTION 'invalid_period'; END IF;
  v_first := (p_period || '-01')::date; v_last := (v_first + interval '1 month - 1 day')::date;
  IF v_first > current_date + 62 THEN RAISE EXCEPTION 'invalid_period'; END IF;
  v_due := v_first + (p_due_day - 1);
  v_fin := to_regclass('public.fin_entries') IS NOT NULL AND public.tenant_has_module(p_salon, 'financeiro_completo');
  PERFORM pg_advisory_xact_lock(hashtextextended('mb_charges:' || p_salon::text || p_period, 0));
  FOR r IN SELECT m.id, m.client_id, m.price_cents, p.name FROM mb_memberships m JOIN mb_plans p ON p.id = m.plan_id
            WHERE m.salon_id = p_salon AND p.kind = 'monthly' AND m.status = 'active' AND m.starts_on <= v_last AND (m.ends_on IS NULL OR m.ends_on >= v_first)
              AND NOT EXISTS (SELECT 1 FROM mb_charges c WHERE c.membership_id = m.id AND c.period = p_period) LOOP
    v_entry := NULL;
    IF v_fin AND r.price_cents > 0 THEN
      v_entry := public.fin_insert_entry(p_salon, 'receivable', 'Mensalidade ' || p_period || ' — ' || r.name, r.price_cents, 1, v_due,
        r.client_id, NULL, 'Mensalidades', NULL, NULL, 'membership', gen_random_uuid());
    END IF;
    INSERT INTO mb_charges(salon_id, membership_id, period, amount_cents, fin_entry_id) VALUES (p_salon, r.id, p_period, r.price_cents, v_entry);
    v_new := v_new + 1;
  END LOOP;
  RETURN jsonb_build_object('period', p_period, 'created', v_new, 'finance', v_fin);
END $$;

CREATE OR REPLACE FUNCTION public.mb_overview(p_salon uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE r record;
BEGIN
  PERFORM public.mb_require(p_salon, false);
  FOR r IN SELECT id FROM mb_memberships WHERE salon_id = p_salon AND status = 'active' AND ends_on < current_date LOOP PERFORM public.mb_refresh(r.id); END LOOP;
  RETURN jsonb_build_object(
    'plans', coalesce((SELECT jsonb_agg(jsonb_build_object('id', id, 'name', name, 'kind', kind, 'price_cents', price_cents, 'classes_per_week', classes_per_week,
        'credits', credits, 'validity_days', validity_days, 'makeups_per_month', makeups_per_month) ORDER BY name) FROM mb_plans WHERE salon_id = p_salon AND NOT archived), '[]'::jsonb),
    'memberships', coalesce((SELECT jsonb_agg(jsonb_build_object('id', m.id, 'client_id', m.client_id, 'client_name', c.name, 'plan_name', p.name, 'kind', p.kind,
        'status', m.status, 'starts_on', m.starts_on, 'ends_on', m.ends_on, 'credits_left', m.credits_left, 'makeups_left', m.makeups_left, 'price_cents', m.price_cents,
        'attended_30d', (SELECT count(*) FROM mb_attendance a WHERE a.membership_id = m.id AND a.status = 'present' AND a.created_at > now() - interval '30 days'))
        ORDER BY m.status, c.name) FROM mb_memberships m JOIN clients c ON c.id = m.client_id JOIN mb_plans p ON p.id = m.plan_id WHERE m.salon_id = p_salon), '[]'::jsonb),
    'charges', coalesce((SELECT jsonb_agg(jsonb_build_object('period', x.period, 'count', x.n, 'total_cents', x.t) ORDER BY x.period DESC)
        FROM (SELECT period, count(*) n, sum(amount_cents) t FROM mb_charges WHERE salon_id = p_salon GROUP BY period ORDER BY period DESC LIMIT 12) x), '[]'::jsonb),
    'finance_enabled', to_regclass('public.fin_entries') IS NOT NULL AND public.tenant_has_module(p_salon, 'financeiro_completo'));
END $$;

-- Aulas do dia com inscritos e presença (tela de chamada).
CREATE OR REPLACE FUNCTION public.mb_roll_call(p_salon uuid, p_date date DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  PERFORM public.mb_require(p_salon, false);
  RETURN coalesce((SELECT jsonb_agg(jsonb_build_object('session_id', g.id, 'start_time', g.start_time, 'service', s.name, 'capacity', g.capacity, 'status', g.status,
      'students', coalesce((SELECT jsonb_agg(jsonb_build_object('enrollment_id', e.id, 'client_name', c.name, 'attendance', a.status,
          'credits_left', (SELECT m.credits_left FROM mb_memberships m WHERE m.client_id = e.client_id AND m.status = 'active' ORDER BY m.created_at LIMIT 1)) ORDER BY c.name)
        FROM group_enrollments e JOIN clients c ON c.id = e.client_id LEFT JOIN mb_attendance a ON a.enrollment_id = e.id
       WHERE e.session_id = g.id AND e.status <> 'cancelled'), '[]'::jsonb)) ORDER BY g.start_time)
    FROM group_sessions g JOIN services s ON s.id = g.service_id WHERE g.salon_id = p_salon AND g.session_date = coalesce(p_date, current_date) AND g.status <> 'cancelled'), '[]'::jsonb);
END $$;

-- Fusão de cadastros: matrículas passam ao cliente principal.
DO $m$
DECLARE v_def text; v_new text;
BEGIN
  IF to_regprocedure('public.crm_merge_reference_map()') IS NOT NULL
     AND position('mb_memberships' IN pg_get_functiondef('public.crm_merge_reference_map()'::regprocedure)) = 0 THEN
    v_def := pg_get_functiondef('public.crm_merge_reference_map()'::regprocedure);
    v_new := replace(v_def, $a$('clients','merged_into','self'),$a$, $b$('clients','merged_into','self'), ('mb_memberships','client_id','move'),$b$);
    IF v_new = v_def THEN RAISE EXCEPTION 'mb_patch_failed: crm_merge_reference_map'; END IF;
    EXECUTE v_new;
  END IF;
END $m$;

-- Permissões ----------------------------------------------------------------------------------------------------------
DO $g$ DECLARE t text; BEGIN
  FOREACH t IN ARRAY ARRAY['mb_plans','mb_memberships','mb_attendance','mb_charges'] LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('REVOKE ALL ON public.%I FROM PUBLIC, anon, authenticated', t);
    EXECUTE format('GRANT ALL ON public.%I TO service_role', t);
    EXECUTE format('GRANT SELECT ON public.%I TO authenticated', t);
    EXECUTE format('DROP POLICY IF EXISTS %1$s_read ON public.%1$I', t);
    EXECUTE format('CREATE POLICY %1$s_read ON public.%1$I FOR SELECT TO authenticated USING (public.salon_staff_can_read(salon_id))', t);
  END LOOP;
END $g$;
REVOKE ALL ON FUNCTION public.mb_require(uuid, boolean), public.mb_refresh(uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.mb_save_plan(uuid, uuid, text, text, bigint, int, int, int, int), public.mb_enroll(uuid, uuid, uuid, date),
  public.mb_set_status(uuid, uuid, text, text), public.mb_mark_attendance(uuid, uuid, text), public.mb_generate_charges(uuid, text, int),
  public.mb_overview(uuid), public.mb_roll_call(uuid, date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.mb_save_plan(uuid, uuid, text, text, bigint, int, int, int, int), public.mb_enroll(uuid, uuid, uuid, date),
  public.mb_set_status(uuid, uuid, text, text), public.mb_mark_attendance(uuid, uuid, text), public.mb_generate_charges(uuid, text, int),
  public.mb_overview(uuid), public.mb_roll_call(uuid, date) TO authenticated;

COMMIT;

-- Rollback (manual; exportar matrículas, presença e cobranças antes):
--  UPDATE public.business_modules SET status='planned', paths='{}' WHERE key='matriculas';
--  recriar crm_merge_reference_map sem mb_memberships; restaurar fin_entries_source_check sem 'membership';
--  DROP FUNCTION das RPCs mb_*; DROP TABLE public.mb_charges, public.mb_attendance, public.mb_memberships, public.mb_plans;
