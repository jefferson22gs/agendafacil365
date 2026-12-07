-- Fila de encaixe por ordem de chegada (barbearia e qualquer salão com o módulo Recepção).
--  * Quem chega sem horário entra na fila do dia com senha sequencial, serviço e (opcional) profissional preferido.
--    Guarda só o nome (ou o cliente cadastrado): nada de telefone.
--  * "Atender" é feito no servidor: confere ordem de chegada (pular exige motivo, que fica registrado), profissional apto
--    ao serviço, sem bloqueio (folga/férias), sem atendimento em andamento e sem agendamento que se sobreponha a agora até
--    o fim do serviço — a mesma regra de conflito do trigger de agendamentos. Cria o agendamento confirmado (sem telefone,
--    portanto sem mensagem de WhatsApp) e o check-in "em atendimento"; finalizar segue pela Recepção.
--  * A grade oficial (get_available_time_slots) continua sendo a única fonte de horários para reservas; o encaixe não
--    oferece horário, ocupa o intervalo livre de agora.
--  * Repetir "atender" devolve o mesmo agendamento; mesma chave de pedido não cria duas senhas.
-- Aditiva e idempotente.
BEGIN;

CREATE TABLE IF NOT EXISTS public.walkin_queue (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  salon_id uuid NOT NULL REFERENCES public.salons(id) ON DELETE CASCADE,
  queue_date date NOT NULL,
  ticket int NOT NULL CHECK (ticket > 0),
  client_id uuid,
  client_name text NOT NULL CHECK (length(btrim(client_name)) BETWEEN 1 AND 120),
  service_id uuid NOT NULL,
  professional_id uuid,
  status text NOT NULL DEFAULT 'waiting' CHECK (status IN ('waiting','seated','left')),
  appointment_id uuid REFERENCES public.appointments(id) ON DELETE SET NULL,
  skip_reason text CHECK (skip_reason IS NULL OR length(skip_reason) <= 200),
  end_reason text CHECK (end_reason IS NULL OR length(end_reason) <= 200),
  request_key text NOT NULL CHECK (length(request_key) BETWEEN 8 AND 80),
  created_by uuid DEFAULT auth.uid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  seated_at timestamptz,
  ended_at timestamptz,
  UNIQUE (salon_id, queue_date, ticket),
  UNIQUE (salon_id, request_key),
  FOREIGN KEY (salon_id, client_id) REFERENCES public.clients(salon_id, id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS walkin_queue_day ON public.walkin_queue(salon_id, queue_date, status, ticket);

-- Hora local do salão.
CREATE OR REPLACE FUNCTION public.walkin_local_now(p_salon uuid)
RETURNS timestamp LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT now() AT TIME ZONE coalesce((SELECT timezone FROM salons WHERE id = p_salon), 'America/Sao_Paulo');
$$;

-- Profissional ativo do salão e apto ao serviço (sem vínculo cadastrado para o serviço = qualquer profissional, como no robô).
CREATE OR REPLACE FUNCTION public.walkin_pro_ok(p_salon uuid, p_service uuid, p_pro uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (SELECT 1 FROM professionals WHERE id = p_pro AND salon_id = p_salon AND coalesce(is_active, true))
     AND (NOT EXISTS (SELECT 1 FROM professional_services WHERE service_id = p_service)
          OR EXISTS (SELECT 1 FROM professional_services WHERE service_id = p_service AND professional_id = p_pro));
$$;

-- Livre agora para o serviço inteiro: sem bloqueio, sem atendimento em andamento e sem agendamento ativo sobreposto.
CREATE OR REPLACE FUNCTION public.walkin_free_now(p_salon uuid, p_service uuid, p_pro uuid)
RETURNS boolean LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE v_now timestamp := public.walkin_local_now(p_salon); v_start time; v_end time; v_dur int;
BEGIN
  IF NOT public.walkin_pro_ok(p_salon, p_service, p_pro) THEN RETURN false; END IF;
  SELECT duration_minutes INTO v_dur FROM services WHERE id = p_service AND salon_id = p_salon;
  IF coalesce(v_dur, 0) <= 0 THEN RETURN false; END IF;
  v_start := date_trunc('minute', v_now)::time;
  v_end := v_start + make_interval(mins => v_dur);
  IF v_end <= v_start THEN RETURN false; END IF; -- passaria da meia-noite
  IF public.is_blocked(p_salon, p_pro, v_now::date, v_start, v_end) THEN RETURN false; END IF;
  IF EXISTS (SELECT 1 FROM appointment_checkins c JOIN appointments a ON a.id = c.appointment_id
              WHERE c.salon_id = p_salon AND a.professional_id = p_pro AND a.date = v_now::date AND c.stage = 'in_service') THEN RETURN false; END IF;
  RETURN NOT EXISTS (SELECT 1 FROM appointments a
                      WHERE a.salon_id = p_salon AND a.professional_id = p_pro AND a.date = v_now::date
                        AND a.status::text IN ('pending','confirmed') AND v_start < a.end_time AND v_end > a.start_time);
END $$;

CREATE OR REPLACE FUNCTION public.walkin_assert(p_salon uuid)
RETURNS void LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT public.reception_can_operate(p_salon) THEN RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501'; END IF;
  IF NOT public.tenant_has_module(p_salon, 'recepcao') THEN RAISE EXCEPTION 'module_disabled'; END IF;
END $$;

-- Pôr na fila. Devolve o id da senha (mesma chave de pedido = mesma senha).
CREATE OR REPLACE FUNCTION public.walkin_add(p_salon uuid, p_client uuid, p_name text, p_service uuid, p_professional uuid, p_request_key text)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_id uuid; v_name text := nullif(btrim(coalesce(p_name, '')), ''); v_today date; v_ticket int;
BEGIN
  PERFORM public.walkin_assert(p_salon);
  IF p_request_key IS NULL OR length(p_request_key) NOT BETWEEN 8 AND 80 THEN RAISE EXCEPTION 'invalid_request_key'; END IF;
  SELECT id INTO v_id FROM walkin_queue WHERE salon_id = p_salon AND request_key = p_request_key;
  IF FOUND THEN RETURN v_id; END IF;
  IF NOT EXISTS (SELECT 1 FROM services WHERE id = p_service AND salon_id = p_salon AND coalesce(is_active, true) AND coalesce(duration_minutes, 0) > 0) THEN
    RAISE EXCEPTION 'invalid_service';
  END IF;
  IF p_professional IS NOT NULL AND NOT public.walkin_pro_ok(p_salon, p_service, p_professional) THEN RAISE EXCEPTION 'invalid_professional'; END IF;
  IF p_client IS NOT NULL THEN
    SELECT coalesce(v_name, name) INTO v_name FROM clients WHERE id = p_client AND salon_id = p_salon;
    IF NOT FOUND THEN RAISE EXCEPTION 'client_not_found'; END IF;
  END IF;
  IF v_name IS NULL THEN RAISE EXCEPTION 'name_required'; END IF;
  IF length(v_name) > 120 THEN RAISE EXCEPTION 'name_too_long'; END IF;

  v_today := public.walkin_local_now(p_salon)::date;
  PERFORM pg_advisory_xact_lock(hashtextextended('walkin:' || p_salon::text || ':' || v_today::text, 0));
  SELECT id INTO v_id FROM walkin_queue WHERE salon_id = p_salon AND request_key = p_request_key;
  IF FOUND THEN RETURN v_id; END IF;
  -- Senhas de dias anteriores que ficaram esperando são encerradas.
  UPDATE walkin_queue SET status = 'left', ended_at = now(), end_reason = 'Fila do dia encerrada'
   WHERE salon_id = p_salon AND queue_date < v_today AND status = 'waiting';
  SELECT coalesce(max(ticket), 0) + 1 INTO v_ticket FROM walkin_queue WHERE salon_id = p_salon AND queue_date = v_today;
  INSERT INTO walkin_queue(salon_id, queue_date, ticket, client_id, client_name, service_id, professional_id, request_key)
  VALUES (p_salon, v_today, v_ticket, p_client, v_name, p_service, p_professional, p_request_key)
  RETURNING id INTO v_id;
  RETURN v_id;
END $$;

-- Fila de hoje: esperando (por senha) com quantos estão na frente e quem pode atender agora; depois os já atendidos/desistentes.
CREATE OR REPLACE FUNCTION public.walkin_list(p_salon uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE v_today date; v_out jsonb;
BEGIN
  IF NOT public.reception_can_operate(p_salon) THEN RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501'; END IF;
  v_today := public.walkin_local_now(p_salon)::date;
  SELECT coalesce(jsonb_agg(to_jsonb(x) - 'sort_group' ORDER BY x.sort_group, CASE WHEN x.sort_group = 0 THEN x.ticket ELSE -x.ticket END), '[]'::jsonb)
    INTO v_out
    FROM (
      SELECT w.id, w.ticket, w.client_name, w.status, w.service_id, s.name AS service_name, s.duration_minutes,
             w.professional_id, p.name AS professional_name, w.created_at, w.seated_at, w.appointment_id, w.end_reason,
             CASE WHEN w.status = 'waiting' THEN 0 ELSE 1 END AS sort_group,
             CASE WHEN w.status = 'waiting' THEN greatest(0, (extract(epoch FROM now() - w.created_at) / 60)::int) END AS wait_minutes,
             CASE WHEN w.status = 'waiting' THEN (SELECT count(*)::int FROM walkin_queue o WHERE o.salon_id = w.salon_id
                    AND o.queue_date = w.queue_date AND o.status = 'waiting' AND o.ticket < w.ticket) END AS ahead,
             CASE WHEN w.status = 'waiting' THEN coalesce((SELECT jsonb_agg(jsonb_build_object('id', pr.id, 'name', pr.name) ORDER BY pr.name)
                    FROM professionals pr WHERE pr.salon_id = w.salon_id AND (w.professional_id IS NULL OR pr.id = w.professional_id)
                     AND public.walkin_free_now(w.salon_id, w.service_id, pr.id)), '[]'::jsonb) END AS free_now
        FROM walkin_queue w
        LEFT JOIN services s ON s.id = w.service_id
        LEFT JOIN professionals p ON p.id = w.professional_id
       WHERE w.salon_id = p_salon AND w.queue_date = v_today) x;
  RETURN v_out;
END $$;

-- Atender agora com um profissional. Pular alguém que chegou antes e que esse profissional poderia atender exige motivo.
CREATE OR REPLACE FUNCTION public.walkin_seat(p_salon uuid, p_entry uuid, p_professional uuid, p_skip_reason text DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE w walkin_queue; v_pro uuid; v_now timestamp; v_start time; v_dur int; v_price numeric; v_appt uuid; v_skip text;
BEGIN
  PERFORM public.walkin_assert(p_salon);
  SELECT * INTO w FROM walkin_queue WHERE id = p_entry AND salon_id = p_salon FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'entry_not_found'; END IF;
  IF w.status = 'seated' THEN RETURN jsonb_build_object('appointment_id', w.appointment_id, 'repeated', true); END IF;
  IF w.status <> 'waiting' THEN RAISE EXCEPTION 'entry_closed'; END IF;
  v_now := public.walkin_local_now(p_salon);
  IF w.queue_date <> v_now::date THEN RAISE EXCEPTION 'entry_expired'; END IF;
  v_pro := coalesce(p_professional, w.professional_id);
  IF v_pro IS NULL THEN RAISE EXCEPTION 'professional_required'; END IF;
  IF w.professional_id IS NOT NULL AND v_pro <> w.professional_id THEN RAISE EXCEPTION 'wrong_professional'; END IF;
  IF NOT public.walkin_pro_ok(p_salon, w.service_id, v_pro) THEN RAISE EXCEPTION 'invalid_professional'; END IF;
  -- Mesmo lock do trigger de agendamentos (salão + dia): serializa encaixes e reservas do dia.
  PERFORM pg_advisory_xact_lock(hashtextextended(p_salon::text || ':' || w.queue_date::text, 0));
  IF EXISTS (SELECT 1 FROM walkin_queue o WHERE o.salon_id = p_salon AND o.queue_date = w.queue_date AND o.status = 'waiting'
               AND o.ticket < w.ticket AND (o.professional_id IS NULL OR o.professional_id = v_pro)
               AND public.walkin_pro_ok(p_salon, o.service_id, v_pro)) THEN
    v_skip := nullif(btrim(coalesce(p_skip_reason, '')), '');
    IF v_skip IS NULL OR length(v_skip) < 3 THEN RAISE EXCEPTION 'not_next_in_line'; END IF;
    IF length(v_skip) > 200 THEN RAISE EXCEPTION 'reason_too_long'; END IF;
  END IF;
  IF NOT public.walkin_free_now(p_salon, w.service_id, v_pro) THEN RAISE EXCEPTION 'professional_busy'; END IF;

  SELECT duration_minutes INTO v_dur FROM services WHERE id = w.service_id AND salon_id = p_salon;
  SELECT coalesce(ps.custom_price, s.price, 0) INTO v_price FROM services s
    LEFT JOIN professional_services ps ON ps.service_id = s.id AND ps.professional_id = v_pro
   WHERE s.id = w.service_id;
  v_start := date_trunc('minute', v_now)::time;
  INSERT INTO appointments(salon_id, service_id, professional_id, client_id, client_name, date, start_time, end_time,
    status, price, discount, final_price, notes)
  VALUES (p_salon, w.service_id, v_pro, w.client_id, w.client_name, w.queue_date, v_start, v_start + make_interval(mins => v_dur),
    'confirmed', v_price, 0, v_price, 'Encaixe pela fila de chegada (senha ' || w.ticket || ')')
  RETURNING id INTO v_appt;
  INSERT INTO appointment_checkins(appointment_id, salon_id, stage, arrived_at, called_at, service_started_at, updated_by)
  VALUES (v_appt, p_salon, 'in_service', w.created_at, now(), now(), auth.uid());
  INSERT INTO appointment_checkin_events(appointment_id, salon_id, from_stage, to_stage, actor) VALUES (v_appt, p_salon, NULL, 'in_service', auth.uid());
  UPDATE walkin_queue SET status = 'seated', appointment_id = v_appt, professional_id = v_pro, seated_at = now(), skip_reason = v_skip
   WHERE id = w.id;
  RETURN jsonb_build_object('appointment_id', v_appt, 'repeated', false);
END $$;

-- Desistência (ou remoção) de quem ainda espera.
CREATE OR REPLACE FUNCTION public.walkin_leave(p_salon uuid, p_entry uuid, p_reason text DEFAULT NULL)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE w walkin_queue; v_reason text := nullif(btrim(coalesce(p_reason, '')), '');
BEGIN
  PERFORM public.walkin_assert(p_salon);
  SELECT * INTO w FROM walkin_queue WHERE id = p_entry AND salon_id = p_salon FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'entry_not_found'; END IF;
  IF w.status = 'left' THEN RETURN 'left'; END IF;
  IF w.status <> 'waiting' THEN RAISE EXCEPTION 'entry_closed'; END IF;
  IF length(v_reason) > 200 THEN RAISE EXCEPTION 'reason_too_long'; END IF;
  UPDATE walkin_queue SET status = 'left', ended_at = now(), end_reason = coalesce(v_reason, 'Desistiu') WHERE id = w.id;
  RETURN 'left';
END $$;

-- Fusão de clientes: a senha acompanha o cliente mantido.
DO $m$
DECLARE v_def text; v_new text;
BEGIN
  IF to_regprocedure('public.crm_merge_reference_map()') IS NOT NULL
     AND position('''walkin_queue''' IN pg_get_functiondef('public.crm_merge_reference_map()'::regprocedure)) = 0 THEN
    v_def := pg_get_functiondef('public.crm_merge_reference_map()'::regprocedure);
    v_new := replace(v_def, $a$('clients','merged_into','self'),$a$, $b$('clients','merged_into','self'), ('walkin_queue','client_id','move'),$b$);
    IF v_new = v_def THEN RAISE EXCEPTION 'walkin_patch_failed: crm_merge_reference_map'; END IF;
    EXECUTE v_new;
  END IF;
END $m$;

-- Permissões: leitura pela equipe do salão; escrita só pelas RPCs.
ALTER TABLE public.walkin_queue ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.walkin_queue FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.walkin_queue TO authenticated;
GRANT ALL ON public.walkin_queue TO service_role;
DROP POLICY IF EXISTS walkin_queue_read ON public.walkin_queue;
CREATE POLICY walkin_queue_read ON public.walkin_queue FOR SELECT TO authenticated USING (public.salon_staff_can_read(salon_id));

REVOKE ALL ON FUNCTION public.walkin_local_now(uuid), public.walkin_pro_ok(uuid, uuid, uuid), public.walkin_free_now(uuid, uuid, uuid),
  public.walkin_assert(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.walkin_local_now(uuid), public.walkin_pro_ok(uuid, uuid, uuid), public.walkin_free_now(uuid, uuid, uuid),
  public.walkin_assert(uuid) TO service_role;
REVOKE ALL ON FUNCTION public.walkin_add(uuid, uuid, text, uuid, uuid, text), public.walkin_list(uuid),
  public.walkin_seat(uuid, uuid, uuid, text), public.walkin_leave(uuid, uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.walkin_add(uuid, uuid, text, uuid, uuid, text), public.walkin_list(uuid),
  public.walkin_seat(uuid, uuid, uuid, text), public.walkin_leave(uuid, uuid, text) TO authenticated, service_role;

COMMIT;

-- Rollback (manual; exportar a fila antes): recriar crm_merge_reference_map sem walkin_queue;
--  DROP FUNCTION public.walkin_add, walkin_list, walkin_seat, walkin_leave, walkin_assert, walkin_free_now, walkin_pro_ok, walkin_local_now;
--  DROP TABLE public.walkin_queue. Agendamentos criados por encaixe permanecem (são agendamentos comuns, com nota "Encaixe").
