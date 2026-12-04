-- CRM — delegação verificada: dá efeito às marcações "pode agendar" / "recebe avisos" dos vínculos (1700) só mediante
-- concessão explícita, revisada pelo gestor e aceita por uma conta autenticada.
-- Regras:
--  * Concessão por finalidade (book | notices), por estabelecimento, pessoa representada e pessoa autorizada, com evidência
--    da autorização (texto obrigatório), solicitante, revisor, início, expiração obrigatória (até 1 ano), revogação e motivo.
--  * Ciclo: pending → (approved | rejected) → active (aceite) → revoked/expired. Aprovação do gestor NÃO ativa sozinha:
--    gera um código de aceite de uso único (só o hash é guardado; vale 72 h) que o gestor entrega pessoalmente. A pessoa
--    autorizada entra com a própria conta (e-mail confirmado) e informa o código; a conta fica vinculada à concessão.
--  * Telefone, parentesco, contato igual ou vínculo cadastral nunca identificam quem age. O vínculo continua necessário
--    (com a marcação da finalidade) e é conferido a CADA uso, junto com status, prazo, revogação e conta.
--  * A delegação é administrativa: agendar (pela grade oficial) e receber avisos de agenda numa caixa interna. Nunca dá
--    acesso a financeiro, documentos ou prontuário; as funções devolvem só o mínimo necessário.
--  * Tudo fica registrado em crm_delegation_events (quem agiu, por quem, em qual estabelecimento, com qual concessão).
-- Aditiva: nenhuma tabela legada muda; o gatilho de avisos nunca bloqueia um agendamento.
BEGIN;

CREATE TABLE IF NOT EXISTS public.crm_delegations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  salon_id uuid NOT NULL REFERENCES public.salons(id) ON DELETE CASCADE,
  represented_client_id uuid NOT NULL REFERENCES public.clients(id) ON DELETE CASCADE,
  delegate_client_id uuid NOT NULL REFERENCES public.clients(id) ON DELETE CASCADE,
  scope text NOT NULL CHECK (scope IN ('book','notices')),
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','rejected','active','revoked')),
  evidence text NOT NULL CHECK (length(btrim(evidence)) BETWEEN 10 AND 500),
  requested_by uuid NOT NULL,
  reviewed_by uuid, reviewed_at timestamptz, review_note text CHECK (review_note IS NULL OR length(review_note) <= 300),
  accept_code_hash text, accept_code_expires_at timestamptz,
  delegate_user_id uuid, accepted_at timestamptz,
  starts_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  revoked_by uuid, revoked_at timestamptz, revoke_reason text CHECK (revoke_reason IS NULL OR length(revoke_reason) <= 300),
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (represented_client_id <> delegate_client_id),
  CHECK (expires_at > starts_at AND expires_at <= starts_at + interval '366 days')
);
CREATE INDEX IF NOT EXISTS crm_delegations_client ON public.crm_delegations(salon_id, represented_client_id);
CREATE INDEX IF NOT EXISTS crm_delegations_user ON public.crm_delegations(delegate_user_id) WHERE delegate_user_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS crm_delegations_code ON public.crm_delegations(accept_code_hash) WHERE accept_code_hash IS NOT NULL;
-- No máximo uma concessão viva por pessoa representada + autorizada + finalidade.
CREATE UNIQUE INDEX IF NOT EXISTS crm_delegations_one_live ON public.crm_delegations(salon_id, represented_client_id, delegate_client_id, scope)
  WHERE status IN ('pending','approved','active');

CREATE TABLE IF NOT EXISTS public.crm_delegation_events (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  delegation_id uuid NOT NULL REFERENCES public.crm_delegations(id) ON DELETE CASCADE,
  salon_id uuid NOT NULL REFERENCES public.salons(id) ON DELETE CASCADE,
  action text NOT NULL,
  actor uuid,
  appointment_id uuid,
  detail text,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS crm_delegation_events_d ON public.crm_delegation_events(delegation_id, created_at);

-- Caixa interna de avisos para quem tem concessão "notices" (nenhum envio externo).
CREATE TABLE IF NOT EXISTS public.crm_delegation_notices (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  delegation_id uuid NOT NULL REFERENCES public.crm_delegations(id) ON DELETE CASCADE,
  salon_id uuid NOT NULL REFERENCES public.salons(id) ON DELETE CASCADE,
  appointment_id uuid NOT NULL,
  kind text NOT NULL CHECK (kind IN ('booked','changed','cancelled')),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (delegation_id, appointment_id, kind, created_at)
);

CREATE TABLE IF NOT EXISTS public.crm_delegation_accept_attempts (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id uuid NOT NULL, ok boolean NOT NULL, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS crm_delegation_attempts_user ON public.crm_delegation_accept_attempts(user_id, created_at);

-- Concessão utilizável AGORA por quem está chamando, para a finalidade pedida. Retorna a linha ou nada.
CREATE OR REPLACE FUNCTION public.crm_delegation_usable(p_delegation uuid, p_scope text)
RETURNS SETOF public.crm_delegations LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT d.* FROM crm_delegations d
   WHERE d.id = p_delegation AND d.scope = p_scope AND d.status = 'active'
     AND auth.uid() IS NOT NULL AND d.delegate_user_id = auth.uid()
     AND now() >= d.starts_at AND now() < d.expires_at
     AND EXISTS (SELECT 1 FROM auth.users u WHERE u.id = auth.uid() AND u.email_confirmed_at IS NOT NULL)
     AND EXISTS (SELECT 1 FROM clients c WHERE c.id = d.represented_client_id AND c.salon_id = d.salon_id)
     AND EXISTS (SELECT 1 FROM client_relationships r
                  WHERE r.salon_id = d.salon_id AND r.client_id = d.represented_client_id AND r.related_client_id = d.delegate_client_id
                    AND CASE d.scope WHEN 'book' THEN r.can_book ELSE r.receives_notices END)
     AND public.tenant_has_module(d.salon_id, 'crm');
$$;

CREATE OR REPLACE FUNCTION public.crm_delegation_log(p_delegation uuid, p_salon uuid, p_action text, p_appointment uuid DEFAULT NULL, p_detail text DEFAULT NULL)
RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path = public AS $$
  INSERT INTO crm_delegation_events(delegation_id, salon_id, action, actor, appointment_id, detail)
  VALUES (p_delegation, p_salon, p_action, auth.uid(), p_appointment, left(p_detail, 300));
$$;

-- ---------------------------------------------------------------- gestão (equipe do estabelecimento)
CREATE OR REPLACE FUNCTION public.crm_delegation_request(p_salon uuid, p_represented uuid, p_delegate uuid, p_scope text,
  p_evidence text, p_expires_at timestamptz)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_id uuid;
BEGIN
  IF NOT public.salon_staff_can_read(p_salon) THEN RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501'; END IF;
  IF NOT public.tenant_has_module(p_salon, 'crm') THEN RAISE EXCEPTION 'module_disabled'; END IF;
  IF p_scope NOT IN ('book','notices') THEN RAISE EXCEPTION 'invalid_scope'; END IF;
  IF (SELECT count(*) FROM clients WHERE id IN (p_represented, p_delegate) AND salon_id = p_salon) <> 2 OR p_represented = p_delegate THEN
    RAISE EXCEPTION 'client_not_found';
  END IF;
  -- O vínculo com a marcação da finalidade é pré-requisito (não é suficiente).
  IF NOT EXISTS (SELECT 1 FROM client_relationships r WHERE r.salon_id = p_salon AND r.client_id = p_represented
                   AND r.related_client_id = p_delegate AND CASE p_scope WHEN 'book' THEN r.can_book ELSE r.receives_notices END) THEN
    RAISE EXCEPTION 'relationship_required';
  END IF;
  IF length(btrim(coalesce(p_evidence, ''))) NOT BETWEEN 10 AND 500 THEN RAISE EXCEPTION 'evidence_required'; END IF;
  IF p_expires_at IS NULL OR p_expires_at <= now() OR p_expires_at > now() + interval '366 days' THEN RAISE EXCEPTION 'invalid_expiration'; END IF;
  INSERT INTO crm_delegations(salon_id, represented_client_id, delegate_client_id, scope, evidence, requested_by, expires_at)
  VALUES (p_salon, p_represented, p_delegate, p_scope, btrim(p_evidence), auth.uid(), p_expires_at)
  RETURNING id INTO v_id;
  PERFORM public.crm_delegation_log(v_id, p_salon, 'requested', NULL, p_scope);
  RETURN v_id;
END $$;

-- Aprovar (gera código de aceite, devolvido UMA vez) ou rejeitar. Só quem administra o estabelecimento.
CREATE OR REPLACE FUNCTION public.crm_delegation_review(p_salon uuid, p_delegation uuid, p_approve boolean, p_note text DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE d crm_delegations; v_code text;
BEGIN
  IF NOT public.tenant_can_manage(p_salon) THEN RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501'; END IF;
  SELECT * INTO d FROM crm_delegations WHERE id = p_delegation AND salon_id = p_salon FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'delegation_not_found'; END IF;
  IF d.status NOT IN ('pending','approved') THEN RAISE EXCEPTION 'delegation_closed'; END IF;
  IF NOT coalesce(p_approve, false) THEN
    UPDATE crm_delegations SET status = 'rejected', reviewed_by = auth.uid(), reviewed_at = now(), review_note = left(p_note, 300),
           accept_code_hash = NULL, accept_code_expires_at = NULL WHERE id = d.id;
    PERFORM public.crm_delegation_log(d.id, p_salon, 'rejected', NULL, p_note);
    RETURN jsonb_build_object('status', 'rejected');
  END IF;
  -- Código de 12 caracteres (48 bits), uso único, 72 h. Reaprovar gera outro e invalida o anterior.
  v_code := upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 12));
  UPDATE crm_delegations SET status = 'approved', reviewed_by = auth.uid(), reviewed_at = now(), review_note = left(p_note, 300),
         accept_code_hash = encode(sha256(convert_to(v_code, 'UTF8')), 'hex'), accept_code_expires_at = now() + interval '72 hours'
   WHERE id = d.id;
  PERFORM public.crm_delegation_log(d.id, p_salon, 'approved', NULL, p_note);
  RETURN jsonb_build_object('status', 'approved', 'accept_code', v_code, 'code_expires_at', now() + interval '72 hours');
END $$;

CREATE OR REPLACE FUNCTION public.crm_delegation_revoke(p_delegation uuid, p_reason text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE d crm_delegations;
BEGIN
  SELECT * INTO d FROM crm_delegations WHERE id = p_delegation FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'delegation_not_found'; END IF;
  -- Gestor do estabelecimento ou a própria conta autorizada (abrir mão da concessão).
  IF NOT (public.tenant_can_manage(d.salon_id) OR (auth.uid() IS NOT NULL AND d.delegate_user_id = auth.uid())) THEN
    RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501';
  END IF;
  IF length(btrim(coalesce(p_reason, ''))) < 3 THEN RAISE EXCEPTION 'reason_required'; END IF;
  IF d.status IN ('rejected','revoked') THEN RETURN jsonb_build_object('status', d.status, 'unchanged', true); END IF;
  UPDATE crm_delegations SET status = 'revoked', revoked_by = auth.uid(), revoked_at = now(), revoke_reason = left(btrim(p_reason), 300),
         accept_code_hash = NULL, accept_code_expires_at = NULL WHERE id = d.id;
  PERFORM public.crm_delegation_log(d.id, d.salon_id, 'revoked', NULL, p_reason);
  RETURN jsonb_build_object('status', 'revoked');
END $$;

-- Lista para a equipe (ficha do cliente): sem o hash do código.
CREATE OR REPLACE FUNCTION public.crm_delegations_for_client(p_salon uuid, p_client uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT public.salon_staff_can_read(p_salon) THEN RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501'; END IF;
  IF NOT EXISTS (SELECT 1 FROM clients WHERE id = p_client AND salon_id = p_salon) THEN RAISE EXCEPTION 'client_not_found'; END IF;
  RETURN coalesce((SELECT jsonb_agg(jsonb_build_object(
      'id', d.id, 'scope', d.scope, 'represented_client_id', d.represented_client_id, 'delegate_client_id', d.delegate_client_id,
      'represented_name', rc.name, 'delegate_name', dc.name, 'evidence', d.evidence,
      'status', CASE WHEN d.status = 'active' AND now() >= d.expires_at THEN 'expired' ELSE d.status END,
      'accepted', d.delegate_user_id IS NOT NULL, 'expires_at', d.expires_at, 'code_expires_at', d.accept_code_expires_at,
      'revoke_reason', d.revoke_reason, 'created_at', d.created_at) ORDER BY d.created_at DESC)
    FROM crm_delegations d JOIN clients rc ON rc.id = d.represented_client_id JOIN clients dc ON dc.id = d.delegate_client_id
   WHERE d.salon_id = p_salon AND (d.represented_client_id = p_client OR d.delegate_client_id = p_client)), '[]'::jsonb);
END $$;

-- ---------------------------------------------------------------- pessoa autorizada (conta autenticada)
CREATE OR REPLACE FUNCTION public.crm_delegation_accept(p_code text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE d crm_delegations; v_hash text;
BEGIN
  IF auth.uid() IS NULL OR NOT EXISTS (SELECT 1 FROM auth.users u WHERE u.id = auth.uid() AND u.email_confirmed_at IS NOT NULL) THEN
    RAISE EXCEPTION 'verified_account_required' USING ERRCODE = '42501';
  END IF;
  IF (SELECT count(*) FROM crm_delegation_accept_attempts WHERE user_id = auth.uid() AND NOT ok AND created_at > now() - interval '1 hour') >= 10 THEN
    RAISE EXCEPTION 'too_many_attempts';
  END IF;
  v_hash := encode(sha256(convert_to(upper(btrim(coalesce(p_code, ''))), 'UTF8')), 'hex');
  SELECT * INTO d FROM crm_delegations WHERE accept_code_hash = v_hash FOR UPDATE;
  IF NOT FOUND OR d.status <> 'approved' OR d.accept_code_expires_at <= now() OR now() >= d.expires_at THEN
    INSERT INTO crm_delegation_accept_attempts(user_id, ok) VALUES (auth.uid(), false);
    RETURN jsonb_build_object('ok', false, 'reason', 'invalid_or_expired_code');
  END IF;
  UPDATE crm_delegations SET status = 'active', delegate_user_id = auth.uid(), accepted_at = now(),
         accept_code_hash = NULL, accept_code_expires_at = NULL WHERE id = d.id;
  INSERT INTO crm_delegation_accept_attempts(user_id, ok) VALUES (auth.uid(), true);
  PERFORM public.crm_delegation_log(d.id, d.salon_id, 'accepted');
  RETURN jsonb_build_object('ok', true, 'delegation_id', d.id, 'scope', d.scope);
END $$;

-- Minhas concessões (dados mínimos): primeiro nome do representado, estabelecimento, finalidade, validade.
CREATE OR REPLACE FUNCTION public.my_delegations()
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT coalesce(jsonb_agg(jsonb_build_object('id', d.id, 'scope', d.scope, 'salon_name', s.name,
           'represented', split_part(btrim(c.name), ' ', 1), 'expires_at', d.expires_at) ORDER BY d.expires_at), '[]'::jsonb)
    FROM crm_delegations d JOIN salons s ON s.id = d.salon_id JOIN clients c ON c.id = d.represented_client_id
   WHERE auth.uid() IS NOT NULL AND d.delegate_user_id = auth.uid()
     AND EXISTS (SELECT 1 FROM public.crm_delegation_usable(d.id, d.scope));
$$;

CREATE OR REPLACE FUNCTION public.delegated_services(p_delegation uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE d crm_delegations;
BEGIN
  SELECT * INTO d FROM public.crm_delegation_usable(p_delegation, 'book');
  IF NOT FOUND THEN RAISE EXCEPTION 'delegation_not_usable' USING ERRCODE = '42501'; END IF;
  RETURN jsonb_build_object(
    'services', coalesce((SELECT jsonb_agg(jsonb_build_object('id', id, 'name', name, 'duration', duration_minutes) ORDER BY name)
                  FROM services WHERE salon_id = d.salon_id AND coalesce(is_active, true)), '[]'::jsonb),
    'professionals', coalesce((SELECT jsonb_agg(jsonb_build_object('id', id, 'name', name) ORDER BY name)
                  FROM professionals WHERE salon_id = d.salon_id AND coalesce(is_active, true)), '[]'::jsonb));
END $$;

-- Horários pela grade oficial (mesmo motor de todos os canais), depois de validar a concessão.
CREATE OR REPLACE FUNCTION public.delegated_slots(p_delegation uuid, p_professional uuid, p_service uuid, p_date date)
RETURNS text[] LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE d crm_delegations;
BEGIN
  SELECT * INTO d FROM public.crm_delegation_usable(p_delegation, 'book');
  IF NOT FOUND THEN RAISE EXCEPTION 'delegation_not_usable' USING ERRCODE = '42501'; END IF;
  RETURN public.get_available_time_slots(d.salon_id, p_professional, p_service, p_date);
END $$;

-- Agendar em nome da pessoa representada. Contato do agendamento: telefone do representado; sem telefone válido,
-- o da pessoa autorizada só se ela também tiver concessão "notices" ativa. Grade, preço e conflito: book_public_appointment.
CREATE OR REPLACE FUNCTION public.delegated_book(p_delegation uuid, p_professional uuid, p_service uuid, p_date date, p_start time, p_request_key text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE d crm_delegations; rc clients; dc clients; v_phone text; r jsonb; v_appt uuid;
BEGIN
  SELECT * INTO d FROM public.crm_delegation_usable(p_delegation, 'book');
  IF NOT FOUND THEN RAISE EXCEPTION 'delegation_not_usable' USING ERRCODE = '42501'; END IF;
  SELECT * INTO rc FROM clients WHERE id = d.represented_client_id;
  SELECT * INTO dc FROM clients WHERE id = d.delegate_client_id;
  v_phone := CASE WHEN coalesce(rc.phone, '') ~ '^[0-9+() -]{8,25}$' THEN rc.phone END;
  IF v_phone IS NULL THEN
    IF coalesce(dc.phone, '') ~ '^[0-9+() -]{8,25}$' AND EXISTS (
         SELECT 1 FROM crm_delegations n WHERE n.salon_id = d.salon_id AND n.represented_client_id = d.represented_client_id
            AND n.delegate_client_id = d.delegate_client_id AND n.scope = 'notices'
            AND EXISTS (SELECT 1 FROM public.crm_delegation_usable(n.id, 'notices'))) THEN
      v_phone := dc.phone;
    ELSE
      RAISE EXCEPTION 'contact_phone_required';
    END IF;
  END IF;
  r := public.book_public_appointment(d.salon_id, p_professional, ARRAY[p_service], NULL, p_date, p_start,
         rc.name, v_phone, NULL, 'Agendado por pessoa autorizada', p_request_key);
  v_appt := (r->>'id')::uuid;
  IF NOT coalesce((r->>'duplicate')::boolean, false) THEN
    PERFORM set_config('agenda.multi_booking', 'on', true); -- só vincula o cadastro; grade já validada
    UPDATE appointments SET client_id = d.represented_client_id WHERE id = v_appt AND client_id IS NULL;
    PERFORM set_config('agenda.multi_booking', 'off', true);
    PERFORM public.crm_delegation_log(d.id, d.salon_id, 'booked', v_appt, to_char(p_date, 'YYYY-MM-DD') || ' ' || to_char(p_start, 'HH24:MI'));
  END IF;
  RETURN jsonb_build_object('id', v_appt, 'status', r->>'status', 'duplicate', coalesce((r->>'duplicate')::boolean, false));
END $$;

-- Próximos agendamentos da pessoa representada (só data, hora, serviço e situação).
CREATE OR REPLACE FUNCTION public.delegated_upcoming(p_delegation uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE d crm_delegations;
BEGIN
  SELECT * INTO d FROM public.crm_delegation_usable(p_delegation, 'book');
  IF NOT FOUND THEN RAISE EXCEPTION 'delegation_not_usable' USING ERRCODE = '42501'; END IF;
  RETURN coalesce((SELECT jsonb_agg(jsonb_build_object('date', a.date, 'start_time', to_char(a.start_time, 'HH24:MI'),
            'service', s.name, 'status', a.status::text) ORDER BY a.date, a.start_time)
    FROM appointments a LEFT JOIN services s ON s.id = a.service_id
   WHERE a.salon_id = d.salon_id AND a.client_id = d.represented_client_id AND a.date >= current_date
     AND a.status::text IN ('pending','confirmed')), '[]'::jsonb);
END $$;

-- Avisos: a concessão é reconferida na leitura (equivale ao despacho); concessão revogada ou vencida não mostra nada.
CREATE OR REPLACE FUNCTION public.delegated_notices()
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT coalesce(jsonb_agg(jsonb_build_object('kind', n.kind, 'created_at', n.created_at, 'represented', split_part(btrim(c.name), ' ', 1),
           'date', a.date, 'start_time', to_char(a.start_time, 'HH24:MI'), 'service', s.name) ORDER BY n.created_at DESC), '[]'::jsonb)
    FROM crm_delegation_notices n
    JOIN crm_delegations d ON d.id = n.delegation_id
    JOIN clients c ON c.id = d.represented_client_id
    JOIN appointments a ON a.id = n.appointment_id AND a.salon_id = n.salon_id
    LEFT JOIN services s ON s.id = a.service_id
   WHERE auth.uid() IS NOT NULL AND d.delegate_user_id = auth.uid()
     AND EXISTS (SELECT 1 FROM public.crm_delegation_usable(d.id, 'notices'));
$$;

CREATE OR REPLACE FUNCTION public.crm_delegation_notice_trigger()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_kind text;
BEGIN
  BEGIN
    IF NEW.client_id IS NULL THEN RETURN NULL; END IF;
    v_kind := CASE
      WHEN TG_OP = 'INSERT' OR (TG_OP = 'UPDATE' AND OLD.client_id IS NULL) THEN 'booked'
      WHEN NEW.status::text = 'cancelled' AND OLD.status::text <> 'cancelled' THEN 'cancelled'
      WHEN NEW.date IS DISTINCT FROM OLD.date OR NEW.start_time IS DISTINCT FROM OLD.start_time THEN 'changed' END;
    IF v_kind IS NULL THEN RETURN NULL; END IF;
    INSERT INTO crm_delegation_notices(delegation_id, salon_id, appointment_id, kind)
    SELECT d.id, d.salon_id, NEW.id, v_kind FROM crm_delegations d
     WHERE d.salon_id = NEW.salon_id AND d.represented_client_id = NEW.client_id AND d.scope = 'notices'
       AND d.status = 'active' AND now() < d.expires_at
    ON CONFLICT DO NOTHING;
  EXCEPTION WHEN OTHERS THEN RAISE WARNING 'crm_delegation_notice: %', SQLERRM; -- nunca bloqueia o agendamento
  END;
  RETURN NULL;
END $$;
DROP TRIGGER IF EXISTS appointments_delegation_notice ON public.appointments;
CREATE TRIGGER appointments_delegation_notice AFTER INSERT OR UPDATE OF status, date, start_time, client_id ON public.appointments
  FOR EACH ROW EXECUTE FUNCTION public.crm_delegation_notice_trigger();

-- ---------------------------------------------------------------- permissões
ALTER TABLE public.crm_delegations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.crm_delegation_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.crm_delegation_notices ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.crm_delegation_accept_attempts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.crm_delegations, public.crm_delegation_events, public.crm_delegation_notices, public.crm_delegation_accept_attempts FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.crm_delegation_events TO authenticated;
GRANT ALL ON public.crm_delegations, public.crm_delegation_events, public.crm_delegation_notices, public.crm_delegation_accept_attempts TO service_role;
DROP POLICY IF EXISTS crm_delegation_events_read ON public.crm_delegation_events;
CREATE POLICY crm_delegation_events_read ON public.crm_delegation_events FOR SELECT TO authenticated USING (public.tenant_can_manage(salon_id));

REVOKE ALL ON FUNCTION public.crm_delegation_usable(uuid, text), public.crm_delegation_log(uuid, uuid, text, uuid, text),
  public.crm_delegation_notice_trigger() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.crm_delegation_request(uuid, uuid, uuid, text, text, timestamptz), public.crm_delegation_review(uuid, uuid, boolean, text),
  public.crm_delegation_revoke(uuid, text), public.crm_delegations_for_client(uuid, uuid), public.crm_delegation_accept(text), public.my_delegations(),
  public.delegated_services(uuid), public.delegated_slots(uuid, uuid, uuid, date), public.delegated_book(uuid, uuid, uuid, date, time, text),
  public.delegated_upcoming(uuid), public.delegated_notices() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.crm_delegation_request(uuid, uuid, uuid, text, text, timestamptz), public.crm_delegation_review(uuid, uuid, boolean, text),
  public.crm_delegation_revoke(uuid, text), public.crm_delegations_for_client(uuid, uuid), public.crm_delegation_accept(text), public.my_delegations(),
  public.delegated_services(uuid), public.delegated_slots(uuid, uuid, uuid, date), public.delegated_book(uuid, uuid, uuid, date, time, text),
  public.delegated_upcoming(uuid), public.delegated_notices() TO authenticated, service_role;

COMMIT;

-- Rollback (manual): DROP TRIGGER IF EXISTS appointments_delegation_notice ON public.appointments;
-- DROP FUNCTION IF EXISTS public.delegated_notices(), public.delegated_upcoming(uuid), public.delegated_book(uuid,uuid,uuid,date,time,text),
--   public.delegated_slots(uuid,uuid,uuid,date), public.delegated_services(uuid), public.my_delegations(), public.crm_delegation_accept(text),
--   public.crm_delegations_for_client(uuid,uuid), public.crm_delegation_revoke(uuid,text), public.crm_delegation_review(uuid,uuid,boolean,text),
--   public.crm_delegation_request(uuid,uuid,uuid,text,text,timestamptz), public.crm_delegation_notice_trigger(),
--   public.crm_delegation_log(uuid,uuid,text,uuid,text), public.crm_delegation_usable(uuid,text);
-- DROP TABLE IF EXISTS public.crm_delegation_accept_attempts, public.crm_delegation_notices, public.crm_delegation_events, public.crm_delegations;
