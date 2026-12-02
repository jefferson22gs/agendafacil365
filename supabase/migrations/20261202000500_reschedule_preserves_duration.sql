-- Remarcação pelo link (/appointment/:token) e grade da tela de remarcação.
-- Antes (20260304): reschedule_appointment_by_token recalculava end_time só pelo 1º serviço (encurtava agendamentos com
-- vários serviços), não validava a grade ("simplificado") e can_modify_appointment comparava a data no fuso do servidor
-- (UTC), não no do salão. A tela pedia a grade de um serviço só.
-- Agora: mantém a duração real do agendamento (end_time - start_time), exige horário na grade oficial (com o próprio
-- agendamento excluído), compara as 24 h no fuso do salão e expõe a grade por token. Mesmo contrato JSON de retorno.
-- O UPDATE é único: o horário antigo só é liberado se o novo passar pelo trigger de conflito (whatsapp_validate_appointment).
BEGIN;

CREATE OR REPLACE FUNCTION public.can_modify_appointment(p_appointment_id uuid)
RETURNS boolean LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE a appointments; v_tz text;
BEGIN
  SELECT * INTO a FROM appointments WHERE id = p_appointment_id;
  IF NOT FOUND OR a.status::text IN ('cancelled','completed','no_show') OR a.can_be_modified = false THEN RETURN false; END IF;
  SELECT coalesce(timezone, 'America/Sao_Paulo') INTO v_tz FROM salons WHERE id = a.salon_id;
  RETURN ((a.date + a.start_time) AT TIME ZONE v_tz) - now() >= interval '24 hours';
END $$;

-- Grade de remarcação pelo token: duração real do agendamento, mesmo profissional, sem o próprio horário.
CREATE OR REPLACE FUNCTION public.reschedule_slots_by_token(p_token text, p_date date)
RETURNS text[] LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE a appointments; v_minutes int; v_services uuid[]; v_qty int[];
BEGIN
  IF p_token IS NULL OR length(p_token) < 16 THEN RETURN ARRAY[]::text[]; END IF;
  SELECT * INTO a FROM appointments WHERE cancellation_token = p_token;
  IF NOT FOUND OR NOT public.can_modify_appointment(a.id) THEN RETURN ARRAY[]::text[]; END IF;
  SELECT array_agg(service_id ORDER BY position), array_agg(quantity::int ORDER BY position) INTO v_services, v_qty
    FROM appointment_items WHERE appointment_id = a.id;
  IF v_services IS NULL THEN
    RETURN public.get_available_time_slots(a.salon_id, a.professional_id, a.service_id, p_date, a.id);
  END IF;
  RETURN public.get_available_slots_multi(a.salon_id, a.professional_id, v_services, v_qty, p_date, a.id);
END $$;

CREATE OR REPLACE FUNCTION public.reschedule_appointment_by_token(p_token text, p_new_date date, p_new_time time)
RETURNS json LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE a appointments; v_minutes int;
BEGIN
  SELECT * INTO a FROM appointments WHERE cancellation_token = p_token FOR UPDATE;
  IF NOT FOUND THEN RETURN json_build_object('success', false, 'error', 'Token inválido', 'message', 'Link inválido.'); END IF;
  IF NOT public.can_modify_appointment(a.id) THEN
    RETURN json_build_object('success', false, 'error', 'Agendamento não pode ser alterado',
      'message', 'Este agendamento não pode mais ser alterado pelo link (é preciso pelo menos 24 horas de antecedência).');
  END IF;
  IF NOT (to_char(p_new_time, 'HH24:MI') = ANY (public.reschedule_slots_by_token(p_token, p_new_date))) THEN
    RETURN json_build_object('success', false, 'error', 'Horário indisponível', 'message', 'Esse horário não está mais disponível. Escolha outro.');
  END IF;
  v_minutes := greatest(1, (extract(epoch FROM (a.end_time - a.start_time)) / 60)::int);

  -- A grade já foi conferida acima; o trigger (anônimo) repetiria a checagem de 1 serviço, por isso a flag de reserva múltipla.
  PERFORM set_config('agenda.multi_booking', 'on', true);
  UPDATE appointments SET date = p_new_date, start_time = p_new_time, end_time = p_new_time + make_interval(mins => v_minutes),
    modified_at = now(), updated_at = now(),
    notes = coalesce(notes || E'\n\n', '') || 'Reagendado pelo cliente de ' || to_char(a.date, 'DD/MM/YYYY') || ' ' || to_char(a.start_time, 'HH24:MI')
      || ' para ' || to_char(p_new_date, 'DD/MM/YYYY') || ' ' || to_char(p_new_time, 'HH24:MI')
  WHERE id = a.id;
  PERFORM set_config('agenda.multi_booking', 'off', true);

  INSERT INTO notifications (salon_id, appointment_id, type, channel, title, message, status)
  VALUES (a.salon_id, a.id, 'appointment_rescheduled', 'push', '🔄 Agendamento Alterado',
    coalesce(a.client_name, 'Cliente') || ' alterou o agendamento para ' || to_char(p_new_date, 'DD/MM') || ' às ' || to_char(p_new_time, 'HH24:MI'), 'pending');
  RETURN json_build_object('success', true, 'message', 'Agendamento alterado com sucesso');
END $$;

REVOKE ALL ON FUNCTION public.can_modify_appointment(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.can_modify_appointment(uuid) TO anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.reschedule_slots_by_token(text, date), public.reschedule_appointment_by_token(text, date, time) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.reschedule_slots_by_token(text, date), public.reschedule_appointment_by_token(text, date, time) TO anon, authenticated, service_role;

COMMIT;

-- Rollback (manual): recriar can_modify_appointment e reschedule_appointment_by_token de 20260304_appointment_modification_system.sql;
-- DROP FUNCTION public.reschedule_slots_by_token(text, date);
