-- Serviço por segmento (empresa multissegmento): cada serviço pode dizer a qual atividade pertence.
--  * services.segment_key opcional (NULL = vale para todas as atividades; é o caso de todo serviço já existente).
--  * Só aceita segmento que a empresa tem (gatilho). Remover o segmento da empresa não apaga nem esconde o serviço:
--    ele passa a valer para todas (segment_key volta a NULL), sem mexer em agendamentos.
--  * services_for_context(salon, segment): serviços ativos daquele segmento + os gerais. Usado pelo WhatsApp e pelo painel.
-- Aditiva e idempotente. Nenhum serviço existente muda.
BEGIN;

ALTER TABLE public.services ADD COLUMN IF NOT EXISTS segment_key text;

CREATE OR REPLACE FUNCTION public.services_segment_guard() RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  IF NEW.segment_key IS NOT NULL AND NOT EXISTS (SELECT 1 FROM tenant_segments WHERE salon_id = NEW.salon_id AND segment_key = NEW.segment_key) THEN
    RAISE EXCEPTION 'segment_not_enabled';
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS services_segment_guard ON public.services;
CREATE TRIGGER services_segment_guard BEFORE INSERT OR UPDATE OF segment_key ON public.services FOR EACH ROW EXECUTE FUNCTION public.services_segment_guard();

-- Segmento removido da empresa: serviços dele voltam a ser gerais.
CREATE OR REPLACE FUNCTION public.tenant_segments_release_services() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  UPDATE services SET segment_key = NULL WHERE salon_id = OLD.salon_id AND segment_key = OLD.segment_key;
  RETURN OLD;
END $$;
DROP TRIGGER IF EXISTS tenant_segments_release_services ON public.tenant_segments;
CREATE TRIGGER tenant_segments_release_services AFTER DELETE ON public.tenant_segments FOR EACH ROW EXECUTE FUNCTION public.tenant_segments_release_services();

-- Serviços ativos de um contexto. p_segment NULL ou segmento que a empresa não tem = todos os ativos.
CREATE OR REPLACE FUNCTION public.services_for_context(p_salon uuid, p_segment text)
RETURNS TABLE (id uuid, name text, price numeric, duration_minutes int, segment_key text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT s.id, s.name, s.price, s.duration_minutes, s.segment_key FROM services s
   WHERE s.salon_id = p_salon AND s.is_active
     AND (p_segment IS NULL OR NOT EXISTS (SELECT 1 FROM tenant_segments t WHERE t.salon_id = p_salon AND t.segment_key = p_segment)
          OR s.segment_key IS NULL OR s.segment_key = p_segment)
   ORDER BY s.name;
$$;

-- Atividades que o atendente oferece: segmentos da empresa que têm ao menos um serviço ativo próprio.
CREATE OR REPLACE FUNCTION public.booking_segments(p_salon uuid)
RETURNS TABLE (segment_key text, label text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT t.segment_key, b.label FROM tenant_segments t JOIN business_segments b ON b.key = t.segment_key
   WHERE t.salon_id = p_salon AND EXISTS (SELECT 1 FROM services s WHERE s.salon_id = p_salon AND s.is_active AND s.segment_key = t.segment_key)
   ORDER BY t.is_primary DESC, b.label;
$$;

-- Dono/administrador define o segmento de um serviço (NULL = geral).
CREATE OR REPLACE FUNCTION public.set_service_segment(p_salon uuid, p_service uuid, p_segment text)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT public.tenant_can_manage(p_salon) THEN RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501'; END IF;
  UPDATE services SET segment_key = nullif(p_segment, '') WHERE id = p_service AND salon_id = p_salon;
  IF NOT FOUND THEN RAISE EXCEPTION 'service_not_found'; END IF;
  RETURN true;
END $$;

-- Sessões do robô: novo passo SELECT_SEGMENT (escolha da atividade). Mesma lista de 20261113000400 + o passo novo.
DO $c$
BEGIN
  IF to_regclass('public.whatsapp_chatbot_sessions') IS NOT NULL THEN
    ALTER TABLE public.whatsapp_chatbot_sessions DROP CONSTRAINT IF EXISTS whatsapp_chatbot_sessions_current_step_check;
    ALTER TABLE public.whatsapp_chatbot_sessions ADD CONSTRAINT whatsapp_chatbot_sessions_current_step_check CHECK (current_step = ANY (ARRAY[
      'IDLE','MAIN_MENU','SELECT_SEGMENT','SELECT_SERVICE','SELECT_PROFESSIONAL','SELECT_DATE','SELECT_TIME','CONFIRM_NAME','CONFIRM_BOOKING',
      'MY_APPOINTMENTS','APPOINTMENT_ACTIONS','CONFIRM_CANCEL_APPOINTMENT','RESCHEDULE_SELECT_DATE','RESCHEDULE_SELECT_TIME','HUMAN_HANDOFF',
      'RATE_APPOINTMENT','RATE_COMMENT','PAYMENT','CONFIRM_EMAIL','PACKAGES','PACKAGE_BUY']));
  END IF;
END $c$;

REVOKE ALL ON FUNCTION public.services_segment_guard(), public.tenant_segments_release_services() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.services_for_context(uuid, text), public.booking_segments(uuid), public.set_service_segment(uuid, uuid, text) FROM PUBLIC, anon;
-- Leitura pública só do que o link público já mostra (serviço ativo); o servidor do WhatsApp usa service_role.
GRANT EXECUTE ON FUNCTION public.services_for_context(uuid, text), public.booking_segments(uuid) TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.set_service_segment(uuid, uuid, text) TO authenticated;

COMMIT;

-- Rollback: DROP TRIGGER tenant_segments_release_services ON public.tenant_segments; DROP TRIGGER services_segment_guard ON public.services;
--  DROP FUNCTION das funções acima; ALTER TABLE public.services DROP COLUMN segment_key;
