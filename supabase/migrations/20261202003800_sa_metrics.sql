-- Super Admin: painel de métricas da plataforma e ficha da empresa. Somente leitura.
--  * sa_platform_metrics(): números agregados (empresas, assinaturas, segmentos, adoção de módulos, uso em 30 dias).
--    Nada de nome, telefone ou e-mail de cliente final; só contagens.
--  * sa_company_sheet(p_salon): ficha de uma empresa (dados cadastrais do estabelecimento, assinatura, segmentos,
--    módulos ativos, uso por módulo, últimos 30 dias, suporte e histórico de configuração). Clientes só em contagem.
--  * Tabelas de módulos que ainda não existam no banco contam como zero (to_regclass), para a função servir em qualquer etapa.
-- Aditiva e idempotente.
BEGIN;

-- Contagem segura por salão em tabela opcional (só nomes fixos abaixo; nunca entrada do usuário).
CREATE OR REPLACE FUNCTION public.sa_count(p_table text, p_salon uuid, p_where text DEFAULT 'true')
RETURNS bigint LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE v bigint;
BEGIN
  IF p_table NOT IN ('quotes','work_orders','mb_memberships','fin_entries','client_documents','tabs','walkin_queue','group_sessions','resources','crm_tasks')
     OR to_regclass('public.' || p_table) IS NULL THEN RETURN 0; END IF;
  IF p_where NOT IN ('true', $w$status NOT IN ('cancelled','delivered')$w$, $w$status = 'active'$w$, $w$status = 'closed'$w$, $w$created_at >= now() - interval '30 days'$w$) THEN
    RAISE EXCEPTION 'invalid_filter';
  END IF;
  EXECUTE format('SELECT count(*) FROM public.%I WHERE %s AND ($1 IS NULL OR salon_id = $1)', p_table, p_where) INTO v USING p_salon;
  RETURN v;
END $$;

CREATE OR REPLACE FUNCTION public.sa_platform_metrics()
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE v_subs jsonb := '{}'::jsonb; v_month date := date_trunc('month', now())::date;
BEGIN
  PERFORM public.sa_require(NULL);
  IF to_regclass('public.subscriptions') IS NOT NULL THEN
    EXECUTE $q$SELECT coalesce(jsonb_object_agg(st, n), '{}'::jsonb) FROM (
      SELECT coalesce(s.status, 'sem_assinatura') st, count(*) n FROM public.salons x
        LEFT JOIN LATERAL (SELECT status FROM public.subscriptions WHERE salon_id = x.id ORDER BY created_at DESC NULLS LAST LIMIT 1) s ON true
       GROUP BY 1) t$q$ INTO v_subs;
  END IF;
  RETURN jsonb_build_object(
    'generated_at', now(),
    'companies', jsonb_build_object(
      'total', (SELECT count(*) FROM salons),
      'new_this_month', (SELECT count(*) FROM salons WHERE created_at >= v_month),
      'legacy', (SELECT count(*) FROM salons s WHERE NOT EXISTS (SELECT 1 FROM tenant_settings t WHERE t.salon_id = s.id AND t.primary_segment IS NOT NULL)),
      'multi_segment', (SELECT count(*) FROM (SELECT salon_id FROM tenant_segments GROUP BY salon_id HAVING count(*) > 1) m),
      'active_30d', (SELECT count(DISTINCT salon_id) FROM appointments WHERE created_at >= now() - interval '30 days')),
    'subscriptions', v_subs,
    'segments', coalesce((SELECT jsonb_agg(jsonb_build_object('key', b.key, 'label', b.label, 'family', b.family,
        'primary', (SELECT count(*) FROM tenant_settings t WHERE t.primary_segment = b.key),
        'total', (SELECT count(*) FROM tenant_segments t WHERE t.segment_key = b.key)) ORDER BY b.family, b.label)
      FROM business_segments b), '[]'::jsonb),
    'modules', coalesce((SELECT jsonb_agg(jsonb_build_object('key', m.key, 'label', m.label, 'status', m.status,
        'companies', (SELECT count(*) FROM salons s WHERE m.key = ANY (public.tenant_active_modules(s.id)))) ORDER BY m.label)
      FROM business_modules m WHERE m.status IN ('available','beta') AND NOT m.is_core), '[]'::jsonb),
    'usage_30d', jsonb_build_object(
      'appointments', (SELECT count(*) FROM appointments WHERE created_at >= now() - interval '30 days'),
      'clients_new', (SELECT count(*) FROM clients WHERE created_at >= now() - interval '30 days'),
      'quotes', public.sa_count('quotes', NULL, $w$created_at >= now() - interval '30 days'$w$),
      'work_orders', public.sa_count('work_orders', NULL, $w$created_at >= now() - interval '30 days'$w$),
      'documents', public.sa_count('client_documents', NULL, $w$created_at >= now() - interval '30 days'$w$),
      'tabs_closed', public.sa_count('tabs', NULL, $w$status = 'closed'$w$),
      'walkins', public.sa_count('walkin_queue', NULL, $w$created_at >= now() - interval '30 days'$w$)),
    'support', jsonb_build_object(
      'active', CASE WHEN to_regclass('public.support_sessions') IS NULL THEN 0 ELSE (SELECT count(*) FROM support_sessions WHERE status = 'active' AND expires_at > now()) END,
      'pending', CASE WHEN to_regclass('public.support_sessions') IS NULL THEN 0 ELSE (SELECT count(*) FROM support_sessions WHERE status = 'pending') END));
END $$;

CREATE OR REPLACE FUNCTION public.sa_company_sheet(p_salon uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE s salons; v_sub jsonb; v_owner text;
BEGIN
  PERFORM public.sa_require(NULL);
  SELECT * INTO s FROM salons WHERE id = p_salon;
  IF NOT FOUND THEN RAISE EXCEPTION 'salon_not_found'; END IF;
  IF to_regclass('public.subscriptions') IS NOT NULL THEN
    EXECUTE $q$SELECT to_jsonb(x) FROM (SELECT status, plan_id, plan_name, trial_end_date, current_period_end, next_payment_date, cancelled_at, created_at
      FROM public.subscriptions WHERE salon_id = $1 ORDER BY created_at DESC NULLS LAST LIMIT 1) x$q$ INTO v_sub USING p_salon;
  END IF;
  SELECT email INTO v_owner FROM auth.users WHERE id = s.owner_id;
  RETURN jsonb_build_object(
    'company', jsonb_build_object('id', s.id, 'name', s.name, 'created_at', s.created_at, 'timezone', s.timezone,
      'owner_email', v_owner, 'public_booking_enabled', s.public_booking_enabled),
    'subscription', v_sub,
    'config', public.sa_tenant_config(p_salon),
    'counts', jsonb_build_object(
      'clients', (SELECT count(*) FROM clients WHERE salon_id = p_salon),
      'professionals', (SELECT count(*) FROM professionals WHERE salon_id = p_salon),
      'services', (SELECT count(*) FROM services WHERE salon_id = p_salon),
      'appointments_total', (SELECT count(*) FROM appointments WHERE salon_id = p_salon),
      'appointments_30d', (SELECT count(*) FROM appointments WHERE salon_id = p_salon AND created_at >= now() - interval '30 days'),
      'appointments_next_7d', (SELECT count(*) FROM appointments WHERE salon_id = p_salon AND status::text IN ('pending','confirmed')
                                  AND date BETWEEN (now() AT TIME ZONE coalesce(s.timezone, 'America/Sao_Paulo'))::date
                                              AND (now() AT TIME ZONE coalesce(s.timezone, 'America/Sao_Paulo'))::date + 7),
      'last_appointment_created_at', (SELECT max(created_at) FROM appointments WHERE salon_id = p_salon)),
    'modules_usage', jsonb_build_object(
      'quotes', public.sa_count('quotes', p_salon), 'work_orders_open', public.sa_count('work_orders', p_salon, $w$status NOT IN ('cancelled','delivered')$w$),
      'memberships_active', public.sa_count('mb_memberships', p_salon, $w$status = 'active'$w$), 'fin_entries', public.sa_count('fin_entries', p_salon),
      'documents', public.sa_count('client_documents', p_salon), 'tabs_closed', public.sa_count('tabs', p_salon, $w$status = 'closed'$w$),
      'walkins_30d', public.sa_count('walkin_queue', p_salon, $w$created_at >= now() - interval '30 days'$w$),
      'resources', public.sa_count('resources', p_salon), 'crm_tasks', public.sa_count('crm_tasks', p_salon)),
    'support', CASE WHEN to_regclass('public.support_sessions') IS NULL THEN '[]'::jsonb ELSE coalesce((SELECT jsonb_agg(jsonb_build_object(
        'status', status, 'reason', reason, 'created_at', created_at, 'expires_at', expires_at, 'ended_at', ended_at) ORDER BY created_at DESC)
      FROM (SELECT * FROM support_sessions WHERE salon_id = p_salon ORDER BY created_at DESC LIMIT 10) x), '[]'::jsonb) END);
END $$;

REVOKE ALL ON FUNCTION public.sa_count(text, uuid, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.sa_count(text, uuid, text) TO service_role;
REVOKE ALL ON FUNCTION public.sa_platform_metrics(), public.sa_company_sheet(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.sa_platform_metrics(), public.sa_company_sheet(uuid) TO authenticated, service_role;

COMMIT;

-- Rollback (manual): DROP FUNCTION public.sa_company_sheet(uuid), public.sa_platform_metrics(), public.sa_count(text, uuid, text);
