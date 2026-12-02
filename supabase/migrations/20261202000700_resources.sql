-- Agenda 2.0 (fatia 2): recursos reserváveis (sala, cadeira, box, maca, equipamento, espaço).
-- Serviço pode exigir recursos (service_resources); a grade e a reserva só aceitam horários em que um recurso exigido
-- esteja livre. Sem recursos cadastrados, nada muda (todos os salões atuais).
-- Módulo "recursos" passa a "available" (seed regenerado); escrita do painel travada pelo módulo.
BEGIN;

CREATE TABLE IF NOT EXISTS public.resources (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  salon_id uuid NOT NULL REFERENCES public.salons(id) ON DELETE CASCADE,
  name text NOT NULL CHECK (length(btrim(name)) BETWEEN 2 AND 80),
  kind text NOT NULL DEFAULT 'sala' CHECK (kind IN ('sala','cadeira','box','maca','equipamento','espaco','outro')),
  capacity int NOT NULL DEFAULT 1 CHECK (capacity BETWEEN 1 AND 500),
  -- Minutos bloqueados após cada uso (higienização/preparação).
  buffer_minutes int NOT NULL DEFAULT 0 CHECK (buffer_minutes BETWEEN 0 AND 240),
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (salon_id, name)
);

-- Serviço exige UM recurso de um dos tipos/itens listados (qualquer um livre serve).
CREATE TABLE IF NOT EXISTS public.service_resources (
  service_id uuid NOT NULL REFERENCES public.services(id) ON DELETE CASCADE,
  resource_id uuid NOT NULL REFERENCES public.resources(id) ON DELETE CASCADE,
  salon_id uuid NOT NULL REFERENCES public.salons(id) ON DELETE CASCADE,
  PRIMARY KEY (service_id, resource_id)
);

-- Ocupação de recurso por agendamento. Um agendamento usa no máximo um recurso por exigência.
CREATE TABLE IF NOT EXISTS public.resource_bookings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  salon_id uuid NOT NULL REFERENCES public.salons(id) ON DELETE CASCADE,
  resource_id uuid NOT NULL REFERENCES public.resources(id) ON DELETE CASCADE,
  appointment_id uuid NOT NULL REFERENCES public.appointments(id) ON DELETE CASCADE,
  date date NOT NULL,
  start_time time NOT NULL,
  end_time time NOT NULL CHECK (end_time > start_time),
  UNIQUE (appointment_id, resource_id)
);
CREATE INDEX IF NOT EXISTS resource_bookings_day ON public.resource_bookings(salon_id, resource_id, date);

-- Tudo do mesmo salão.
CREATE OR REPLACE FUNCTION public.resources_same_tenant()
RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  IF TG_TABLE_NAME = 'service_resources' THEN
    IF NOT EXISTS (SELECT 1 FROM services WHERE id = NEW.service_id AND salon_id = NEW.salon_id)
       OR NOT EXISTS (SELECT 1 FROM resources WHERE id = NEW.resource_id AND salon_id = NEW.salon_id) THEN
      RAISE EXCEPTION 'cross_tenant_resource' USING ERRCODE = '42501';
    END IF;
  ELSE
    IF NOT EXISTS (SELECT 1 FROM appointments WHERE id = NEW.appointment_id AND salon_id = NEW.salon_id)
       OR NOT EXISTS (SELECT 1 FROM resources WHERE id = NEW.resource_id AND salon_id = NEW.salon_id) THEN
      RAISE EXCEPTION 'cross_tenant_resource' USING ERRCODE = '42501';
    END IF;
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS service_resources_same_tenant ON public.service_resources;
CREATE TRIGGER service_resources_same_tenant BEFORE INSERT OR UPDATE ON public.service_resources FOR EACH ROW EXECUTE FUNCTION public.resources_same_tenant();
DROP TRIGGER IF EXISTS resource_bookings_same_tenant ON public.resource_bookings;
CREATE TRIGGER resource_bookings_same_tenant BEFORE INSERT OR UPDATE ON public.resource_bookings FOR EACH ROW EXECUTE FUNCTION public.resources_same_tenant();

-- Recurso livre para o serviço no intervalo (considera buffer do recurso e reservas pending/confirmed).
-- Retorna NULL se o serviço não exige recurso; o id de um recurso livre; ou erro lógico via NULL + exists.
CREATE OR REPLACE FUNCTION public.free_resource_for(p_salon uuid, p_service uuid, p_date date, p_start time, p_end time, p_exclude_appointment uuid DEFAULT NULL)
RETURNS uuid LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT r.id FROM service_resources sr JOIN resources r ON r.id = sr.resource_id
   WHERE sr.service_id = p_service AND sr.salon_id = p_salon AND r.is_active
     AND (SELECT count(*) FROM resource_bookings b JOIN appointments a ON a.id = b.appointment_id
           WHERE b.resource_id = r.id AND b.date = p_date AND a.status IN ('pending','confirmed')
             AND (p_exclude_appointment IS NULL OR b.appointment_id <> p_exclude_appointment)
             AND p_start < b.end_time + make_interval(mins => r.buffer_minutes)
             AND p_end + make_interval(mins => r.buffer_minutes) > b.start_time) < r.capacity
   ORDER BY r.name, r.id LIMIT 1;
$$;

CREATE OR REPLACE FUNCTION public.service_requires_resource(p_service uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (SELECT 1 FROM service_resources sr JOIN resources r ON r.id = sr.resource_id WHERE sr.service_id = p_service AND r.is_active);
$$;

-- Ao criar/remarcar/reativar agendamento de serviço que exige recurso: aloca um recurso livre (ou recusa).
-- Cancelar/concluir libera naturalmente (só pending/confirmed ocupam). Roda AFTER, dentro da mesma transação.
CREATE OR REPLACE FUNCTION public.appointments_allocate_resource()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_res uuid;
BEGIN
  IF NEW.status::text NOT IN ('pending','confirmed') OR NEW.service_id IS NULL OR NEW.end_time IS NULL THEN RETURN NEW; END IF;
  IF TG_OP = 'UPDATE' AND NEW.date = OLD.date AND NEW.start_time = OLD.start_time AND NEW.end_time = OLD.end_time
     AND NEW.service_id IS NOT DISTINCT FROM OLD.service_id AND OLD.status::text IN ('pending','confirmed') THEN RETURN NEW; END IF;
  IF NOT public.service_requires_resource(NEW.service_id) THEN RETURN NEW; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('resource:' || NEW.salon_id::text || ':' || NEW.date::text, 0));
  DELETE FROM resource_bookings WHERE appointment_id = NEW.id;
  v_res := public.free_resource_for(NEW.salon_id, NEW.service_id, NEW.date, NEW.start_time, NEW.end_time, NEW.id);
  IF v_res IS NULL THEN RAISE EXCEPTION 'resource_unavailable'; END IF;
  INSERT INTO resource_bookings(salon_id, resource_id, appointment_id, date, start_time, end_time)
  VALUES (NEW.salon_id, v_res, NEW.id, NEW.date, NEW.start_time, NEW.end_time);
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS appointments_allocate_resource ON public.appointments;
CREATE TRIGGER appointments_allocate_resource AFTER INSERT OR UPDATE OF date, start_time, end_time, service_id, status ON public.appointments
FOR EACH ROW EXECUTE FUNCTION public.appointments_allocate_resource();

-- Grade: filtra os horários da grade de profissional pelos recursos exigidos (um serviço).
CREATE OR REPLACE FUNCTION public.filter_slots_by_resource(p_salon uuid, p_service uuid, p_date date, p_minutes int, p_slots text[], p_exclude uuid DEFAULT NULL)
RETURNS text[] LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT CASE WHEN NOT public.service_requires_resource(p_service) THEN p_slots ELSE coalesce(ARRAY(
    SELECT s FROM unnest(p_slots) WITH ORDINALITY u(s, o)
     WHERE public.free_resource_for(p_salon, p_service, p_date, s::time, s::time + make_interval(mins => p_minutes), p_exclude) IS NOT NULL
     ORDER BY o), ARRAY[]::text[]) END;
$$;

-- Permissões ---------------------------------------------------------------------------------------------------
ALTER TABLE public.resources ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.service_resources ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.resource_bookings ENABLE ROW LEVEL SECURITY;
-- tenant_has_module em política: o papel que grava precisa poder executá-la (idempotente com 20261202000600).
GRANT EXECUTE ON FUNCTION public.tenant_has_module(uuid, text) TO authenticated;
REVOKE ALL ON public.resources, public.service_resources, public.resource_bookings FROM anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.resources, public.service_resources TO authenticated;
GRANT SELECT ON public.resource_bookings TO authenticated;
GRANT ALL ON public.resources, public.service_resources, public.resource_bookings TO service_role;

DROP POLICY IF EXISTS resources_staff_read ON public.resources;
CREATE POLICY resources_staff_read ON public.resources FOR SELECT TO authenticated USING (public.salon_staff_can_read(salon_id));
DROP POLICY IF EXISTS resources_manage ON public.resources;
CREATE POLICY resources_manage ON public.resources FOR ALL TO authenticated
  USING (public.tenant_can_manage(salon_id)) WITH CHECK (public.tenant_can_manage(salon_id) AND public.tenant_has_module(salon_id, 'recursos'));
DROP POLICY IF EXISTS service_resources_read ON public.service_resources;
CREATE POLICY service_resources_read ON public.service_resources FOR SELECT TO authenticated USING (public.salon_staff_can_read(salon_id));
DROP POLICY IF EXISTS service_resources_manage ON public.service_resources;
CREATE POLICY service_resources_manage ON public.service_resources FOR ALL TO authenticated
  USING (public.tenant_can_manage(salon_id)) WITH CHECK (public.tenant_can_manage(salon_id) AND public.tenant_has_module(salon_id, 'recursos'));
DROP POLICY IF EXISTS resource_bookings_read ON public.resource_bookings;
CREATE POLICY resource_bookings_read ON public.resource_bookings FOR SELECT TO authenticated USING (public.salon_staff_can_read(salon_id));

REVOKE ALL ON FUNCTION public.free_resource_for(uuid, uuid, date, time, time, uuid), public.service_requires_resource(uuid),
  public.appointments_allocate_resource(), public.resources_same_tenant(), public.filter_slots_by_resource(uuid, uuid, date, int, text[], uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.free_resource_for(uuid, uuid, date, time, time, uuid), public.service_requires_resource(uuid),
  public.filter_slots_by_resource(uuid, uuid, date, int, text[], uuid) TO service_role;

COMMIT;

-- Rollback (manual): DROP TRIGGER appointments_allocate_resource ON public.appointments;
-- DROP FUNCTION filter_slots_by_resource, appointments_allocate_resource, service_requires_resource, free_resource_for, resources_same_tenant;
-- DROP TABLE resource_bookings, service_resources, resources;

-- Grade com recursos (parte 2): as funções públicas passam a filtrar pelos recursos exigidos.
-- get_available_time_slots é renomeada para _base (mesmo corpo vigente) e a função pública vira um envelope.
-- Mesmo nome/assinatura/retorno: todos os chamadores (link, WhatsApp, trigger) passam a respeitar recursos.
BEGIN;
DO $wrap$
BEGIN
  IF to_regprocedure('public.get_available_time_slots_base(uuid,uuid,uuid,date,uuid)') IS NULL THEN
    ALTER FUNCTION public.get_available_time_slots(uuid, uuid, uuid, date, uuid) RENAME TO get_available_time_slots_base;
  END IF;
END $wrap$;

CREATE OR REPLACE FUNCTION public.get_available_time_slots(p_salon_id uuid, p_professional_id uuid, p_service_id uuid, p_date date, p_exclude_appointment_id uuid DEFAULT NULL)
RETURNS text[] LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT public.filter_slots_by_resource(p_salon_id, p_service_id, p_date,
    (SELECT duration_minutes FROM services WHERE id = p_service_id AND salon_id = p_salon_id),
    public.get_available_time_slots_base(p_salon_id, p_professional_id, p_service_id, p_date, p_exclude_appointment_id),
    p_exclude_appointment_id);
$$;
REVOKE ALL ON FUNCTION public.get_available_time_slots_base(uuid, uuid, uuid, date, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_available_time_slots_base(uuid, uuid, uuid, date, uuid) TO service_role;
REVOKE ALL ON FUNCTION public.get_available_time_slots(uuid, uuid, uuid, date, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_available_time_slots(uuid, uuid, uuid, date, uuid) TO anon, authenticated, service_role;
COMMIT;
-- Rollback parte 2: DROP FUNCTION public.get_available_time_slots(uuid,uuid,uuid,date,uuid);
-- ALTER FUNCTION public.get_available_time_slots_base(uuid,uuid,uuid,date,uuid) RENAME TO get_available_time_slots;
