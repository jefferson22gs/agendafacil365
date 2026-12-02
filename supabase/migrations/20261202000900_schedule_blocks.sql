-- Agenda 2.0 (fatia 3): bloqueios — feriados, férias, ausências, folgas e manutenção.
-- Um bloqueio vale para o salão inteiro (professional_id e resource_id nulos), para um profissional ou para um recurso;
-- por intervalo de datas (dia inteiro) ou com faixa de horário. A grade oficial (todas as RPCs públicas) passa a
-- excluir horários bloqueados; reservas públicas/bot em horário bloqueado são recusadas pelo trigger de validação.
-- A equipe autenticada continua podendo encaixar manualmente (mesma regra de "fora da grade" de hoje).
-- Sem bloqueios cadastrados, nada muda.
BEGIN;

CREATE TABLE IF NOT EXISTS public.schedule_blocks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  salon_id uuid NOT NULL REFERENCES public.salons(id) ON DELETE CASCADE,
  professional_id uuid REFERENCES public.professionals(id) ON DELETE CASCADE,
  resource_id uuid REFERENCES public.resources(id) ON DELETE CASCADE,
  kind text NOT NULL DEFAULT 'bloqueio' CHECK (kind IN ('feriado','ferias','ausencia','folga','manutencao','bloqueio')),
  reason text CHECK (reason IS NULL OR length(reason) <= 200),
  start_date date NOT NULL,
  end_date date NOT NULL,
  -- Nulos = dia inteiro. Preenchidos = faixa diária dentro do período.
  start_time time,
  end_time time,
  created_by uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (end_date >= start_date AND end_date - start_date <= 366),
  CHECK ((start_time IS NULL) = (end_time IS NULL) AND (start_time IS NULL OR end_time > start_time)),
  CHECK (professional_id IS NULL OR resource_id IS NULL)
);
CREATE INDEX IF NOT EXISTS schedule_blocks_salon_dates ON public.schedule_blocks(salon_id, start_date, end_date);

CREATE OR REPLACE FUNCTION public.schedule_blocks_same_tenant()
RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  IF (NEW.professional_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM professionals WHERE id = NEW.professional_id AND salon_id = NEW.salon_id))
     OR (NEW.resource_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM resources WHERE id = NEW.resource_id AND salon_id = NEW.salon_id)) THEN
    RAISE EXCEPTION 'cross_tenant_block' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS schedule_blocks_same_tenant ON public.schedule_blocks;
CREATE TRIGGER schedule_blocks_same_tenant BEFORE INSERT OR UPDATE ON public.schedule_blocks FOR EACH ROW EXECUTE FUNCTION public.schedule_blocks_same_tenant();

-- Intervalo [p_start, p_end) do dia está bloqueado para o salão / profissional?
-- Profissional nulo (= "qualquer"): só bloqueios do salão inteiro contam aqui; cada profissional é checado na reserva.
CREATE OR REPLACE FUNCTION public.is_blocked(p_salon uuid, p_professional uuid, p_date date, p_start time, p_end time)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (
    SELECT 1 FROM schedule_blocks b
     WHERE b.salon_id = p_salon AND b.resource_id IS NULL
       AND p_date BETWEEN b.start_date AND b.end_date
       AND (b.professional_id IS NULL OR b.professional_id = p_professional)
       AND (b.start_time IS NULL OR (p_start < b.end_time AND p_end > b.start_time)));
$$;

CREATE OR REPLACE FUNCTION public.resource_blocked(p_resource uuid, p_date date, p_start time, p_end time)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (
    SELECT 1 FROM schedule_blocks b
     WHERE b.resource_id = p_resource AND p_date BETWEEN b.start_date AND b.end_date
       AND (b.start_time IS NULL OR (p_start < b.end_time AND p_end > b.start_time)));
$$;

-- Recurso livre também precisa não estar em manutenção (redefine a função de 20261202000700, mesma assinatura).
CREATE OR REPLACE FUNCTION public.free_resource_for(p_salon uuid, p_service uuid, p_date date, p_start time, p_end time, p_exclude_appointment uuid DEFAULT NULL)
RETURNS uuid LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT r.id FROM service_resources sr JOIN resources r ON r.id = sr.resource_id
   WHERE sr.service_id = p_service AND sr.salon_id = p_salon AND r.is_active
     AND NOT public.resource_blocked(r.id, p_date, p_start, p_end)
     AND (SELECT count(*) FROM resource_bookings b JOIN appointments a ON a.id = b.appointment_id
           WHERE b.resource_id = r.id AND b.date = p_date AND a.status IN ('pending','confirmed')
             AND (p_exclude_appointment IS NULL OR b.appointment_id <> p_exclude_appointment)
             AND p_start < b.end_time + make_interval(mins => r.buffer_minutes)
             AND p_end + make_interval(mins => r.buffer_minutes) > b.start_time) < r.capacity
   ORDER BY r.name, r.id LIMIT 1;
$$;

CREATE OR REPLACE FUNCTION public.filter_slots_by_blocks(p_salon uuid, p_professional uuid, p_date date, p_minutes int, p_slots text[])
RETURNS text[] LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT CASE WHEN p_minutes IS NULL OR NOT EXISTS (SELECT 1 FROM schedule_blocks WHERE salon_id = p_salon AND p_date BETWEEN start_date AND end_date)
    THEN p_slots
    ELSE coalesce(ARRAY(SELECT s FROM unnest(p_slots) WITH ORDINALITY u(s, o)
      WHERE NOT public.is_blocked(p_salon, p_professional, p_date, s::time, s::time + make_interval(mins => p_minutes)) ORDER BY o), ARRAY[]::text[]) END;
$$;

-- Envelopes públicos (mesmos nomes/assinaturas): bloqueios + recursos sobre a grade de profissional.
CREATE OR REPLACE FUNCTION public.get_available_time_slots(p_salon_id uuid, p_professional_id uuid, p_service_id uuid, p_date date, p_exclude_appointment_id uuid DEFAULT NULL)
RETURNS text[] LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  WITH d AS (SELECT duration_minutes m FROM services WHERE id = p_service_id AND salon_id = p_salon_id)
  SELECT public.filter_slots_by_blocks(p_salon_id, p_professional_id, p_date, (SELECT m FROM d),
    public.filter_slots_by_resource(p_salon_id, p_service_id, p_date, (SELECT m FROM d),
      public.get_available_time_slots_base(p_salon_id, p_professional_id, p_service_id, p_date, p_exclude_appointment_id),
      p_exclude_appointment_id));
$$;

CREATE OR REPLACE FUNCTION public.get_available_slots_multi(
  p_salon_id uuid, p_professional_id uuid, p_services uuid[], p_quantities int[], p_date date, p_exclude_appointment_id uuid DEFAULT NULL)
RETURNS text[] LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  WITH d AS (SELECT public.services_total_duration(p_salon_id, p_services, p_quantities) m)
  SELECT public.filter_slots_by_blocks(p_salon_id, p_professional_id, p_date, (SELECT m FROM d),
    public.multi_slots_with_resources(p_salon_id, p_services, p_date, (SELECT m FROM d),
      public.get_available_slots_multi_base(p_salon_id, p_professional_id, p_services, p_quantities, p_date, p_exclude_appointment_id),
      p_exclude_appointment_id));
$$;

-- Reserva não confiável (link/bot) em horário bloqueado: recusa no banco, mesmo se a grade estiver em cache no navegador.
CREATE OR REPLACE FUNCTION public.appointments_check_blocks()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NEW.status::text NOT IN ('pending','confirmed') OR NEW.end_time IS NULL THEN RETURN NEW; END IF;
  IF NOT (coalesce(auth.role(), 'anon') = 'anon' OR NEW.whatsapp_request_key IS NOT NULL) THEN RETURN NEW; END IF;
  IF TG_OP = 'UPDATE' AND NEW.date = OLD.date AND NEW.start_time = OLD.start_time AND NEW.end_time = OLD.end_time
     AND NEW.professional_id IS NOT DISTINCT FROM OLD.professional_id AND OLD.status::text IN ('pending','confirmed') THEN RETURN NEW; END IF;
  IF public.is_blocked(NEW.salon_id, NEW.professional_id, NEW.date, NEW.start_time, NEW.end_time) THEN RAISE EXCEPTION 'slot_blocked'; END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS appointments_check_blocks ON public.appointments;
CREATE TRIGGER appointments_check_blocks BEFORE INSERT OR UPDATE OF date, start_time, end_time, professional_id, status ON public.appointments
FOR EACH ROW EXECUTE FUNCTION public.appointments_check_blocks();

-- Permissões
ALTER TABLE public.schedule_blocks ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.schedule_blocks FROM anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.schedule_blocks TO authenticated;
GRANT ALL ON public.schedule_blocks TO service_role;
DROP POLICY IF EXISTS schedule_blocks_read ON public.schedule_blocks;
CREATE POLICY schedule_blocks_read ON public.schedule_blocks FOR SELECT TO authenticated USING (public.salon_staff_can_read(salon_id));
DROP POLICY IF EXISTS schedule_blocks_manage ON public.schedule_blocks;
CREATE POLICY schedule_blocks_manage ON public.schedule_blocks FOR ALL TO authenticated
  USING (public.tenant_can_manage(salon_id)) WITH CHECK (public.tenant_can_manage(salon_id));

REVOKE ALL ON FUNCTION public.is_blocked(uuid, uuid, date, time, time), public.resource_blocked(uuid, date, time, time),
  public.filter_slots_by_blocks(uuid, uuid, date, int, text[]), public.schedule_blocks_same_tenant(), public.appointments_check_blocks() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.is_blocked(uuid, uuid, date, time, time), public.resource_blocked(uuid, date, time, time),
  public.filter_slots_by_blocks(uuid, uuid, date, int, text[]) TO service_role;
REVOKE ALL ON FUNCTION public.get_available_time_slots(uuid, uuid, uuid, date, uuid), public.get_available_slots_multi(uuid, uuid, uuid[], int[], date, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_available_time_slots(uuid, uuid, uuid, date, uuid), public.get_available_slots_multi(uuid, uuid, uuid[], int[], date, uuid) TO anon, authenticated, service_role;

COMMIT;

-- Rollback (manual): DROP TRIGGER appointments_check_blocks ON public.appointments; recriar get_available_time_slots,
-- get_available_slots_multi e free_resource_for a partir de 20261202000700/0800; DROP FUNCTION is_blocked, resource_blocked,
-- filter_slots_by_blocks, schedule_blocks_same_tenant, appointments_check_blocks; DROP TABLE schedule_blocks.
