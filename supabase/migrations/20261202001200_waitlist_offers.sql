-- Lista de espera inteligente (agenda A8): quando um horário é liberado (agendamento cancelado), a vaga é oferecida a quem
-- está na lista de espera legada (public.waitlist), um por vez, com prazo de resposta.
-- Regras:
--  * Candidato = entrada 'waiting'/'notified' do salão, sem oferta pendente, compatível com profissional, data e faixa de
--    horário preferidos; serviço = o da entrada (ou o do agendamento liberado, se a entrada não tiver serviço).
--  * O horário só é oferecido se a RPC oficial get_available_time_slots ainda o devolver para o serviço do candidato
--    (respeita grade, bloqueios, turmas e recursos). Nada é calculado no navegador.
--  * Ordem: prioridade (maior primeiro), depois quem entrou antes. Quem já recebeu oferta daquela vaga não recebe de novo.
--  * Uma oferta pendente por entrada e por horário. Recusa ou expiração passam a vaga ao próximo.
--  * Aceite cria o agendamento confirmado pelo servidor (preço e duração do serviço) e marca a entrada como 'scheduled'.
--  * NENHUMA mensagem é enviada: a oferta fica registrada para a equipe contatar o cliente. Envio automático depende do
--    motor de automações e de consentimento (pendente).
--  * Oferta automática ao cancelar é opt-in por salão (feature_flags 'waitlist.auto_offer', desligada por padrão):
--    salões atuais não mudam de comportamento. Falha na oferta automática nunca impede o cancelamento.
BEGIN;

CREATE TABLE IF NOT EXISTS public.waitlist_offers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  salon_id uuid NOT NULL REFERENCES public.salons(id) ON DELETE CASCADE,
  waitlist_id uuid NOT NULL REFERENCES public.waitlist(id) ON DELETE CASCADE,
  source_appointment_id uuid REFERENCES public.appointments(id) ON DELETE SET NULL,
  professional_id uuid NOT NULL,
  service_id uuid NOT NULL,
  offer_date date NOT NULL,
  start_time time NOT NULL,
  end_time time NOT NULL,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','accepted','declined','expired','cancelled')),
  origin text NOT NULL DEFAULT 'manual' CHECK (origin IN ('manual','auto')),
  expires_at timestamptz NOT NULL,
  booked_appointment_id uuid REFERENCES public.appointments(id) ON DELETE SET NULL,
  created_by uuid,
  responded_by uuid,
  responded_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS waitlist_offers_pending_entry ON public.waitlist_offers(waitlist_id) WHERE status = 'pending';
CREATE UNIQUE INDEX IF NOT EXISTS waitlist_offers_pending_slot ON public.waitlist_offers(salon_id, professional_id, offer_date, start_time) WHERE status = 'pending';
CREATE INDEX IF NOT EXISTS waitlist_offers_salon ON public.waitlist_offers(salon_id, status, offer_date);
CREATE INDEX IF NOT EXISTS waitlist_offers_source ON public.waitlist_offers(source_appointment_id);

-- Oferta automática ligada para o salão? (desligada por padrão)
CREATE OR REPLACE FUNCTION public.waitlist_auto_enabled(p_salon uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT coalesce((SELECT enabled FROM feature_flags WHERE key = 'waitlist.auto_offer' AND salon_id = p_salon), false);
$$;

-- Núcleo: oferece a vaga liberada por p_appointment ao próximo candidato. Uso interno (RPCs e trigger).
CREATE OR REPLACE FUNCTION public.waitlist_offer_next(p_salon uuid, p_appointment uuid, p_origin text, p_hours int)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE a appointments; w waitlist; v_tz text; v_slot_at timestamptz; v_svc uuid; v_dur int; v_id uuid; v_exp timestamptz;
BEGIN
  SELECT * INTO a FROM appointments WHERE id = p_appointment AND salon_id = p_salon;
  IF NOT FOUND THEN RAISE EXCEPTION 'appointment_not_found'; END IF;
  IF a.status::text <> 'cancelled' OR a.professional_id IS NULL OR a.start_time IS NULL THEN RAISE EXCEPTION 'slot_not_free'; END IF;
  SELECT coalesce(timezone, 'America/Sao_Paulo') INTO v_tz FROM salons WHERE id = p_salon;
  v_slot_at := (a.date + a.start_time) AT TIME ZONE v_tz;
  IF v_slot_at <= now() THEN RAISE EXCEPTION 'slot_in_past'; END IF;
  -- Mesma chave de trava do trigger de agendamentos (salão + dia): oferta e reservas concorrentes ficam em fila.
  PERFORM pg_advisory_xact_lock(hashtextextended(p_salon::text || ':' || a.date::text, 0));

  SELECT id INTO v_id FROM waitlist_offers
   WHERE salon_id = p_salon AND professional_id = a.professional_id AND offer_date = a.date AND start_time = a.start_time AND status = 'pending';
  IF FOUND THEN RETURN jsonb_build_object('offer_id', v_id, 'existing', true); END IF;

  FOR w IN
    SELECT * FROM waitlist e
     WHERE e.salon_id = p_salon AND coalesce(e.status, 'waiting') IN ('waiting','notified')
       AND (e.professional_id IS NULL OR e.professional_id = a.professional_id)
       AND (e.preferred_date IS NULL OR e.preferred_date = a.date)
       AND (e.preferred_time_start IS NULL OR a.start_time >= e.preferred_time_start)
       AND (e.preferred_time_end IS NULL OR a.start_time < e.preferred_time_end)
       AND NOT EXISTS (SELECT 1 FROM waitlist_offers o WHERE o.waitlist_id = e.id AND (o.status = 'pending' OR o.source_appointment_id = p_appointment))
     ORDER BY coalesce(e.priority, 0) DESC, e.created_at, e.id
  LOOP
    v_svc := coalesce(w.service_id, a.service_id);
    CONTINUE WHEN v_svc IS NULL;
    CONTINUE WHEN NOT (to_char(a.start_time, 'HH24:MI') = ANY (public.get_available_time_slots(p_salon, a.professional_id, v_svc, a.date)));
    SELECT duration_minutes INTO v_dur FROM services WHERE id = v_svc AND salon_id = p_salon;
    CONTINUE WHEN v_dur IS NULL OR v_dur <= 0;
    v_exp := least(now() + make_interval(hours => greatest(1, least(coalesce(p_hours, 2), 72))), v_slot_at);
    INSERT INTO waitlist_offers(salon_id, waitlist_id, source_appointment_id, professional_id, service_id, offer_date, start_time, end_time,
      origin, expires_at, created_by)
    VALUES (p_salon, w.id, p_appointment, a.professional_id, v_svc, a.date, a.start_time, a.start_time + make_interval(mins => v_dur),
      p_origin, v_exp, auth.uid())
    RETURNING id INTO v_id;
    UPDATE waitlist SET status = 'notified', notified_at = now(), updated_at = now() WHERE id = w.id;
    RETURN jsonb_build_object('offer_id', v_id, 'waitlist_id', w.id, 'client_name', w.client_name, 'expires_at', v_exp);
  END LOOP;
  RETURN jsonb_build_object('offer_id', NULL, 'reason', 'no_match');
END $$;

-- Ofertas vencidas: expiram, a entrada volta para a fila e (com oferta automática) a vaga passa ao próximo.
CREATE OR REPLACE FUNCTION public.waitlist_expire_offers(p_salon uuid)
RETURNS int LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE o waitlist_offers; n int := 0; v_auto boolean := public.waitlist_auto_enabled(p_salon);
BEGIN
  FOR o IN UPDATE waitlist_offers SET status = 'expired', responded_at = now()
            WHERE salon_id = p_salon AND status = 'pending' AND expires_at <= now() RETURNING * LOOP
    n := n + 1;
    UPDATE waitlist SET status = 'waiting', updated_at = now() WHERE id = o.waitlist_id AND status = 'notified';
    IF v_auto AND o.source_appointment_id IS NOT NULL THEN
      BEGIN PERFORM public.waitlist_offer_next(p_salon, o.source_appointment_id, 'auto', 2);
      EXCEPTION WHEN OTHERS THEN NULL; -- vaga passada, reocupada ou sem candidato: só não oferece
      END;
    END IF;
  END LOOP;
  RETURN n;
END $$;

CREATE OR REPLACE FUNCTION public.waitlist_assert_staff(p_salon uuid)
RETURNS void LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT public.salon_staff_can_read(p_salon) THEN RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501'; END IF;
  IF NOT public.tenant_has_module(p_salon, 'lista_espera') THEN RAISE EXCEPTION 'module_disabled'; END IF;
END $$;

-- RPC: oferecer manualmente a vaga de um agendamento cancelado.
CREATE OR REPLACE FUNCTION public.offer_waitlist_slot(p_salon uuid, p_appointment uuid, p_hours int DEFAULT 2)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  PERFORM public.waitlist_assert_staff(p_salon);
  PERFORM public.waitlist_expire_offers(p_salon);
  RETURN public.waitlist_offer_next(p_salon, p_appointment, 'manual', p_hours);
END $$;

-- RPC: resposta do cliente registrada pela equipe: accept (agenda), decline (passa ao próximo) ou cancel (retira a oferta).
CREATE OR REPLACE FUNCTION public.respond_waitlist_offer(p_salon uuid, p_offer uuid, p_action text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE o waitlist_offers; w waitlist; v_price numeric; v_appt uuid; v_next jsonb;
BEGIN
  PERFORM public.waitlist_assert_staff(p_salon);
  IF p_action NOT IN ('accept','decline','cancel') THEN RAISE EXCEPTION 'invalid_action'; END IF;
  SELECT * INTO o FROM waitlist_offers WHERE id = p_offer AND salon_id = p_salon FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'offer_not_found'; END IF;
  IF o.status <> 'pending' THEN
    IF p_action = 'accept' AND o.status = 'accepted' THEN
      RETURN jsonb_build_object('status', 'accepted', 'appointment_id', o.booked_appointment_id, 'duplicate', true);
    END IF;
    RAISE EXCEPTION 'offer_closed';
  END IF;
  SELECT * INTO w FROM waitlist WHERE id = o.waitlist_id;

  IF p_action = 'accept' THEN
    IF o.expires_at <= now() THEN RAISE EXCEPTION 'offer_expired'; END IF;
    PERFORM pg_advisory_xact_lock(hashtextextended(p_salon::text || ':' || o.offer_date::text, 0));
    IF NOT (to_char(o.start_time, 'HH24:MI') = ANY (public.get_available_time_slots(p_salon, o.professional_id, o.service_id, o.offer_date))) THEN
      RAISE EXCEPTION 'slot_unavailable';
    END IF;
    SELECT coalesce(ps.custom_price, s.price, 0) INTO v_price FROM services s
      LEFT JOIN professional_services ps ON ps.service_id = s.id AND ps.professional_id = o.professional_id
     WHERE s.id = o.service_id;
    INSERT INTO appointments(salon_id, service_id, professional_id, client_id, client_name, client_phone, date, start_time, end_time,
      status, price, discount, final_price, notes)
    VALUES (p_salon, o.service_id, o.professional_id, w.client_id, w.client_name, w.client_phone, o.offer_date, o.start_time, o.end_time,
      'confirmed', v_price, 0, v_price, 'Vaga da lista de espera')
    RETURNING id INTO v_appt;
    UPDATE waitlist_offers SET status = 'accepted', booked_appointment_id = v_appt, responded_by = auth.uid(), responded_at = now() WHERE id = o.id;
    UPDATE waitlist SET status = 'scheduled', scheduled_at = now(), updated_at = now() WHERE id = o.waitlist_id;
    RETURN jsonb_build_object('status', 'accepted', 'appointment_id', v_appt);
  END IF;

  UPDATE waitlist_offers SET status = CASE p_action WHEN 'decline' THEN 'declined' ELSE 'cancelled' END,
    responded_by = auth.uid(), responded_at = now() WHERE id = o.id;
  UPDATE waitlist SET status = 'waiting', updated_at = now() WHERE id = o.waitlist_id AND status = 'notified';
  IF p_action = 'decline' AND o.source_appointment_id IS NOT NULL THEN
    BEGIN v_next := public.waitlist_offer_next(p_salon, o.source_appointment_id, o.origin, 2);
    EXCEPTION WHEN OTHERS THEN v_next := jsonb_build_object('offer_id', NULL, 'reason', SQLERRM);
    END;
  END IF;
  RETURN jsonb_build_object('status', CASE p_action WHEN 'decline' THEN 'declined' ELSE 'cancelled' END, 'next', v_next);
END $$;

-- RPC: liga/desliga a oferta automática ao cancelar (só quem administra o salão).
CREATE OR REPLACE FUNCTION public.set_waitlist_auto_offer(p_salon uuid, p_enabled boolean)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT public.tenant_can_manage(p_salon) THEN RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501'; END IF;
  IF NOT public.tenant_has_module(p_salon, 'lista_espera') THEN RAISE EXCEPTION 'module_disabled'; END IF;
  UPDATE feature_flags SET enabled = coalesce(p_enabled, false), updated_at = now() WHERE key = 'waitlist.auto_offer' AND salon_id = p_salon;
  IF NOT FOUND THEN
    INSERT INTO feature_flags(key, salon_id, enabled, note) VALUES ('waitlist.auto_offer', p_salon, coalesce(p_enabled, false), 'lista de espera');
  END IF;
  RETURN coalesce(p_enabled, false);
END $$;

-- RPC: visão da tela (expira ofertas vencidas antes de ler).
CREATE OR REPLACE FUNCTION public.waitlist_overview(p_salon uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_tz text; v_now timestamp; v_slots jsonb; v_offers jsonb; v_waiting int;
BEGIN
  PERFORM public.waitlist_assert_staff(p_salon);
  PERFORM public.waitlist_expire_offers(p_salon);
  SELECT coalesce(timezone, 'America/Sao_Paulo') INTO v_tz FROM salons WHERE id = p_salon;
  v_now := now() AT TIME ZONE v_tz;

  -- Vagas liberadas: cancelados futuros cujo horário a grade oficial ainda devolve (não foi reocupado).
  SELECT coalesce(jsonb_agg(x ORDER BY x->>'date', x->>'start_time'), '[]') INTO v_slots FROM (
    SELECT jsonb_build_object('appointment_id', a.id, 'date', a.date, 'start_time', to_char(a.start_time, 'HH24:MI'),
      'end_time', to_char(a.end_time, 'HH24:MI'), 'service_name', s.name, 'professional_name', p.name,
      'pending_offer', EXISTS (SELECT 1 FROM waitlist_offers o WHERE o.salon_id = p_salon AND o.professional_id = a.professional_id
                               AND o.offer_date = a.date AND o.start_time = a.start_time AND o.status = 'pending'),
      'candidates', (SELECT count(*) FROM waitlist e
         WHERE e.salon_id = p_salon AND coalesce(e.status, 'waiting') IN ('waiting','notified')
           AND (e.professional_id IS NULL OR e.professional_id = a.professional_id)
           AND (e.preferred_date IS NULL OR e.preferred_date = a.date)
           AND (e.preferred_time_start IS NULL OR a.start_time >= e.preferred_time_start)
           AND (e.preferred_time_end IS NULL OR a.start_time < e.preferred_time_end))) x
    FROM (SELECT DISTINCT ON (c.professional_id, c.date, c.start_time) c.* FROM appointments c
           WHERE c.salon_id = p_salon AND c.status::text = 'cancelled' AND c.professional_id IS NOT NULL AND c.service_id IS NOT NULL
             AND (c.date > v_now::date OR (c.date = v_now::date AND c.start_time > v_now::time)) AND c.date <= v_now::date + 30
           ORDER BY c.professional_id, c.date, c.start_time, c.updated_at DESC NULLS LAST) a
    LEFT JOIN services s ON s.id = a.service_id LEFT JOIN professionals p ON p.id = a.professional_id
    WHERE to_char(a.start_time, 'HH24:MI') = ANY (public.get_available_time_slots(p_salon, a.professional_id, a.service_id, a.date))
    LIMIT 50) q;

  SELECT coalesce(jsonb_agg(x), '[]') INTO v_offers FROM (
    SELECT jsonb_build_object('id', o.id, 'status', o.status, 'origin', o.origin, 'date', o.offer_date,
      'start_time', to_char(o.start_time, 'HH24:MI'), 'end_time', to_char(o.end_time, 'HH24:MI'), 'expires_at', o.expires_at,
      'client_name', e.client_name, 'client_phone', e.client_phone, 'service_name', s.name, 'professional_name', p.name,
      'booked_appointment_id', o.booked_appointment_id) x
    FROM waitlist_offers o JOIN waitlist e ON e.id = o.waitlist_id
    LEFT JOIN services s ON s.id = o.service_id LEFT JOIN professionals p ON p.id = o.professional_id
    WHERE o.salon_id = p_salon AND (o.status = 'pending' OR o.created_at > now() - interval '7 days')
    ORDER BY (o.status = 'pending') DESC, o.created_at DESC LIMIT 50) q;

  SELECT count(*) INTO v_waiting FROM waitlist WHERE salon_id = p_salon AND coalesce(status, 'waiting') IN ('waiting','notified');
  RETURN jsonb_build_object('auto_offer', public.waitlist_auto_enabled(p_salon), 'waiting', v_waiting, 'open_slots', v_slots, 'offers', v_offers);
END $$;

-- Trigger: oferta automática quando um agendamento ativo é cancelado (só com a flag do salão ligada).
CREATE OR REPLACE FUNCTION public.waitlist_on_cancel()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NEW.status::text = 'cancelled' AND OLD.status::text IN ('pending','confirmed') AND public.waitlist_auto_enabled(NEW.salon_id) THEN
    BEGIN
      IF public.tenant_has_module(NEW.salon_id, 'lista_espera') THEN
        PERFORM public.waitlist_offer_next(NEW.salon_id, NEW.id, 'auto', 2);
      END IF;
    EXCEPTION WHEN OTHERS THEN RAISE WARNING 'waitlist_auto_offer: %', SQLERRM; -- nunca impede o cancelamento
    END;
  END IF;
  RETURN NULL;
END $$;
DROP TRIGGER IF EXISTS appointments_waitlist_offer ON public.appointments;
CREATE TRIGGER appointments_waitlist_offer AFTER UPDATE OF status ON public.appointments
  FOR EACH ROW EXECUTE FUNCTION public.waitlist_on_cancel();

-- Permissões: leitura para a equipe; escrita só pelas RPCs.
ALTER TABLE public.waitlist_offers ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.waitlist_offers FROM anon, authenticated;
GRANT SELECT ON public.waitlist_offers TO authenticated;
GRANT ALL ON public.waitlist_offers TO service_role;
DROP POLICY IF EXISTS waitlist_offers_read ON public.waitlist_offers;
CREATE POLICY waitlist_offers_read ON public.waitlist_offers FOR SELECT TO authenticated USING (public.salon_staff_can_read(salon_id));

REVOKE ALL ON FUNCTION public.waitlist_auto_enabled(uuid), public.waitlist_offer_next(uuid, uuid, text, int), public.waitlist_expire_offers(uuid),
  public.waitlist_assert_staff(uuid), public.waitlist_on_cancel() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.waitlist_auto_enabled(uuid), public.waitlist_offer_next(uuid, uuid, text, int), public.waitlist_expire_offers(uuid),
  public.waitlist_assert_staff(uuid) TO service_role;
REVOKE ALL ON FUNCTION public.offer_waitlist_slot(uuid, uuid, int), public.respond_waitlist_offer(uuid, uuid, text),
  public.set_waitlist_auto_offer(uuid, boolean), public.waitlist_overview(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.offer_waitlist_slot(uuid, uuid, int), public.respond_waitlist_offer(uuid, uuid, text),
  public.set_waitlist_auto_offer(uuid, boolean), public.waitlist_overview(uuid) TO authenticated, service_role;

COMMIT;

-- Rollback (manual):
-- DROP TRIGGER IF EXISTS appointments_waitlist_offer ON public.appointments;
-- DROP FUNCTION IF EXISTS public.waitlist_on_cancel(), public.waitlist_overview(uuid), public.set_waitlist_auto_offer(uuid, boolean),
--   public.respond_waitlist_offer(uuid, uuid, text), public.offer_waitlist_slot(uuid, uuid, int), public.waitlist_assert_staff(uuid),
--   public.waitlist_expire_offers(uuid), public.waitlist_offer_next(uuid, uuid, text, int), public.waitlist_auto_enabled(uuid);
-- DROP TABLE IF EXISTS public.waitlist_offers; DELETE FROM public.feature_flags WHERE key = 'waitlist.auto_offer';
-- (Entradas da lista legada marcadas 'notified'/'scheduled' e agendamentos criados por aceite permanecem.)
