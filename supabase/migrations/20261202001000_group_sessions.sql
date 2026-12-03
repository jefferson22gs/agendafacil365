-- Agenda 2.0 (fatia 4): turmas com vagas e recorrência semanal.
-- Uma turma (group_sessions) ocupa o profissional naquele horário em TODOS os canais (link, WhatsApp, painel): a grade
-- oficial exclui o horário e o trigger de validação recusa agendamento individual que cruze uma turma ativa.
-- Alunos se inscrevem em vagas (group_enrollments); lotação e duplicidade são garantidas por trava + UNIQUE.
-- Série semanal: cria N ocorrências numa transação (tudo ou nada), idempotente por p_key.
-- Não cria clientes nem appointments fictícios. Serviço que exige recurso (sala/equipamento) é recusado nesta fatia
-- (alocação de recurso para turma ainda não implementada: falha fechada em vez de ocupar sem reservar).
-- Módulo "turmas" passa a "available" (seed regenerado); escrita do painel exige o módulo.
BEGIN;

CREATE TABLE IF NOT EXISTS public.group_series (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  salon_id uuid NOT NULL REFERENCES public.salons(id) ON DELETE CASCADE,
  professional_id uuid NOT NULL REFERENCES public.professionals(id) ON DELETE RESTRICT,
  service_id uuid NOT NULL REFERENCES public.services(id) ON DELETE RESTRICT,
  weekday smallint NOT NULL CHECK (weekday BETWEEN 0 AND 6),
  start_time time NOT NULL,
  capacity int NOT NULL CHECK (capacity BETWEEN 1 AND 200),
  request_key uuid NOT NULL,
  created_by uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (salon_id, request_key)
);

CREATE TABLE IF NOT EXISTS public.group_sessions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  salon_id uuid NOT NULL REFERENCES public.salons(id) ON DELETE CASCADE,
  series_id uuid REFERENCES public.group_series(id) ON DELETE CASCADE,
  professional_id uuid NOT NULL REFERENCES public.professionals(id) ON DELETE RESTRICT,
  service_id uuid NOT NULL REFERENCES public.services(id) ON DELETE RESTRICT,
  session_date date NOT NULL,
  start_time time NOT NULL,
  end_time time NOT NULL CHECK (end_time > start_time),
  capacity int NOT NULL CHECK (capacity BETWEEN 1 AND 200),
  status text NOT NULL DEFAULT 'scheduled' CHECK (status IN ('scheduled','cancelled','done')),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS group_sessions_day ON public.group_sessions(salon_id, professional_id, session_date);

CREATE TABLE IF NOT EXISTS public.group_enrollments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  salon_id uuid NOT NULL REFERENCES public.salons(id) ON DELETE CASCADE,
  session_id uuid NOT NULL REFERENCES public.group_sessions(id) ON DELETE CASCADE,
  client_id uuid NOT NULL REFERENCES public.clients(id) ON DELETE CASCADE,
  status text NOT NULL DEFAULT 'enrolled' CHECK (status IN ('enrolled','cancelled','attended','no_show')),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (session_id, client_id)
);

-- Turma ativa ocupa o profissional no intervalo?
CREATE OR REPLACE FUNCTION public.group_session_overlaps(p_salon uuid, p_professional uuid, p_date date, p_start time, p_end time, p_exclude uuid DEFAULT NULL)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (SELECT 1 FROM group_sessions g
    WHERE g.salon_id = p_salon AND g.professional_id = p_professional AND g.session_date = p_date AND g.status = 'scheduled'
      AND (p_exclude IS NULL OR g.id <> p_exclude) AND p_start < g.end_time AND p_end > g.start_time);
$$;

-- Grade: tira horários que cruzam uma turma do profissional. Profissional nulo ("qualquer"): checado na reserva.
CREATE OR REPLACE FUNCTION public.filter_slots_by_groups(p_salon uuid, p_professional uuid, p_date date, p_minutes int, p_slots text[])
RETURNS text[] LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT CASE WHEN p_professional IS NULL OR p_minutes IS NULL
           OR NOT EXISTS (SELECT 1 FROM group_sessions WHERE salon_id = p_salon AND professional_id = p_professional AND session_date = p_date AND status = 'scheduled')
    THEN p_slots
    ELSE coalesce(ARRAY(SELECT s FROM unnest(p_slots) WITH ORDINALITY u(s, o)
      WHERE NOT public.group_session_overlaps(p_salon, p_professional, p_date, s::time, s::time + make_interval(mins => p_minutes)) ORDER BY o), ARRAY[]::text[]) END;
$$;

-- Envelopes públicos (mesmos nomes/assinaturas de 20261202000900) + turmas.
CREATE OR REPLACE FUNCTION public.get_available_time_slots(p_salon_id uuid, p_professional_id uuid, p_service_id uuid, p_date date, p_exclude_appointment_id uuid DEFAULT NULL)
RETURNS text[] LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  WITH d AS (SELECT duration_minutes m FROM services WHERE id = p_service_id AND salon_id = p_salon_id)
  SELECT public.filter_slots_by_groups(p_salon_id, p_professional_id, p_date, (SELECT m FROM d),
    public.filter_slots_by_blocks(p_salon_id, p_professional_id, p_date, (SELECT m FROM d),
      public.filter_slots_by_resource(p_salon_id, p_service_id, p_date, (SELECT m FROM d),
        public.get_available_time_slots_base(p_salon_id, p_professional_id, p_service_id, p_date, p_exclude_appointment_id),
        p_exclude_appointment_id)));
$$;

CREATE OR REPLACE FUNCTION public.get_available_slots_multi(
  p_salon_id uuid, p_professional_id uuid, p_services uuid[], p_quantities int[], p_date date, p_exclude_appointment_id uuid DEFAULT NULL)
RETURNS text[] LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  WITH d AS (SELECT public.services_total_duration(p_salon_id, p_services, p_quantities) m)
  SELECT public.filter_slots_by_groups(p_salon_id, p_professional_id, p_date, (SELECT m FROM d),
    public.filter_slots_by_blocks(p_salon_id, p_professional_id, p_date, (SELECT m FROM d),
      public.multi_slots_with_resources(p_salon_id, p_services, p_date, (SELECT m FROM d),
        public.get_available_slots_multi_base(p_salon_id, p_professional_id, p_services, p_quantities, p_date, p_exclude_appointment_id),
        p_exclude_appointment_id)));
$$;

-- Agendamento individual (qualquer canal, inclusive equipe) não pode cruzar turma ativa do mesmo profissional.
-- Usa a mesma trava salão+dia de whatsapp_validate_appointment.
CREATE OR REPLACE FUNCTION public.appointments_check_groups()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NEW.status::text NOT IN ('pending','confirmed') OR NEW.end_time IS NULL OR NEW.professional_id IS NULL THEN RETURN NEW; END IF;
  IF TG_OP = 'UPDATE' AND NEW.date = OLD.date AND NEW.start_time = OLD.start_time AND NEW.end_time = OLD.end_time
     AND NEW.professional_id = OLD.professional_id AND OLD.status::text IN ('pending','confirmed') THEN RETURN NEW; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended(NEW.salon_id::text || ':' || NEW.date::text, 0));
  IF public.group_session_overlaps(NEW.salon_id, NEW.professional_id, NEW.date, NEW.start_time, NEW.end_time) THEN RAISE EXCEPTION 'slot_group_session'; END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS appointments_check_groups ON public.appointments;
CREATE TRIGGER appointments_check_groups BEFORE INSERT OR UPDATE OF date, start_time, end_time, professional_id, status ON public.appointments
FOR EACH ROW EXECUTE FUNCTION public.appointments_check_groups();

-- Cria a série semanal. Tudo ou nada; mesma chave devolve a mesma série.
CREATE OR REPLACE FUNCTION public.create_group_series(
  p_salon uuid, p_professional uuid, p_service uuid, p_first_date date, p_start time, p_weeks int, p_capacity int, p_key uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_series uuid; v_minutes int; v_tz text; v_day date; v_end time; i int;
BEGIN
  IF NOT public.tenant_can_manage(p_salon) THEN RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501'; END IF;
  IF NOT public.tenant_has_module(p_salon, 'turmas') THEN RAISE EXCEPTION 'module_disabled'; END IF;
  IF p_key IS NULL OR p_weeks IS NULL OR p_weeks NOT BETWEEN 1 AND 52 OR p_capacity IS NULL OR p_capacity NOT BETWEEN 1 AND 200
     OR p_first_date IS NULL OR p_start IS NULL THEN RAISE EXCEPTION 'invalid_series'; END IF;
  SELECT id INTO v_series FROM group_series WHERE salon_id = p_salon AND request_key = p_key;
  IF FOUND THEN RETURN v_series; END IF;
  SELECT coalesce(timezone, 'America/Sao_Paulo') INTO v_tz FROM salons WHERE id = p_salon;
  IF p_first_date < (now() AT TIME ZONE v_tz)::date THEN RAISE EXCEPTION 'past_date'; END IF;
  IF NOT EXISTS (SELECT 1 FROM professionals WHERE id = p_professional AND salon_id = p_salon AND coalesce(is_active, true)) THEN RAISE EXCEPTION 'invalid_professional'; END IF;
  SELECT duration_minutes INTO v_minutes FROM services WHERE id = p_service AND salon_id = p_salon AND coalesce(is_active, true);
  IF v_minutes IS NULL OR v_minutes <= 0 THEN RAISE EXCEPTION 'invalid_service'; END IF;
  IF public.service_requires_resource(p_service) THEN RAISE EXCEPTION 'resource_not_supported_for_groups'; END IF;
  v_end := p_start + make_interval(mins => v_minutes);
  IF v_end <= p_start THEN RAISE EXCEPTION 'invalid_series'; END IF;

  INSERT INTO group_series(salon_id, professional_id, service_id, weekday, start_time, capacity, request_key, created_by)
  VALUES (p_salon, p_professional, p_service, EXTRACT(DOW FROM p_first_date)::int, p_start, p_capacity, p_key, auth.uid())
  RETURNING id INTO v_series;

  FOR i IN 0..p_weeks - 1 LOOP
    v_day := p_first_date + i * 7;
    PERFORM pg_advisory_xact_lock(hashtextextended(p_salon::text || ':' || v_day::text, 0));
    IF public.is_blocked(p_salon, p_professional, v_day, p_start, v_end) THEN RAISE EXCEPTION 'series_conflict_block %', v_day; END IF;
    IF public.group_session_overlaps(p_salon, p_professional, v_day, p_start, v_end) THEN RAISE EXCEPTION 'series_conflict_group %', v_day; END IF;
    IF EXISTS (SELECT 1 FROM appointments a WHERE a.salon_id = p_salon AND a.professional_id = p_professional AND a.date = v_day
                AND a.status IN ('pending','confirmed') AND p_start < a.end_time AND v_end > a.start_time) THEN
      RAISE EXCEPTION 'series_conflict_appointment %', v_day;
    END IF;
    INSERT INTO group_sessions(salon_id, series_id, professional_id, service_id, session_date, start_time, end_time, capacity)
    VALUES (p_salon, v_series, p_professional, p_service, v_day, p_start, v_end, p_capacity);
  END LOOP;
  RETURN v_series;
END $$;

CREATE OR REPLACE FUNCTION public.list_group_sessions(p_salon uuid)
RETURNS TABLE(id uuid, session_date date, start_time time, capacity int, enrolled int, service_name text, professional_name text, status text)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT public.salon_staff_can_read(p_salon) THEN RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501'; END IF;
  RETURN QUERY
  SELECT g.id, g.session_date, g.start_time, g.capacity,
         (SELECT count(*)::int FROM group_enrollments e WHERE e.session_id = g.id AND e.status IN ('enrolled','attended')),
         s.name, p.name, g.status
    FROM group_sessions g JOIN services s ON s.id = g.service_id JOIN professionals p ON p.id = g.professional_id
   WHERE g.salon_id = p_salon AND g.session_date >= (now() AT TIME ZONE 'America/Sao_Paulo')::date - 1
   ORDER BY g.session_date, g.start_time
   LIMIT 500;
END $$;

-- Inscreve aluno. false = já inscrito (idempotente). Lotação garantida pela trava da sessão.
CREATE OR REPLACE FUNCTION public.enroll_group_client(p_salon uuid, p_session uuid, p_client uuid)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE g group_sessions; v_count int;
BEGIN
  IF NOT public.tenant_can_manage(p_salon) THEN RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501'; END IF;
  IF NOT public.tenant_has_module(p_salon, 'turmas') THEN RAISE EXCEPTION 'module_disabled'; END IF;
  SELECT * INTO g FROM group_sessions WHERE id = p_session AND salon_id = p_salon FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'session_not_found'; END IF;
  IF g.status <> 'scheduled' THEN RAISE EXCEPTION 'session_closed'; END IF;
  IF NOT EXISTS (SELECT 1 FROM clients WHERE id = p_client AND salon_id = p_salon) THEN RAISE EXCEPTION 'invalid_client'; END IF;
  IF EXISTS (SELECT 1 FROM group_enrollments WHERE session_id = p_session AND client_id = p_client AND status IN ('enrolled','attended')) THEN RETURN false; END IF;
  SELECT count(*) INTO v_count FROM group_enrollments WHERE session_id = p_session AND status IN ('enrolled','attended');
  IF v_count >= g.capacity THEN RAISE EXCEPTION 'session_full'; END IF;
  INSERT INTO group_enrollments(salon_id, session_id, client_id) VALUES (p_salon, p_session, p_client)
  ON CONFLICT (session_id, client_id) DO UPDATE SET status = 'enrolled';
  RETURN true;
END $$;

CREATE OR REPLACE FUNCTION public.cancel_group_session(p_salon uuid, p_session uuid)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT public.tenant_can_manage(p_salon) THEN RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501'; END IF;
  UPDATE group_sessions SET status = 'cancelled' WHERE id = p_session AND salon_id = p_salon AND status = 'scheduled';
  RETURN FOUND;
END $$;

-- Permissões: tabelas só pelas RPCs (escrita) e leitura pela equipe.
ALTER TABLE public.group_series ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.group_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.group_enrollments ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.group_series, public.group_sessions, public.group_enrollments FROM anon, authenticated;
GRANT SELECT ON public.group_series, public.group_sessions, public.group_enrollments TO authenticated;
GRANT ALL ON public.group_series, public.group_sessions, public.group_enrollments TO service_role;
DROP POLICY IF EXISTS group_series_read ON public.group_series;
CREATE POLICY group_series_read ON public.group_series FOR SELECT TO authenticated USING (public.salon_staff_can_read(salon_id));
DROP POLICY IF EXISTS group_sessions_read ON public.group_sessions;
CREATE POLICY group_sessions_read ON public.group_sessions FOR SELECT TO authenticated USING (public.salon_staff_can_read(salon_id));
DROP POLICY IF EXISTS group_enrollments_read ON public.group_enrollments;
CREATE POLICY group_enrollments_read ON public.group_enrollments FOR SELECT TO authenticated USING (public.salon_staff_can_read(salon_id));

REVOKE ALL ON FUNCTION public.group_session_overlaps(uuid, uuid, date, time, time, uuid), public.filter_slots_by_groups(uuid, uuid, date, int, text[]),
  public.appointments_check_groups() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.group_session_overlaps(uuid, uuid, date, time, time, uuid), public.filter_slots_by_groups(uuid, uuid, date, int, text[]) TO service_role;
REVOKE ALL ON FUNCTION public.create_group_series(uuid, uuid, uuid, date, time, int, int, uuid), public.list_group_sessions(uuid),
  public.enroll_group_client(uuid, uuid, uuid), public.cancel_group_session(uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_group_series(uuid, uuid, uuid, date, time, int, int, uuid), public.list_group_sessions(uuid),
  public.enroll_group_client(uuid, uuid, uuid), public.cancel_group_session(uuid, uuid) TO authenticated, service_role;
REVOKE ALL ON FUNCTION public.get_available_time_slots(uuid, uuid, uuid, date, uuid), public.get_available_slots_multi(uuid, uuid, uuid[], int[], date, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_available_time_slots(uuid, uuid, uuid, date, uuid), public.get_available_slots_multi(uuid, uuid, uuid[], int[], date, uuid) TO anon, authenticated, service_role;

COMMIT;

-- Rollback (manual): DROP TRIGGER appointments_check_groups ON public.appointments; recriar get_available_time_slots e
-- get_available_slots_multi de 20261202000900; DROP FUNCTION create_group_series, list_group_sessions, enroll_group_client,
-- cancel_group_session, group_session_overlaps, filter_slots_by_groups, appointments_check_groups;
-- DROP TABLE group_enrollments, group_sessions, group_series.
