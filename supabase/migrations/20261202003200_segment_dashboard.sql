-- Indicadores por segmento para o painel inicial. Só leitura, só o que o salão tem, só módulos ativos.
--  * dash_segment_metrics(p_salon, p_context): devolve blocos { key, value, label?, href } calculados de tabelas reais.
--    Cada bloco só aparece se o módulo correspondente estiver ativo (tenant_has_module) — widget sem função não aparece.
--  * Contexto 'all' ou um segmento ativo da empresa: com segmento, devolve só os blocos daquele segmento + agenda.
--  * Nada clínico: contagens operacionais (agenda, OS, orçamentos, turmas, estoque, contas). Equipe do salão lê;
--    valores em dinheiro só para dono/administrador.
-- Aditiva e idempotente.
BEGIN;

CREATE OR REPLACE FUNCTION public.dash_segment_metrics(p_salon uuid, p_context text DEFAULT 'all')
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_out jsonb := '[]'::jsonb;
  v_manager boolean := public.tenant_can_manage(p_salon);
  v_mods text[] := public.tenant_active_modules(p_salon);
  v_ctx_mods text[];
  v_n bigint; v_m bigint;
  has_mod boolean;
BEGIN
  IF NOT public.salon_staff_can_read(p_salon) THEN RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501'; END IF;
  -- Contexto: precisa ser um segmento da empresa; senão, visão geral.
  IF p_context IS NOT NULL AND p_context <> 'all' THEN
    IF NOT EXISTS (SELECT 1 FROM tenant_segments WHERE salon_id = p_salon AND segment_key = p_context) THEN p_context := 'all';
    ELSE SELECT array_agg(module_key) INTO v_ctx_mods FROM segment_modules WHERE segment_key = p_context;
    END IF;
  END IF;

  -- Agenda (núcleo): hoje e aguardando confirmação.
  SELECT count(*) FILTER (WHERE date = current_date AND status IN ('pending','confirmed','completed')),
         count(*) FILTER (WHERE date >= current_date AND status = 'pending')
    INTO v_n, v_m FROM appointments WHERE salon_id = p_salon;
  v_out := v_out || jsonb_build_array(jsonb_build_object('key', 'appointments_today', 'value', v_n, 'href', '/admin/appointments'),
                                      jsonb_build_object('key', 'appointments_pending', 'value', v_m, 'href', '/admin/appointments'));

  -- Ordens de serviço: abertas, prontas para entrega.
  has_mod := 'ordens_servico' = ANY (v_mods) AND (v_ctx_mods IS NULL OR 'ordens_servico' = ANY (v_ctx_mods));
  IF has_mod AND to_regclass('public.work_orders') IS NOT NULL THEN
    EXECUTE $q$SELECT count(*) FILTER (WHERE status IN ('open','in_progress','waiting_parts','waiting_client')), count(*) FILTER (WHERE status = 'ready')
      FROM public.work_orders WHERE salon_id = $1$q$ INTO v_n, v_m USING p_salon;
    v_out := v_out || jsonb_build_array(jsonb_build_object('key', 'work_orders_open', 'value', v_n, 'href', '/admin/work-orders'),
                                        jsonb_build_object('key', 'work_orders_ready', 'value', v_m, 'href', '/admin/work-orders'));
  END IF;

  -- Orçamentos aguardando o cliente.
  has_mod := 'orcamentos' = ANY (v_mods) AND (v_ctx_mods IS NULL OR 'orcamentos' = ANY (v_ctx_mods));
  IF has_mod AND to_regclass('public.quotes') IS NOT NULL THEN
    EXECUTE $q$SELECT count(*) FROM public.quotes WHERE salon_id = $1 AND status = 'sent' AND (token_expires_at IS NULL OR token_expires_at >= now())$q$ INTO v_n USING p_salon;
    v_out := v_out || jsonb_build_array(jsonb_build_object('key', 'quotes_waiting', 'value', v_n, 'href', '/admin/quotes'));
  END IF;

  -- Turmas de hoje e vagas livres.
  has_mod := 'turmas' = ANY (v_mods) AND (v_ctx_mods IS NULL OR 'turmas' = ANY (v_ctx_mods));
  IF has_mod AND to_regclass('public.group_sessions') IS NOT NULL THEN
    EXECUTE $q$SELECT count(*), coalesce(sum(g.capacity - (SELECT count(*) FROM public.group_enrollments e WHERE e.session_id = g.id AND e.status IN ('enrolled','attended'))), 0)
      FROM public.group_sessions g WHERE g.salon_id = $1 AND g.session_date = current_date AND g.status = 'scheduled'$q$ INTO v_n, v_m USING p_salon;
    v_out := v_out || jsonb_build_array(jsonb_build_object('key', 'classes_today', 'value', v_n, 'href', '/admin/groups'),
                                        jsonb_build_object('key', 'class_spots', 'value', v_m, 'href', '/admin/groups'));
  END IF;

  -- Matrículas ativas.
  has_mod := 'matriculas' = ANY (v_mods) AND (v_ctx_mods IS NULL OR 'matriculas' = ANY (v_ctx_mods));
  IF has_mod AND to_regclass('public.mb_memberships') IS NOT NULL THEN
    EXECUTE $q$SELECT count(*) FROM public.mb_memberships WHERE salon_id = $1 AND status = 'active'$q$ INTO v_n USING p_salon;
    v_out := v_out || jsonb_build_array(jsonb_build_object('key', 'members_active', 'value', v_n, 'href', '/admin/memberships'));
  END IF;

  -- Recepção: aguardando atendimento agora.
  has_mod := 'recepcao' = ANY (v_mods) AND (v_ctx_mods IS NULL OR 'recepcao' = ANY (v_ctx_mods));
  IF has_mod AND to_regclass('public.appointment_checkins') IS NOT NULL THEN
    EXECUTE $q$SELECT count(*) FROM public.appointment_checkins c JOIN public.appointments a ON a.id = c.appointment_id
      WHERE c.salon_id = $1 AND c.stage IN ('arrived','waiting') AND a.date = current_date$q$ INTO v_n USING p_salon;
    v_out := v_out || jsonb_build_array(jsonb_build_object('key', 'reception_waiting', 'value', v_n, 'href', '/admin/reception'));
  END IF;

  -- Estoque (só gestão): itens para repor.
  has_mod := 'estoque' = ANY (v_mods) AND (v_ctx_mods IS NULL OR 'estoque' = ANY (v_ctx_mods));
  IF v_manager AND has_mod THEN
    SELECT count(*) INTO v_n FROM products WHERE salon_id = p_salon AND min_stock > 0 AND coalesce(stock, 0) <= min_stock;
    v_out := v_out || jsonb_build_array(jsonb_build_object('key', 'stock_low', 'value', v_n, 'href', '/admin/inventory'));
  END IF;

  -- Financeiro completo (só gestão, compartilhado entre segmentos): a receber vencido.
  IF v_manager AND 'financeiro_completo' = ANY (v_mods) AND to_regclass('public.fin_installments') IS NOT NULL THEN
    EXECUTE $q$SELECT coalesce(sum(i.amount_cents - i.paid_cents), 0) FROM public.fin_installments i JOIN public.fin_entries e ON e.id = i.entry_id
      WHERE i.salon_id = $1 AND e.kind = 'receivable' AND i.status IN ('open','partial') AND i.due_date < current_date$q$ INTO v_n USING p_salon;
    v_out := v_out || jsonb_build_array(jsonb_build_object('key', 'receivable_overdue_cents', 'value', v_n, 'href', '/admin/finance', 'money', true));
  END IF;

  RETURN jsonb_build_object('context', coalesce(p_context, 'all'), 'metrics', v_out);
END $$;

REVOKE ALL ON FUNCTION public.dash_segment_metrics(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.dash_segment_metrics(uuid, text) TO authenticated;

COMMIT;

-- Rollback: DROP FUNCTION public.dash_segment_metrics(uuid, text);
