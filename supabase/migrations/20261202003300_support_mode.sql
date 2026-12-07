-- Modo suporte do Super Admin. Sem senha, sem token e sem sessão do cliente; nunca escreve em nome da empresa.
--  * Pré-visualização (sa_support_preview): configuração efetiva (segmentos, módulos, menu, terminologia) e contagens
--    agregadas. Nenhum dado pessoal. Não precisa de autorização da empresa.
--  * Sessão autorizada (support_sessions): o Super Admin pede com motivo e prazo (até 4 h); o dono ou administrador da empresa
--    aprova ou recusa no painel; qualquer um dos dois encerra. Enquanto ativa e dentro do prazo, sa_support_view devolve
--    só dados operacionais MASCARADOS (iniciais, telefone parcial, horários). Nunca prontuário, documentos, finanças ou fotos.
--  * Tudo fica em support_events (imutável): pedido, aprovação, recusa, cada consulta, encerramento.
-- Aditiva e idempotente.
BEGIN;

CREATE TABLE IF NOT EXISTS public.support_sessions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  salon_id uuid NOT NULL REFERENCES public.salons(id) ON DELETE CASCADE,
  requested_by uuid NOT NULL,
  reason text NOT NULL CHECK (length(btrim(reason)) BETWEEN 10 AND 300),
  scope text NOT NULL DEFAULT 'read_masked' CHECK (scope IN ('read_masked')),
  minutes int NOT NULL CHECK (minutes BETWEEN 15 AND 240),
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','active','denied','ended','expired')),
  decided_by uuid,
  decided_at timestamptz,
  expires_at timestamptz,
  ended_by uuid,
  ended_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS support_sessions_salon ON public.support_sessions(salon_id, created_at DESC);
-- Uma sessão pendente ou ativa por empresa.
CREATE UNIQUE INDEX IF NOT EXISTS support_sessions_one_open ON public.support_sessions(salon_id) WHERE status IN ('pending','active');

CREATE TABLE IF NOT EXISTS public.support_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  session_id uuid REFERENCES public.support_sessions(id) ON DELETE CASCADE,
  salon_id uuid NOT NULL,
  actor uuid,
  action text NOT NULL CHECK (action IN ('requested','approved','denied','viewed','ended','expired','previewed')),
  detail text CHECK (detail IS NULL OR length(detail) <= 300),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS support_events_salon ON public.support_events(salon_id, created_at DESC);
DROP TRIGGER IF EXISTS support_events_immutable ON public.support_events;
CREATE TRIGGER support_events_immutable BEFORE UPDATE OR DELETE ON public.support_events FOR EACH ROW EXECUTE FUNCTION public.audit_immutable();

-- Máscaras --------------------------------------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.support_mask_name(p text) RETURNS text LANGUAGE sql IMMUTABLE AS $$
  SELECT coalesce(string_agg(left(w, 1) || '.', ' '), '—') FROM regexp_split_to_table(btrim(coalesce(p, '')), '\s+') w WHERE w <> '';
$$;
CREATE OR REPLACE FUNCTION public.support_mask_phone(p text) RETURNS text LANGUAGE sql IMMUTABLE AS $$
  SELECT CASE WHEN length(regexp_replace(coalesce(p, ''), '\D', '', 'g')) >= 4 THEN '••••' || right(regexp_replace(p, '\D', '', 'g'), 2) ELSE '—' END;
$$;

-- Expira sessões vencidas (chamado pelas RPCs; sem cron).
CREATE OR REPLACE FUNCTION public.support_expire(p_salon uuid) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE s support_sessions;
BEGIN
  FOR s IN SELECT * FROM support_sessions WHERE salon_id = p_salon AND status = 'active' AND expires_at < now() FOR UPDATE LOOP
    UPDATE support_sessions SET status = 'expired', ended_at = s.expires_at WHERE id = s.id;
    INSERT INTO support_events(session_id, salon_id, action) VALUES (s.id, p_salon, 'expired');
  END LOOP;
  UPDATE support_sessions SET status = 'expired' WHERE salon_id = p_salon AND status = 'pending' AND created_at < now() - interval '24 hours';
END $$;

-- Super Admin ----------------------------------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.sa_support_preview(p_salon uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v jsonb;
BEGIN
  PERFORM public.sa_require(NULL);
  IF NOT EXISTS (SELECT 1 FROM salons WHERE id = p_salon) THEN RAISE EXCEPTION 'salon_not_found'; END IF;
  SELECT jsonb_build_object(
    'salon', (SELECT name FROM salons WHERE id = p_salon),
    'primary_segment', (SELECT primary_segment FROM tenant_settings WHERE salon_id = p_salon),
    'secondary_segments', coalesce((SELECT jsonb_agg(segment_key ORDER BY segment_key) FROM tenant_segments WHERE salon_id = p_salon AND NOT is_primary), '[]'::jsonb),
    'active_modules', to_jsonb(public.tenant_active_modules(p_salon)),
    'module_overrides', coalesce((SELECT jsonb_agg(jsonb_build_object('key', module_key, 'enabled', enabled, 'grantedByPlatform', granted_by_platform) ORDER BY module_key) FROM tenant_modules WHERE salon_id = p_salon), '[]'::jsonb),
    'counts', jsonb_build_object(
      'clients', (SELECT count(*) FROM clients WHERE salon_id = p_salon),
      'services', (SELECT count(*) FROM services WHERE salon_id = p_salon),
      'professionals', (SELECT count(*) FROM professionals WHERE salon_id = p_salon),
      'appointments_30d', (SELECT count(*) FROM appointments WHERE salon_id = p_salon AND date >= current_date - 30)),
    'support', (SELECT jsonb_build_object('id', id, 'status', status, 'expires_at', expires_at) FROM support_sessions WHERE salon_id = p_salon AND status IN ('pending','active')))
  INTO v;
  INSERT INTO support_events(salon_id, actor, action) VALUES (p_salon, auth.uid(), 'previewed');
  RETURN v;
END $$;

CREATE OR REPLACE FUNCTION public.sa_support_request(p_salon uuid, p_reason text, p_minutes int DEFAULT 60)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_id uuid;
BEGIN
  PERFORM public.sa_require(NULL);
  IF p_reason IS NULL OR length(btrim(p_reason)) NOT BETWEEN 10 AND 300 THEN RAISE EXCEPTION 'reason_required'; END IF;
  IF coalesce(p_minutes, 0) NOT BETWEEN 15 AND 240 THEN RAISE EXCEPTION 'invalid_duration'; END IF;
  IF NOT EXISTS (SELECT 1 FROM salons WHERE id = p_salon) THEN RAISE EXCEPTION 'salon_not_found'; END IF;
  PERFORM public.support_expire(p_salon);
  IF EXISTS (SELECT 1 FROM support_sessions WHERE salon_id = p_salon AND status IN ('pending','active')) THEN RAISE EXCEPTION 'support_already_open'; END IF;
  INSERT INTO support_sessions(salon_id, requested_by, reason, minutes) VALUES (p_salon, auth.uid(), btrim(p_reason), p_minutes) RETURNING id INTO v_id;
  INSERT INTO support_events(session_id, salon_id, actor, action, detail) VALUES (v_id, p_salon, auth.uid(), 'requested', left(btrim(p_reason), 300));
  RETURN v_id;
END $$;

-- Leitura mascarada: só com sessão aprovada e no prazo. Cada consulta fica registrada.
CREATE OR REPLACE FUNCTION public.sa_support_view(p_salon uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE s support_sessions;
BEGIN
  PERFORM public.sa_require(NULL);
  PERFORM public.support_expire(p_salon);
  SELECT * INTO s FROM support_sessions WHERE salon_id = p_salon AND status = 'active' AND expires_at >= now();
  -- Sem sessão válida: não lança erro (o erro desfaria a expiração recém-gravada); devolve recusa explícita.
  IF NOT FOUND THEN RETURN jsonb_build_object('authorized', false); END IF;
  INSERT INTO support_events(session_id, salon_id, actor, action) VALUES (s.id, p_salon, auth.uid(), 'viewed');
  RETURN jsonb_build_object('authorized', true, 'session', jsonb_build_object('id', s.id, 'expires_at', s.expires_at, 'scope', s.scope),
    'upcoming', coalesce((SELECT jsonb_agg(jsonb_build_object('date', a.date, 'start', a.start_time, 'status', a.status,
        'service', sv.name, 'professional', p.name, 'client', public.support_mask_name(coalesce(c.name, a.client_name)),
        'phone', public.support_mask_phone(coalesce(c.phone, a.client_phone))) ORDER BY a.date, a.start_time)
      FROM (SELECT * FROM appointments WHERE salon_id = p_salon AND date BETWEEN current_date AND current_date + 7 ORDER BY date, start_time LIMIT 50) a
      LEFT JOIN clients c ON c.id = a.client_id LEFT JOIN services sv ON sv.id = a.service_id LEFT JOIN professionals p ON p.id = a.professional_id), '[]'::jsonb),
    'services', coalesce((SELECT jsonb_agg(jsonb_build_object('name', name, 'duration', duration_minutes, 'active', is_active) ORDER BY name) FROM services WHERE salon_id = p_salon), '[]'::jsonb));
END $$;

CREATE OR REPLACE FUNCTION public.sa_support_end(p_salon uuid)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE s support_sessions;
BEGIN
  PERFORM public.sa_require(NULL);
  SELECT * INTO s FROM support_sessions WHERE salon_id = p_salon AND status IN ('pending','active') FOR UPDATE;
  IF NOT FOUND THEN RETURN false; END IF;
  UPDATE support_sessions SET status = 'ended', ended_by = auth.uid(), ended_at = now() WHERE id = s.id;
  INSERT INTO support_events(session_id, salon_id, actor, action, detail) VALUES (s.id, p_salon, auth.uid(), 'ended', 'Encerrada pelo suporte');
  RETURN true;
END $$;

-- Empresa --------------------------------------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.support_status(p_salon uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT public.tenant_can_manage(p_salon) THEN RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501'; END IF;
  PERFORM public.support_expire(p_salon);
  RETURN jsonb_build_object(
    'open', (SELECT jsonb_build_object('id', id, 'status', status, 'reason', reason, 'minutes', minutes, 'expires_at', expires_at, 'created_at', created_at)
             FROM support_sessions WHERE salon_id = p_salon AND status IN ('pending','active')),
    'history', coalesce((SELECT jsonb_agg(jsonb_build_object('action', action, 'at', created_at, 'detail', detail) ORDER BY created_at DESC)
      FROM (SELECT * FROM support_events WHERE salon_id = p_salon AND action <> 'previewed' ORDER BY created_at DESC LIMIT 30) x), '[]'::jsonb));
END $$;

CREATE OR REPLACE FUNCTION public.support_decide(p_salon uuid, p_session uuid, p_approve boolean)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE s support_sessions;
BEGIN
  IF NOT public.tenant_can_manage(p_salon) THEN RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501'; END IF;
  SELECT * INTO s FROM support_sessions WHERE id = p_session AND salon_id = p_salon FOR UPDATE;
  IF NOT FOUND OR s.status <> 'pending' THEN RAISE EXCEPTION 'support_not_pending'; END IF;
  IF p_approve THEN
    UPDATE support_sessions SET status = 'active', decided_by = auth.uid(), decided_at = now(), expires_at = now() + make_interval(mins => s.minutes) WHERE id = s.id;
  ELSE
    UPDATE support_sessions SET status = 'denied', decided_by = auth.uid(), decided_at = now() WHERE id = s.id;
  END IF;
  INSERT INTO support_events(session_id, salon_id, actor, action) VALUES (s.id, p_salon, auth.uid(), CASE WHEN p_approve THEN 'approved' ELSE 'denied' END);
  RETURN CASE WHEN p_approve THEN 'active' ELSE 'denied' END;
END $$;

CREATE OR REPLACE FUNCTION public.support_end(p_salon uuid)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE s support_sessions;
BEGIN
  IF NOT public.tenant_can_manage(p_salon) THEN RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501'; END IF;
  SELECT * INTO s FROM support_sessions WHERE salon_id = p_salon AND status = 'active' FOR UPDATE;
  IF NOT FOUND THEN RETURN false; END IF;
  UPDATE support_sessions SET status = 'ended', ended_by = auth.uid(), ended_at = now() WHERE id = s.id;
  INSERT INTO support_events(session_id, salon_id, actor, action, detail) VALUES (s.id, p_salon, auth.uid(), 'ended', 'Encerrada pela empresa');
  RETURN true;
END $$;

-- Permissões: tabelas só pelas RPCs.
ALTER TABLE public.support_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.support_events ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.support_sessions, public.support_events FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.support_sessions, public.support_events TO service_role;
REVOKE ALL ON FUNCTION public.support_expire(uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.sa_support_preview(uuid), public.sa_support_request(uuid, text, int), public.sa_support_view(uuid), public.sa_support_end(uuid),
  public.support_status(uuid), public.support_decide(uuid, uuid, boolean), public.support_end(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.sa_support_preview(uuid), public.sa_support_request(uuid, text, int), public.sa_support_view(uuid), public.sa_support_end(uuid),
  public.support_status(uuid), public.support_decide(uuid, uuid, boolean), public.support_end(uuid) TO authenticated;

COMMIT;

-- Rollback (manual; exportar support_events antes): DROP FUNCTION das RPCs acima e support_mask_*/support_expire;
--  DROP TABLE public.support_events, public.support_sessions;
