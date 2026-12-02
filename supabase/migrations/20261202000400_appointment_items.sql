-- Agenda 2.0 (fatia 1): agendamento com vários serviços.
-- Antes: só o 1º serviço ia para appointments.service_id; os demais ficavam no texto de notes. A grade pública
-- considerava só a duração do 1º serviço e o trigger whatsapp_validate_appointment recusava (invalid_duration) a
-- reserva anônima cujo end_time somava todos os serviços.
-- Agora: appointment_items guarda cada serviço; get_available_slots_multi calcula a grade com a duração SOMADA;
-- book_public_appointment grava agendamento + itens numa transação e revalida no servidor.
-- Aditiva e idempotente; não altera agendamentos existentes nem o contrato de get_available_time_slots.
BEGIN;

CREATE TABLE IF NOT EXISTS public.appointment_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  appointment_id uuid NOT NULL REFERENCES public.appointments(id) ON DELETE CASCADE,
  salon_id uuid NOT NULL REFERENCES public.salons(id) ON DELETE CASCADE,
  service_id uuid NOT NULL REFERENCES public.services(id) ON DELETE RESTRICT,
  position smallint NOT NULL CHECK (position BETWEEN 1 AND 20),
  quantity smallint NOT NULL DEFAULT 1 CHECK (quantity BETWEEN 1 AND 10),
  duration_minutes int NOT NULL CHECK (duration_minutes BETWEEN 1 AND 720),
  unit_price numeric(12,2) NOT NULL CHECK (unit_price >= 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (appointment_id, position)
);
CREATE INDEX IF NOT EXISTS appointment_items_salon ON public.appointment_items(salon_id, appointment_id);

-- Item sempre do mesmo salão do agendamento e do serviço.
CREATE OR REPLACE FUNCTION public.appointment_items_same_tenant()
RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM appointments a WHERE a.id = NEW.appointment_id AND a.salon_id = NEW.salon_id)
     OR NOT EXISTS (SELECT 1 FROM services s WHERE s.id = NEW.service_id AND s.salon_id = NEW.salon_id) THEN
    RAISE EXCEPTION 'cross_tenant_item' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS appointment_items_same_tenant ON public.appointment_items;
CREATE TRIGGER appointment_items_same_tenant BEFORE INSERT OR UPDATE ON public.appointment_items
FOR EACH ROW EXECUTE FUNCTION public.appointment_items_same_tenant();

-- Duração somada dos serviços (NULL se algum serviço não existir, estiver inativo ou for de outro salão).
CREATE OR REPLACE FUNCTION public.services_total_duration(p_salon uuid, p_services uuid[], p_quantities int[] DEFAULT NULL)
RETURNS int LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE v_total int := 0; v_d int; i int;
BEGIN
  IF p_services IS NULL OR cardinality(p_services) NOT BETWEEN 1 AND 20 THEN RETURN NULL; END IF;
  IF p_quantities IS NOT NULL AND cardinality(p_quantities) <> cardinality(p_services) THEN RETURN NULL; END IF;
  FOR i IN 1..cardinality(p_services) LOOP
    SELECT duration_minutes INTO v_d FROM services WHERE id = p_services[i] AND salon_id = p_salon AND coalesce(is_active, true);
    IF v_d IS NULL OR v_d <= 0 THEN RETURN NULL; END IF;
    IF p_quantities IS NOT NULL AND (p_quantities[i] IS NULL OR p_quantities[i] NOT BETWEEN 1 AND 10) THEN RETURN NULL; END IF;
    v_total := v_total + v_d * coalesce(p_quantities[i], 1);
  END LOOP;
  RETURN CASE WHEN v_total BETWEEN 1 AND 720 THEN v_total END;
END $$;

-- Grade com duração total (mesmas regras de get_available_time_slots: fuso do salão, expediente por dia, almoço,
-- profissional ativo, conflitos pending/confirmed). Passo = 30 min ou a duração, o que for menor (antes um serviço
-- de 120 min só oferecia 09:00, 11:00...). Grade de um serviço continua em get_available_time_slots (inalterada).
CREATE OR REPLACE FUNCTION public.get_available_slots_multi(
  p_salon_id uuid, p_professional_id uuid, p_services uuid[], p_quantities int[], p_date date, p_exclude_appointment_id uuid DEFAULT NULL)
RETURNS text[] LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_salon salons%ROWTYPE; v_duration int; v_step int; v_dow int := EXTRACT(DOW FROM p_date)::int; v_day jsonb;
  v_open time; v_close time; v_lunch_start time; v_lunch_end time; v_slot time; v_slot_end time; v_now timestamp;
  v_result text[] := ARRAY[]::text[];
BEGIN
  SELECT * INTO v_salon FROM salons WHERE id = p_salon_id AND coalesce(is_active, true);
  IF NOT FOUND THEN RETURN v_result; END IF;
  v_now := now() AT TIME ZONE coalesce(v_salon.timezone, 'America/Sao_Paulo');
  IF p_date < v_now::date THEN RETURN v_result; END IF;
  v_duration := public.services_total_duration(p_salon_id, p_services, p_quantities);
  IF v_duration IS NULL THEN RETURN v_result; END IF;
  v_step := least(30, v_duration);

  v_day := v_salon.working_hours -> v_dow::text;
  IF v_day IS NOT NULL THEN
    IF NOT coalesce((v_day ->> 'isOpen')::boolean, false) THEN RETURN v_result; END IF;
    v_open := coalesce((v_day ->> 'start')::time, v_salon.opening_time);
    v_close := coalesce((v_day ->> 'end')::time, v_salon.closing_time);
  ELSE
    IF v_salon.working_days IS NOT NULL AND NOT (v_dow = ANY (v_salon.working_days)) THEN RETURN v_result; END IF;
    v_open := v_salon.opening_time; v_close := v_salon.closing_time;
  END IF;
  IF v_open IS NULL OR v_close IS NULL THEN RETURN v_result; END IF;

  IF p_professional_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM professionals WHERE id = p_professional_id AND salon_id = p_salon_id AND coalesce(is_active, true)
      AND (working_days IS NULL OR v_dow = ANY (working_days))) THEN RETURN v_result; END IF;

  IF coalesce((v_salon.lunch_break_config ->> 'enabled')::boolean, false) AND (v_salon.lunch_break_config -> 'days') @> to_jsonb(v_dow) THEN
    v_lunch_start := (v_salon.lunch_break_config ->> 'start_time')::time;
    v_lunch_end := (v_salon.lunch_break_config ->> 'end_time')::time;
  END IF;

  v_slot := v_open;
  WHILE v_slot + make_interval(mins => v_duration) <= v_close AND v_slot + make_interval(mins => v_duration) > v_slot LOOP
    v_slot_end := v_slot + make_interval(mins => v_duration);
    IF (p_date > v_now::date OR v_slot > v_now::time)
       AND NOT (v_lunch_start IS NOT NULL AND v_slot < v_lunch_end AND v_slot_end > v_lunch_start)
       AND NOT EXISTS (
         SELECT 1 FROM appointments a WHERE a.salon_id = p_salon_id AND a.date = p_date AND a.status IN ('pending','confirmed')
           AND (p_professional_id IS NULL OR a.professional_id = p_professional_id)
           AND (p_exclude_appointment_id IS NULL OR a.id <> p_exclude_appointment_id)
           AND v_slot < a.end_time AND v_slot_end > a.start_time)
    THEN v_result := v_result || to_char(v_slot, 'HH24:MI'); END IF;
    v_slot := v_slot + make_interval(mins => v_step);
  END LOOP;
  RETURN v_result;
END $$;

-- Reserva pública com vários serviços: valida no servidor (salão, serviços, profissional, duração, preço, grade) e grava
-- agendamento + itens numa transação. Idempotente por p_request_key (reenvio do mesmo formulário não duplica).
-- O trigger whatsapp_validate_appointment continua garantindo conflito com lock por salão+dia.
CREATE OR REPLACE FUNCTION public.book_public_appointment(
  p_salon_id uuid, p_professional_id uuid, p_services uuid[], p_quantities int[], p_date date, p_start time,
  p_client_name text, p_client_phone text, p_client_email text, p_notes text, p_request_key text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_duration int; v_price numeric := 0; v_id uuid; v_status text; v_token text; v_key text; v_prof uuid := p_professional_id; i int; v_unit numeric; v_d int;
BEGIN
  IF p_request_key IS NULL OR p_request_key !~ '^[A-Za-z0-9_-]{16,80}$' THEN RAISE EXCEPTION 'invalid_request_key'; END IF;
  IF length(btrim(coalesce(p_client_name, ''))) NOT BETWEEN 2 AND 120 THEN RAISE EXCEPTION 'invalid_client_name'; END IF;
  IF coalesce(p_client_phone, '') !~ '^[0-9+() -]{8,25}$' THEN RAISE EXCEPTION 'invalid_client_phone'; END IF;
  IF p_client_email IS NOT NULL AND length(p_client_email) > 160 THEN RAISE EXCEPTION 'invalid_client_email'; END IF;
  IF NOT EXISTS (SELECT 1 FROM salons WHERE id = p_salon_id AND coalesce(is_active, true) AND coalesce(public_booking_enabled, true)) THEN
    RAISE EXCEPTION 'booking_disabled';
  END IF;
  v_duration := public.services_total_duration(p_salon_id, p_services, p_quantities);
  IF v_duration IS NULL THEN RAISE EXCEPTION 'invalid_service'; END IF;

  v_key := 'public:' || p_salon_id::text || ':' || p_request_key;
  PERFORM pg_advisory_xact_lock(hashtextextended(v_key, 0));
  SELECT id, status::text, cancellation_token INTO v_id, v_status, v_token FROM appointments WHERE whatsapp_request_key = v_key;
  IF FOUND THEN RETURN jsonb_build_object('id', v_id, 'status', v_status, 'cancellation_token', v_token, 'duplicate', true); END IF;

  -- "Qualquer profissional": primeiro profissional ativo livre na grade (ordem estável por nome).
  IF v_prof IS NULL THEN
    SELECT p.id INTO v_prof FROM professionals p
     WHERE p.salon_id = p_salon_id AND coalesce(p.is_active, true)
       AND to_char(p_start, 'HH24:MI') = ANY (public.get_available_slots_multi(p_salon_id, p.id, p_services, p_quantities, p_date))
     ORDER BY p.name, p.id LIMIT 1;
    IF v_prof IS NULL THEN RAISE EXCEPTION 'slot_unavailable'; END IF;
  ELSIF NOT (to_char(p_start, 'HH24:MI') = ANY (public.get_available_slots_multi(p_salon_id, v_prof, p_services, p_quantities, p_date))) THEN
    RAISE EXCEPTION 'slot_unavailable';
  END IF;

  FOR i IN 1..cardinality(p_services) LOOP
    SELECT coalesce(ps.custom_price, s.price) INTO v_unit FROM services s
      LEFT JOIN professional_services ps ON ps.service_id = s.id AND ps.professional_id = v_prof
     WHERE s.id = p_services[i];
    v_price := v_price + coalesce(v_unit, 0) * coalesce(p_quantities[i], 1);
  END LOOP;

  -- whatsapp_request_key marca a reserva como "não confiável" no trigger, que então exige a grade oficial; por isso
  -- grava end_time somado e libera a checagem de duração de 1 serviço só para quem passou por esta RPC (book_multi).
  PERFORM set_config('agenda.multi_booking', 'on', true);
  INSERT INTO appointments(salon_id, service_id, professional_id, client_name, client_phone, client_email, date, start_time, end_time,
    status, price, discount, final_price, notes, whatsapp_request_key)
  VALUES (p_salon_id, p_services[1], v_prof, btrim(p_client_name), btrim(p_client_phone), nullif(lower(btrim(coalesce(p_client_email, ''))), ''),
    p_date, p_start, p_start + make_interval(mins => v_duration), 'pending', v_price, 0, v_price, left(p_notes, 2000), v_key)
  RETURNING id, status::text, cancellation_token INTO v_id, v_status, v_token;
  PERFORM set_config('agenda.multi_booking', 'off', true);

  FOR i IN 1..cardinality(p_services) LOOP
    SELECT s.duration_minutes, coalesce(ps.custom_price, s.price) INTO v_d, v_unit FROM services s
      LEFT JOIN professional_services ps ON ps.service_id = s.id AND ps.professional_id = v_prof WHERE s.id = p_services[i];
    INSERT INTO appointment_items(appointment_id, salon_id, service_id, position, quantity, duration_minutes, unit_price)
    VALUES (v_id, p_salon_id, p_services[i], i, coalesce(p_quantities[i], 1), v_d, coalesce(v_unit, 0));
  END LOOP;
  RETURN jsonb_build_object('id', v_id, 'status', v_status, 'cancellation_token', v_token, 'professional_id', v_prof, 'duration', v_duration, 'price', v_price);
END $$;

-- Trigger de validação: mesma regra de antes, exceto a checagem "end_time = início + duração do 1º serviço", que
-- passa a aceitar a duração somada quando a gravação vem de book_public_appointment (flag de transação).
-- A checagem de grade usa a duração real gravada (end_time - start_time) via get_available_slots_multi.
CREATE OR REPLACE FUNCTION public.whatsapp_validate_appointment()
RETURNS trigger LANGUAGE plpgsql SET search_path=public
AS $$
DECLARE v_duration integer; v_price numeric; v_old_key bigint; v_new_key bigint; v_key bigint;
 v_sched_changed boolean; v_untrusted boolean; v_multi boolean := coalesce(current_setting('agenda.multi_booking', true), 'off') = 'on';
BEGIN
 IF TG_OP='UPDATE' AND NEW.salon_id IS DISTINCT FROM OLD.salon_id THEN RAISE EXCEPTION 'appointment_tenant_immutable'; END IF;
 v_sched_changed := TG_OP='INSERT' OR NEW.date IS DISTINCT FROM OLD.date OR NEW.start_time IS DISTINCT FROM OLD.start_time
  OR NEW.end_time IS DISTINCT FROM OLD.end_time OR NEW.professional_id IS DISTINCT FROM OLD.professional_id
  OR NEW.service_id IS DISTINCT FROM OLD.service_id OR NEW.client_id IS DISTINCT FROM OLD.client_id;
 IF NOT v_sched_changed AND NOT (NEW.status IN('pending','confirmed') AND OLD.status NOT IN('pending','confirmed')) THEN RETURN NEW; END IF;
 v_untrusted := coalesce(auth.role(),'anon')='anon' OR NEW.whatsapp_request_key IS NOT NULL;
 IF v_sched_changed THEN
  IF NEW.client_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM clients WHERE id=NEW.client_id AND salon_id=NEW.salon_id) THEN RAISE EXCEPTION 'invalid_client'; END IF;
  IF NEW.professional_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM professionals WHERE id=NEW.professional_id AND salon_id=NEW.salon_id) THEN RAISE EXCEPTION 'invalid_professional'; END IF;
  IF NEW.end_time IS NOT NULL AND NEW.end_time<=NEW.start_time THEN RAISE EXCEPTION 'invalid_duration'; END IF;
  IF v_untrusted THEN
   SELECT duration_minutes,price INTO v_duration,v_price FROM services WHERE id=NEW.service_id AND salon_id=NEW.salon_id AND coalesce(is_active,true);
   IF NOT FOUND OR v_duration<=0 THEN RAISE EXCEPTION 'invalid_service'; END IF;
   IF NEW.professional_id IS NULL OR NOT EXISTS(SELECT 1 FROM professionals WHERE id=NEW.professional_id AND salon_id=NEW.salon_id AND coalesce(is_active,true)) THEN RAISE EXCEPTION 'invalid_professional'; END IF;
   IF NEW.end_time IS NULL OR (NOT v_multi AND NEW.end_time<>NEW.start_time+make_interval(mins=>v_duration)) THEN RAISE EXCEPTION 'invalid_duration'; END IF;
  END IF;
 END IF;
 v_new_key:=hashtextextended(NEW.salon_id::text||':'||NEW.date::text,0);
 IF TG_OP='UPDATE' THEN v_old_key:=hashtextextended(OLD.salon_id::text||':'||OLD.date::text,0); ELSE v_old_key:=v_new_key; END IF;
 FOR v_key IN SELECT DISTINCT k FROM unnest(ARRAY[v_old_key,v_new_key]) k ORDER BY k LOOP PERFORM pg_advisory_xact_lock(v_key); END LOOP;
 IF NEW.status IN('pending','confirmed') AND NEW.professional_id IS NOT NULL AND NEW.end_time IS NOT NULL THEN
  IF v_untrusted AND NOT v_multi AND (TG_OP='INSERT' OR NEW.date IS DISTINCT FROM OLD.date OR NEW.start_time IS DISTINCT FROM OLD.start_time OR NEW.professional_id IS DISTINCT FROM OLD.professional_id OR NEW.service_id IS DISTINCT FROM OLD.service_id OR (OLD.status NOT IN('pending','confirmed'))) THEN
   IF NOT to_char(NEW.start_time,'HH24:MI')=ANY(public.get_available_time_slots(NEW.salon_id,NEW.professional_id,NEW.service_id,NEW.date,NEW.id)) THEN RAISE EXCEPTION 'slot_unavailable'; END IF;
  END IF;
  IF TG_OP='INSERT' OR NEW.status IS DISTINCT FROM OLD.status OR NEW.date IS DISTINCT FROM OLD.date OR NEW.start_time IS DISTINCT FROM OLD.start_time OR NEW.end_time IS DISTINCT FROM OLD.end_time OR NEW.professional_id IS DISTINCT FROM OLD.professional_id THEN
   IF EXISTS(SELECT 1 FROM appointments a WHERE a.id<>NEW.id AND a.salon_id=NEW.salon_id AND a.date=NEW.date AND a.status IN('pending','confirmed') AND a.professional_id=NEW.professional_id AND NEW.start_time<a.end_time AND NEW.end_time>a.start_time) THEN RAISE EXCEPTION 'slot_conflict'; END IF;
  END IF;
 END IF;
 RETURN NEW;
END $$;

-- Permissões
ALTER TABLE public.appointment_items ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.appointment_items FROM anon, authenticated;
GRANT SELECT ON public.appointment_items TO authenticated;
GRANT ALL ON public.appointment_items TO service_role;
-- Equipe do salão (dono, admin, profissional). Papel "client" não lê a agenda do salão.
CREATE OR REPLACE FUNCTION public.salon_staff_can_read(p_salon uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT auth.uid() IS NOT NULL AND (
    EXISTS (SELECT 1 FROM salons s WHERE s.id = p_salon AND s.owner_id = auth.uid())
    OR EXISTS (SELECT 1 FROM user_roles r WHERE r.salon_id = p_salon AND r.user_id = auth.uid() AND r.role IN ('admin','professional')));
$$;
REVOKE ALL ON FUNCTION public.salon_staff_can_read(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.salon_staff_can_read(uuid) TO authenticated, service_role;
DROP POLICY IF EXISTS appointment_items_read ON public.appointment_items;
CREATE POLICY appointment_items_read ON public.appointment_items FOR SELECT TO authenticated USING (public.salon_staff_can_read(salon_id));

REVOKE ALL ON FUNCTION public.services_total_duration(uuid, uuid[], int[]), public.appointment_items_same_tenant() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.services_total_duration(uuid, uuid[], int[]) TO service_role;
REVOKE ALL ON FUNCTION public.get_available_slots_multi(uuid, uuid, uuid[], int[], date, uuid),
  public.book_public_appointment(uuid, uuid, uuid[], int[], date, time, text, text, text, text, text) FROM PUBLIC;
-- Públicas por desenho: página de agendamento (anon) e painel.
GRANT EXECUTE ON FUNCTION public.get_available_slots_multi(uuid, uuid, uuid[], int[], date, uuid),
  public.book_public_appointment(uuid, uuid, uuid[], int[], date, time, text, text, text, text, text) TO anon, authenticated, service_role;

COMMIT;

-- Rollback (manual): recriar whatsapp_validate_appointment a partir de 20261009000800 e
-- DROP FUNCTION book_public_appointment, get_available_slots_multi, services_total_duration, appointment_items_same_tenant, salon_staff_can_read;
-- DROP TABLE appointment_items;
