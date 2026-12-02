-- Recursos em agendamento com vários serviços.
-- 20261202000700 alocava só pelo appointments.service_id (1º serviço). Agora o conjunto de serviços vem de
-- appointment_items (quando houver) e cada recurso exigido por qualquer serviço é alocado para o intervalo todo.
-- A grade multi (get_available_slots_multi) também filtra por esses recursos.
BEGIN;

-- Serviços do agendamento: itens (multi) ou o service_id (legado/um serviço).
CREATE OR REPLACE FUNCTION public.appointment_service_ids(p_appointment uuid, p_fallback uuid)
RETURNS uuid[] LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT coalesce((SELECT array_agg(DISTINCT service_id) FROM appointment_items WHERE appointment_id = p_appointment), ARRAY[p_fallback]);
$$;

-- Aloca 1 recurso livre para cada serviço que exige recurso (sem repetir o mesmo recurso no mesmo agendamento).
CREATE OR REPLACE FUNCTION public.allocate_resources_for(p_appointment uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE a appointments; s uuid; v_res uuid;
BEGIN
  SELECT * INTO a FROM appointments WHERE id = p_appointment;
  IF NOT FOUND OR a.status::text NOT IN ('pending','confirmed') OR a.end_time IS NULL THEN
    DELETE FROM resource_bookings WHERE appointment_id = p_appointment; RETURN;
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('resource:' || a.salon_id::text || ':' || a.date::text, 0));
  DELETE FROM resource_bookings WHERE appointment_id = a.id;
  FOREACH s IN ARRAY public.appointment_service_ids(a.id, a.service_id) LOOP
    CONTINUE WHEN s IS NULL OR NOT public.service_requires_resource(s);
    SELECT r.id INTO v_res FROM service_resources sr JOIN resources r ON r.id = sr.resource_id
     WHERE sr.service_id = s AND sr.salon_id = a.salon_id AND r.is_active
       AND NOT EXISTS (SELECT 1 FROM resource_bookings x WHERE x.appointment_id = a.id AND x.resource_id = r.id)
       AND (SELECT count(*) FROM resource_bookings b JOIN appointments o ON o.id = b.appointment_id
             WHERE b.resource_id = r.id AND b.date = a.date AND o.status IN ('pending','confirmed') AND b.appointment_id <> a.id
               AND a.start_time < b.end_time + make_interval(mins => r.buffer_minutes)
               AND a.end_time + make_interval(mins => r.buffer_minutes) > b.start_time) < r.capacity
     ORDER BY r.name, r.id LIMIT 1;
    IF v_res IS NULL THEN RAISE EXCEPTION 'resource_unavailable'; END IF;
    INSERT INTO resource_bookings(salon_id, resource_id, appointment_id, date, start_time, end_time)
    VALUES (a.salon_id, v_res, a.id, a.date, a.start_time, a.end_time);
  END LOOP;
END $$;

-- Trigger de agendamento delega para a função (mesmas condições de disparo de 20261202000700).
CREATE OR REPLACE FUNCTION public.appointments_allocate_resource()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF TG_OP = 'UPDATE' AND NEW.date = OLD.date AND NEW.start_time = OLD.start_time AND NEW.end_time IS NOT DISTINCT FROM OLD.end_time
     AND NEW.service_id IS NOT DISTINCT FROM OLD.service_id AND NEW.status = OLD.status THEN RETURN NEW; END IF;
  IF NEW.status::text NOT IN ('pending','confirmed') THEN DELETE FROM resource_bookings WHERE appointment_id = NEW.id; RETURN NEW; END IF;
  PERFORM public.allocate_resources_for(NEW.id);
  RETURN NEW;
END $$;

-- Itens inseridos depois do agendamento (book_public_appointment): realoca com o conjunto completo.
CREATE OR REPLACE FUNCTION public.appointment_items_allocate()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  PERFORM public.allocate_resources_for(NEW.appointment_id);
  RETURN NULL;
END $$;
DROP TRIGGER IF EXISTS appointment_items_allocate ON public.appointment_items;
CREATE CONSTRAINT TRIGGER appointment_items_allocate AFTER INSERT ON public.appointment_items
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.appointment_items_allocate();

-- Grade multi com recursos: horário só se TODOS os serviços que exigem recurso tiverem um livre.
CREATE OR REPLACE FUNCTION public.multi_slots_with_resources(p_salon uuid, p_services uuid[], p_date date, p_minutes int, p_slots text[], p_exclude uuid)
RETURNS text[] LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT coalesce(ARRAY(
    SELECT s FROM unnest(p_slots) WITH ORDINALITY u(s, o)
     WHERE NOT EXISTS (
       SELECT 1 FROM unnest(p_services) sv
        WHERE public.service_requires_resource(sv)
          AND public.free_resource_for(p_salon, sv, p_date, s::time, s::time + make_interval(mins => p_minutes), p_exclude) IS NULL)
     ORDER BY o), ARRAY[]::text[]);
$$;

DO $wrap$
BEGIN
  IF to_regprocedure('public.get_available_slots_multi_base(uuid,uuid,uuid[],integer[],date,uuid)') IS NULL THEN
    ALTER FUNCTION public.get_available_slots_multi(uuid, uuid, uuid[], int[], date, uuid) RENAME TO get_available_slots_multi_base;
  END IF;
END $wrap$;

CREATE OR REPLACE FUNCTION public.get_available_slots_multi(
  p_salon_id uuid, p_professional_id uuid, p_services uuid[], p_quantities int[], p_date date, p_exclude_appointment_id uuid DEFAULT NULL)
RETURNS text[] LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT public.multi_slots_with_resources(p_salon_id, p_services, p_date,
    public.services_total_duration(p_salon_id, p_services, p_quantities),
    public.get_available_slots_multi_base(p_salon_id, p_professional_id, p_services, p_quantities, p_date, p_exclude_appointment_id),
    p_exclude_appointment_id);
$$;

REVOKE ALL ON FUNCTION public.appointment_service_ids(uuid, uuid), public.allocate_resources_for(uuid), public.appointment_items_allocate(),
  public.multi_slots_with_resources(uuid, uuid[], date, int, text[], uuid), public.get_available_slots_multi_base(uuid, uuid, uuid[], int[], date, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_available_slots_multi_base(uuid, uuid, uuid[], int[], date, uuid) TO service_role;
REVOKE ALL ON FUNCTION public.get_available_slots_multi(uuid, uuid, uuid[], int[], date, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_available_slots_multi(uuid, uuid, uuid[], int[], date, uuid) TO anon, authenticated, service_role;

COMMIT;

-- Rollback (manual): DROP TRIGGER appointment_items_allocate ON public.appointment_items;
-- DROP FUNCTION public.get_available_slots_multi(uuid,uuid,uuid[],int[],date,uuid);
-- ALTER FUNCTION public.get_available_slots_multi_base(...) RENAME TO get_available_slots_multi;
-- recriar appointments_allocate_resource de 20261202000700; DROP FUNCTION allocate_resources_for, appointment_service_ids,
-- appointment_items_allocate, multi_slots_with_resources.
