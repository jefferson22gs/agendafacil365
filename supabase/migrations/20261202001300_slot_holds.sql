-- Reserva temporária de horário (agenda A7): enquanto o cliente preenche os dados na página pública, o horário escolhido
-- fica segurado por 10 minutos e some da grade dos outros canais (página, WhatsApp, link de remarcação).
-- Regras:
--  * Opt-in por salão (feature_flags 'agenda.slot_hold', desligada por padrão): salões atuais não mudam.
--  * A chave da reserva é a mesma chave de requisição da reserva pública (p_request_key, aleatória do navegador).
--    Uma reserva por chave: escolher outro horário move a reserva. Só quem tem a chave usa ou libera.
--  * book_public_appointment consome a reserva da própria chave antes de revalidar a grade (mesma transação).
--  * O caminho antigo (insert direto) deve chamar release_public_slot antes; senão o próprio horário segurado é recusado.
--  * Equipe (painel) não é bloqueada por reserva de cliente: o trigger só revalida a grade de gravações não confiáveis.
--  * Contra abuso: no máximo 20 reservas ativas por salão; acima disso a reserva não é feita (held=false), sem erro.
--  * Mesma trava do trigger de agendamentos (salão + dia): reserva e gravações concorrentes ficam em fila.
BEGIN;

CREATE TABLE IF NOT EXISTS public.slot_holds (
  hold_key text PRIMARY KEY CHECK (hold_key ~ '^[A-Za-z0-9_-]{16,80}$'),
  salon_id uuid NOT NULL REFERENCES public.salons(id) ON DELETE CASCADE,
  professional_id uuid NOT NULL,
  hold_date date NOT NULL,
  start_time time NOT NULL,
  end_time time NOT NULL CHECK (end_time > start_time),
  expires_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS slot_holds_lookup ON public.slot_holds(salon_id, hold_date, professional_id);

CREATE OR REPLACE FUNCTION public.slot_hold_enabled(p_salon uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT coalesce((SELECT enabled FROM feature_flags WHERE key = 'agenda.slot_hold' AND salon_id = p_salon), false);
$$;

-- Filtro da grade: tira horários que encostam numa reserva ativa (profissional nulo = qualquer, como a grade legada).
CREATE OR REPLACE FUNCTION public.filter_slots_by_holds(p_salon uuid, p_professional uuid, p_date date, p_minutes int, p_slots text[])
RETURNS text[] LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT CASE WHEN p_minutes IS NULL OR NOT EXISTS (
           SELECT 1 FROM slot_holds h WHERE h.salon_id = p_salon AND h.hold_date = p_date AND h.expires_at > now()
              AND (p_professional IS NULL OR h.professional_id = p_professional))
    THEN p_slots
    ELSE coalesce(ARRAY(SELECT s FROM unnest(p_slots) WITH ORDINALITY u(s, o)
      WHERE NOT EXISTS (SELECT 1 FROM slot_holds h
                         WHERE h.salon_id = p_salon AND h.hold_date = p_date AND h.expires_at > now()
                           AND (p_professional IS NULL OR h.professional_id = p_professional)
                           AND s::time < h.end_time AND s::time + make_interval(mins => p_minutes) > h.start_time)
      ORDER BY o), ARRAY[]::text[]) END;
$$;

-- Envelopes públicos (mesmo contrato): reservas ficam na camada de fora da cadeia existente.
CREATE OR REPLACE FUNCTION public.get_available_time_slots(p_salon_id uuid, p_professional_id uuid, p_service_id uuid, p_date date, p_exclude_appointment_id uuid DEFAULT NULL)
RETURNS text[] LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  WITH d AS (SELECT duration_minutes m FROM services WHERE id = p_service_id AND salon_id = p_salon_id)
  SELECT public.filter_slots_by_holds(p_salon_id, p_professional_id, p_date, (SELECT m FROM d),
    public.filter_slots_by_groups(p_salon_id, p_professional_id, p_date, (SELECT m FROM d),
      public.filter_slots_by_blocks(p_salon_id, p_professional_id, p_date, (SELECT m FROM d),
        public.filter_slots_by_resource(p_salon_id, p_service_id, p_date, (SELECT m FROM d),
          public.get_available_time_slots_base(p_salon_id, p_professional_id, p_service_id, p_date, p_exclude_appointment_id),
          p_exclude_appointment_id))));
$$;

CREATE OR REPLACE FUNCTION public.get_available_slots_multi(
  p_salon_id uuid, p_professional_id uuid, p_services uuid[], p_quantities int[], p_date date, p_exclude_appointment_id uuid DEFAULT NULL)
RETURNS text[] LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  WITH d AS (SELECT public.services_total_duration(p_salon_id, p_services, p_quantities) m)
  SELECT public.filter_slots_by_holds(p_salon_id, p_professional_id, p_date, (SELECT m FROM d),
    public.filter_slots_by_groups(p_salon_id, p_professional_id, p_date, (SELECT m FROM d),
      public.filter_slots_by_blocks(p_salon_id, p_professional_id, p_date, (SELECT m FROM d),
        public.multi_slots_with_resources(p_salon_id, p_services, p_date, (SELECT m FROM d),
          public.get_available_slots_multi_base(p_salon_id, p_professional_id, p_services, p_quantities, p_date, p_exclude_appointment_id),
          p_exclude_appointment_id))));
$$;

-- Segura o horário escolhido. Profissional nulo = primeiro livre (mesma regra da reserva pública).
CREATE OR REPLACE FUNCTION public.hold_public_slot(
  p_salon_id uuid, p_professional_id uuid, p_services uuid[], p_quantities int[], p_date date, p_start time, p_key text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_duration int; v_prof uuid := p_professional_id; v_single boolean; v_exp timestamptz := now() + interval '10 minutes';
  v_hm text := to_char(p_start, 'HH24:MI');
BEGIN
  IF p_key IS NULL OR p_key !~ '^[A-Za-z0-9_-]{16,80}$' THEN RAISE EXCEPTION 'invalid_request_key'; END IF;
  IF NOT EXISTS (SELECT 1 FROM salons WHERE id = p_salon_id AND coalesce(is_active, true) AND coalesce(public_booking_enabled, true)) THEN
    RAISE EXCEPTION 'booking_disabled';
  END IF;
  IF NOT public.slot_hold_enabled(p_salon_id) THEN RETURN jsonb_build_object('held', false, 'reason', 'disabled'); END IF;
  v_duration := public.services_total_duration(p_salon_id, p_services, p_quantities);
  IF v_duration IS NULL THEN RAISE EXCEPTION 'invalid_service'; END IF;
  v_single := cardinality(p_services) = 1 AND coalesce(p_quantities[1], 1) = 1;

  PERFORM pg_advisory_xact_lock(hashtextextended(p_salon_id::text || ':' || p_date::text, 0));
  DELETE FROM slot_holds WHERE hold_key = p_key OR (salon_id = p_salon_id AND expires_at <= now());
  IF (SELECT count(*) FROM slot_holds WHERE salon_id = p_salon_id) >= 20 THEN
    RETURN jsonb_build_object('held', false, 'reason', 'limit');
  END IF;

  IF v_prof IS NULL THEN
    SELECT p.id INTO v_prof FROM professionals p
     WHERE p.salon_id = p_salon_id AND coalesce(p.is_active, true)
       AND v_hm = ANY (CASE WHEN v_single THEN public.get_available_time_slots(p_salon_id, p.id, p_services[1], p_date)
                            ELSE public.get_available_slots_multi(p_salon_id, p.id, p_services, p_quantities, p_date) END)
     ORDER BY p.name, p.id LIMIT 1;
    IF v_prof IS NULL THEN RAISE EXCEPTION 'slot_unavailable'; END IF;
  ELSIF NOT (v_hm = ANY (CASE WHEN v_single THEN public.get_available_time_slots(p_salon_id, v_prof, p_services[1], p_date)
                              ELSE public.get_available_slots_multi(p_salon_id, v_prof, p_services, p_quantities, p_date) END)) THEN
    RAISE EXCEPTION 'slot_unavailable';
  END IF;

  INSERT INTO slot_holds(hold_key, salon_id, professional_id, hold_date, start_time, end_time, expires_at)
  VALUES (p_key, p_salon_id, v_prof, p_date, p_start, p_start + make_interval(mins => v_duration), v_exp);
  RETURN jsonb_build_object('held', true, 'expires_at', v_exp, 'professional_id', v_prof, 'minutes', 10);
END $$;

-- Libera a reserva da chave (desistência ou antes do caminho antigo de gravação). Sem efeito se não houver.
CREATE OR REPLACE FUNCTION public.release_public_slot(p_salon_id uuid, p_key text)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF p_key IS NULL OR p_key !~ '^[A-Za-z0-9_-]{16,80}$' THEN RAISE EXCEPTION 'invalid_request_key'; END IF;
  DELETE FROM slot_holds WHERE hold_key = p_key AND salon_id = p_salon_id;
  RETURN FOUND;
END $$;

-- Reserva pública consome a reserva temporária da própria chave (a base revalida a grade sem ela).
DO $wrap$
BEGIN
  IF to_regprocedure('public.book_public_appointment_base(uuid,uuid,uuid[],integer[],date,time,text,text,text,text,text)') IS NULL THEN
    ALTER FUNCTION public.book_public_appointment(uuid, uuid, uuid[], int[], date, time, text, text, text, text, text) RENAME TO book_public_appointment_base;
  END IF;
END $wrap$;

CREATE OR REPLACE FUNCTION public.book_public_appointment(
  p_salon_id uuid, p_professional_id uuid, p_services uuid[], p_quantities int[], p_date date, p_start time,
  p_client_name text, p_client_phone text, p_client_email text, p_notes text, p_request_key text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF p_request_key IS NOT NULL THEN DELETE FROM slot_holds WHERE hold_key = p_request_key AND salon_id = p_salon_id; END IF;
  RETURN public.book_public_appointment_base(p_salon_id, p_professional_id, p_services, p_quantities, p_date, p_start,
    p_client_name, p_client_phone, p_client_email, p_notes, p_request_key);
END $$;

-- Painel: liga/desliga e lê a configuração (p_enabled nulo = só lê). Só quem administra o salão.
CREATE OR REPLACE FUNCTION public.set_slot_hold(p_salon uuid, p_enabled boolean DEFAULT NULL)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT public.tenant_can_manage(p_salon) THEN RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501'; END IF;
  IF p_enabled IS NULL THEN RETURN public.slot_hold_enabled(p_salon); END IF;
  UPDATE feature_flags SET enabled = p_enabled, updated_at = now() WHERE key = 'agenda.slot_hold' AND salon_id = p_salon;
  IF NOT FOUND THEN
    INSERT INTO feature_flags(key, salon_id, enabled, note) VALUES ('agenda.slot_hold', p_salon, p_enabled, 'reserva temporária no checkout');
  END IF;
  IF NOT p_enabled THEN DELETE FROM slot_holds WHERE salon_id = p_salon; END IF;
  RETURN p_enabled;
END $$;

-- Permissões: tabela só pelas RPCs.
ALTER TABLE public.slot_holds ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.slot_holds FROM anon, authenticated;
GRANT ALL ON public.slot_holds TO service_role;

REVOKE ALL ON FUNCTION public.slot_hold_enabled(uuid), public.filter_slots_by_holds(uuid, uuid, date, int, text[]),
  public.book_public_appointment_base(uuid, uuid, uuid[], int[], date, time, text, text, text, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.slot_hold_enabled(uuid), public.filter_slots_by_holds(uuid, uuid, date, int, text[]),
  public.book_public_appointment_base(uuid, uuid, uuid[], int[], date, time, text, text, text, text, text) TO service_role;
REVOKE ALL ON FUNCTION public.get_available_time_slots(uuid, uuid, uuid, date, uuid), public.get_available_slots_multi(uuid, uuid, uuid[], int[], date, uuid),
  public.book_public_appointment(uuid, uuid, uuid[], int[], date, time, text, text, text, text, text),
  public.hold_public_slot(uuid, uuid, uuid[], int[], date, time, text), public.release_public_slot(uuid, text) FROM PUBLIC;
-- Públicas por desenho (página de agendamento).
GRANT EXECUTE ON FUNCTION public.get_available_time_slots(uuid, uuid, uuid, date, uuid), public.get_available_slots_multi(uuid, uuid, uuid[], int[], date, uuid),
  public.book_public_appointment(uuid, uuid, uuid[], int[], date, time, text, text, text, text, text),
  public.hold_public_slot(uuid, uuid, uuid[], int[], date, time, text), public.release_public_slot(uuid, text) TO anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.set_slot_hold(uuid, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_slot_hold(uuid, boolean) TO authenticated, service_role;

COMMIT;

-- Rollback (manual):
-- 1) Recriar get_available_time_slots e get_available_slots_multi como em 20261202001000_group_sessions.sql (sem filter_slots_by_holds).
-- 2) DROP FUNCTION public.book_public_appointment(uuid,uuid,uuid[],int[],date,time,text,text,text,text,text);
--    ALTER FUNCTION public.book_public_appointment_base(uuid,uuid,uuid[],int[],date,time,text,text,text,text,text) RENAME TO book_public_appointment;
--    (refazer o GRANT EXECUTE para anon, authenticated, service_role)
-- 3) DROP FUNCTION public.set_slot_hold(uuid, boolean), public.release_public_slot(uuid, text),
--    public.hold_public_slot(uuid, uuid, uuid[], int[], date, time, text), public.filter_slots_by_holds(uuid, uuid, date, int, text[]),
--    public.slot_hold_enabled(uuid); DROP TABLE public.slot_holds; DELETE FROM public.feature_flags WHERE key = 'agenda.slot_hold';
