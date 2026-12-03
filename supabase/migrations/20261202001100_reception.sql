-- Recepção e check-in (módulo universal 1–2).
-- Estados operacionais complementares SEM alterar o enum legado appointment_status: uma linha por agendamento do dia em
-- appointment_checkins, com horários de cada etapa (tempo de espera e de atendimento) e histórico auditável.
-- Fluxo: chegou → aguardando → em atendimento → aguardando pagamento → finalizado (ou não compareceu).
-- "finalizado" marca o agendamento como completed; "não compareceu" marca no_show (mesmas transições que o painel já faz).
-- Só agendamentos pending/confirmed do próprio salão e do dia (fuso do salão). Equipe autorizada: dono, admin, profissional.
-- Painel de chamada sem dados sensíveis: reception_call_board devolve só iniciais.
BEGIN;

CREATE TABLE IF NOT EXISTS public.appointment_checkins (
  appointment_id uuid PRIMARY KEY REFERENCES public.appointments(id) ON DELETE CASCADE,
  salon_id uuid NOT NULL REFERENCES public.salons(id) ON DELETE CASCADE,
  stage text NOT NULL CHECK (stage IN ('arrived','waiting','in_service','awaiting_payment','done','no_show')),
  arrived_at timestamptz,
  called_at timestamptz,
  service_started_at timestamptz,
  finished_at timestamptz,
  updated_by uuid,
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS appointment_checkins_salon ON public.appointment_checkins(salon_id, stage);

CREATE TABLE IF NOT EXISTS public.appointment_checkin_events (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  appointment_id uuid NOT NULL REFERENCES public.appointments(id) ON DELETE CASCADE,
  salon_id uuid NOT NULL REFERENCES public.salons(id) ON DELETE CASCADE,
  from_stage text, to_stage text NOT NULL,
  actor uuid, created_at timestamptz NOT NULL DEFAULT now()
);

-- Equipe do salão que atende (dono, admin, profissional).
CREATE OR REPLACE FUNCTION public.reception_can_operate(p_salon uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT public.salon_staff_can_read(p_salon);
$$;

-- Transições permitidas (ordem do atendimento; correção para trás só até "aguardando").
CREATE OR REPLACE FUNCTION public.reception_transition_ok(p_from text, p_to text)
RETURNS boolean LANGUAGE sql IMMUTABLE AS $$
  SELECT CASE coalesce(p_from, 'none')
    WHEN 'none' THEN p_to IN ('arrived','no_show')
    WHEN 'arrived' THEN p_to IN ('waiting','in_service','no_show')
    WHEN 'waiting' THEN p_to IN ('in_service','arrived')
    WHEN 'in_service' THEN p_to IN ('awaiting_payment','done','waiting')
    WHEN 'awaiting_payment' THEN p_to IN ('done','in_service')
    ELSE false END;
$$;

CREATE OR REPLACE FUNCTION public.advance_reception(p_salon uuid, p_appointment uuid, p_stage text)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE a appointments; c appointment_checkins; v_tz text; v_now timestamptz := now();
BEGIN
  IF NOT public.reception_can_operate(p_salon) THEN RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501'; END IF;
  IF NOT public.tenant_has_module(p_salon, 'recepcao') THEN RAISE EXCEPTION 'module_disabled'; END IF;
  SELECT * INTO a FROM appointments WHERE id = p_appointment AND salon_id = p_salon FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'appointment_not_found'; END IF;
  SELECT coalesce(timezone, 'America/Sao_Paulo') INTO v_tz FROM salons WHERE id = p_salon;
  IF a.date <> (now() AT TIME ZONE v_tz)::date THEN RAISE EXCEPTION 'not_today'; END IF;
  SELECT * INTO c FROM appointment_checkins WHERE appointment_id = p_appointment FOR UPDATE;
  IF FOUND AND c.stage = p_stage THEN RETURN c.stage; END IF; -- idempotente (clique duplo)
  IF a.status::text NOT IN ('pending','confirmed') AND NOT (FOUND AND c.stage IN ('in_service','awaiting_payment') AND p_stage = 'done') THEN
    RAISE EXCEPTION 'appointment_not_active';
  END IF;
  IF NOT public.reception_transition_ok(c.stage, p_stage) THEN RAISE EXCEPTION 'invalid_transition %->%', coalesce(c.stage, 'none'), p_stage; END IF;

  INSERT INTO appointment_checkins(appointment_id, salon_id, stage, arrived_at, called_at, service_started_at, finished_at, updated_by)
  VALUES (p_appointment, p_salon, p_stage,
          CASE WHEN p_stage <> 'no_show' THEN v_now END, NULL,
          CASE WHEN p_stage = 'in_service' THEN v_now END,
          CASE WHEN p_stage IN ('done','no_show') THEN v_now END, auth.uid())
  ON CONFLICT (appointment_id) DO UPDATE SET stage = excluded.stage,
    arrived_at = coalesce(appointment_checkins.arrived_at, excluded.arrived_at),
    called_at = CASE WHEN excluded.stage = 'in_service' THEN coalesce(appointment_checkins.called_at, v_now) ELSE appointment_checkins.called_at END,
    service_started_at = CASE WHEN excluded.stage = 'in_service' THEN coalesce(appointment_checkins.service_started_at, v_now) ELSE appointment_checkins.service_started_at END,
    finished_at = CASE WHEN excluded.stage IN ('done','no_show') THEN v_now ELSE NULL END,
    updated_by = excluded.updated_by, updated_at = v_now;

  INSERT INTO appointment_checkin_events(appointment_id, salon_id, from_stage, to_stage, actor) VALUES (p_appointment, p_salon, c.stage, p_stage, auth.uid());

  -- Reflexo no status legado (mesmas transições que o painel de agendamentos já faz).
  IF p_stage = 'done' AND a.status::text <> 'completed' THEN UPDATE appointments SET status = 'completed' WHERE id = p_appointment; END IF;
  IF p_stage = 'no_show' THEN UPDATE appointments SET status = 'no_show' WHERE id = p_appointment; END IF;
  IF p_stage = 'arrived' AND a.status::text = 'pending' THEN UPDATE appointments SET status = 'confirmed' WHERE id = p_appointment; END IF;
  RETURN p_stage;
END $$;

-- Fila do dia: agendamentos de hoje com etapa e tempos. Ordem: em atendimento, aguardando (mais antigo primeiro), previstos.
CREATE OR REPLACE FUNCTION public.reception_queue(p_salon uuid)
RETURNS TABLE(appointment_id uuid, start_time time, end_time time, client_name text, service_name text, professional_name text,
  appointment_status text, stage text, arrived_at timestamptz, service_started_at timestamptz, wait_minutes int, late_minutes int)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE v_tz text; v_today date; v_now_local timestamp;
BEGIN
  IF NOT public.reception_can_operate(p_salon) THEN RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501'; END IF;
  SELECT coalesce(timezone, 'America/Sao_Paulo') INTO v_tz FROM salons WHERE id = p_salon;
  v_now_local := now() AT TIME ZONE v_tz; v_today := v_now_local::date;
  RETURN QUERY
  SELECT a.id, a.start_time, a.end_time, a.client_name, s.name, p.name, a.status::text, c.stage, c.arrived_at, c.service_started_at,
    CASE WHEN c.stage IN ('arrived','waiting') THEN greatest(0, (extract(epoch FROM now() - c.arrived_at) / 60)::int) END,
    CASE WHEN c.stage IS NULL AND a.status::text IN ('pending','confirmed') AND v_now_local::time > a.start_time
      THEN (extract(epoch FROM (v_now_local::time - a.start_time)) / 60)::int END
  FROM appointments a
  LEFT JOIN appointment_checkins c ON c.appointment_id = a.id
  LEFT JOIN services s ON s.id = a.service_id
  LEFT JOIN professionals p ON p.id = a.professional_id
  WHERE a.salon_id = p_salon AND a.date = v_today
    AND (a.status::text IN ('pending','confirmed') OR c.stage IS NOT NULL)
  ORDER BY CASE c.stage WHEN 'in_service' THEN 0 WHEN 'awaiting_payment' THEN 1 WHEN 'waiting' THEN 2 WHEN 'arrived' THEN 2 WHEN NULL THEN 3 ELSE 4 END,
           c.arrived_at NULLS LAST, a.start_time;
END $$;

-- Painel de chamada (TV da recepção): só iniciais e etapa, nunca nome completo, telefone ou serviço.
CREATE OR REPLACE FUNCTION public.reception_call_board(p_salon uuid)
RETURNS TABLE(label text, stage text, professional_name text)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE v_tz text;
BEGIN
  IF NOT public.reception_can_operate(p_salon) THEN RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501'; END IF;
  SELECT coalesce(timezone, 'America/Sao_Paulo') INTO v_tz FROM salons WHERE id = p_salon;
  RETURN QUERY
  SELECT (SELECT string_agg(upper(left(w, 1)) || '.', ' ') FROM (SELECT unnest(string_to_array(btrim(coalesce(a.client_name, '?')), ' ')) w LIMIT 2) x),
         c.stage, p.name
    FROM appointment_checkins c JOIN appointments a ON a.id = c.appointment_id LEFT JOIN professionals p ON p.id = a.professional_id
   WHERE c.salon_id = p_salon AND a.date = (now() AT TIME ZONE v_tz)::date AND c.stage IN ('waiting','in_service','arrived')
   ORDER BY c.called_at DESC NULLS LAST, c.arrived_at;
END $$;

-- Permissões
ALTER TABLE public.appointment_checkins ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.appointment_checkin_events ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.appointment_checkins, public.appointment_checkin_events FROM anon, authenticated;
GRANT SELECT ON public.appointment_checkins, public.appointment_checkin_events TO authenticated;
GRANT ALL ON public.appointment_checkins, public.appointment_checkin_events TO service_role;
DROP POLICY IF EXISTS checkins_read ON public.appointment_checkins;
CREATE POLICY checkins_read ON public.appointment_checkins FOR SELECT TO authenticated USING (public.salon_staff_can_read(salon_id));
DROP POLICY IF EXISTS checkin_events_read ON public.appointment_checkin_events;
CREATE POLICY checkin_events_read ON public.appointment_checkin_events FOR SELECT TO authenticated USING (public.salon_staff_can_read(salon_id));

REVOKE ALL ON FUNCTION public.reception_can_operate(uuid), public.reception_transition_ok(text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.reception_can_operate(uuid), public.reception_transition_ok(text, text) TO service_role;
REVOKE ALL ON FUNCTION public.advance_reception(uuid, uuid, text), public.reception_queue(uuid), public.reception_call_board(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.advance_reception(uuid, uuid, text), public.reception_queue(uuid), public.reception_call_board(uuid) TO authenticated, service_role;

COMMIT;

-- Rollback (manual): DROP FUNCTION advance_reception, reception_queue, reception_call_board, reception_can_operate, reception_transition_ok;
-- DROP TABLE appointment_checkin_events, appointment_checkins. (Status legados já alterados permanecem: são os mesmos do painel.)
