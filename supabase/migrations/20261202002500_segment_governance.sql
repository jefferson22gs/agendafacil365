-- Governança de segmentos e módulos pelo Super Admin.
--  * Super Admin define segmento principal/secundários e libera/suspende módulos de QUALQUER empresa, sempre com motivo,
--    registrado em histórico imutável (tenant_config_audit). Nada é apagado: cadastros, atendimentos, pagamentos e
--    assinaturas não são tocados. Suspender módulo/segmento só bloqueia NOVAS escritas (políticas de 0600 e RPCs que
--    usam tenant_has_module); leitura do histórico pelo estabelecimento continua.
--  * Disponibilidade por plano: business_modules.plans (NULL = todos os planos, padrão de todos os módulos atuais).
--    Super Admin pode liberar módulo fora do plano (tenant_modules.granted_by_platform).
--  * Versão de template: tenant_settings.template_versions guarda a versão do segmento quando a empresa o recebeu.
--    Atualizar o template padrão (business_segments.config/version) não reaplica nada nas empresas existentes.
--  * Catálogo editável pelo Super Admin (catalog_audit). Módulo 'restricted' (clínico) não muda de estado sem revisão
--    regulatória; módulo sem tela (paths vazio) não pode ficar disponível.
--  * Super Admin não ganha acesso a dados clínicos: nenhuma função aqui lê registros de clientes/pacientes.
-- Aditiva e idempotente. Salões sem segmento (os 10 atuais) continuam no modo legado, com o mesmo conjunto de módulos.
BEGIN;

ALTER TABLE public.business_modules ADD COLUMN IF NOT EXISTS plans text[];
ALTER TABLE public.business_modules ADD COLUMN IF NOT EXISTS version int NOT NULL DEFAULT 1;
ALTER TABLE public.tenant_modules ADD COLUMN IF NOT EXISTS granted_by_platform boolean NOT NULL DEFAULT false;
ALTER TABLE public.tenant_settings ADD COLUMN IF NOT EXISTS template_versions jsonb NOT NULL DEFAULT '{}'::jsonb;

-- Plano vigente: assinatura mais recente do salão (NULL sem assinatura).
CREATE OR REPLACE FUNCTION public.tenant_plan(p_salon uuid)
RETURNS text LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE v text;
BEGIN
  IF to_regclass('public.subscriptions') IS NULL THEN RETURN NULL; END IF;
  EXECUTE 'SELECT plan_id FROM public.subscriptions WHERE salon_id = $1 ORDER BY created_at DESC NULLS LAST LIMIT 1' INTO v USING p_salon;
  RETURN v;
END $$;

-- Mesma regra de 0200 + filtro por plano. Com plans NULL em todos os módulos (estado atual), o resultado é idêntico.
CREATE OR REPLACE FUNCTION public.tenant_active_modules(p_salon uuid)
RETURNS text[] LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_primary text;
  v_on text[];
  v_removed int;
  v_plan text := public.tenant_plan(p_salon);
BEGIN
  SELECT primary_segment INTO v_primary FROM tenant_settings WHERE salon_id = p_salon;
  IF v_primary IS NULL THEN
    SELECT coalesce(array_agg(m.key ORDER BY m.key), '{}') INTO v_on FROM business_modules m
     WHERE m.status IN ('available','beta')
       AND (m.is_core OR NOT EXISTS (SELECT 1 FROM tenant_modules t WHERE t.salon_id = p_salon AND t.module_key = m.key AND NOT t.enabled))
       AND (m.is_core OR m.plans IS NULL OR cardinality(m.plans) = 0 OR v_plan = ANY (m.plans)
            OR EXISTS (SELECT 1 FROM tenant_modules t WHERE t.salon_id = p_salon AND t.module_key = m.key AND t.enabled AND t.granted_by_platform));
    -- Desligar um módulo derruba quem depende dele (ex.: sem orçamentos, sem ordens de serviço), como nos salões com segmento.
    LOOP
      SELECT coalesce(array_agg(k ORDER BY k), '{}') INTO v_on FROM unnest(v_on) k
       WHERE NOT EXISTS (SELECT 1 FROM module_dependencies d WHERE d.module_key = k AND NOT d.requires_key = ANY (v_on));
      EXIT WHEN NOT EXISTS (SELECT 1 FROM unnest(v_on) k JOIN module_dependencies d ON d.module_key = k WHERE NOT d.requires_key = ANY (v_on));
    END LOOP;
    RETURN v_on;
  END IF;

  WITH RECURSIVE seeds AS (
    SELECT sm.module_key AS key FROM tenant_segments ts JOIN segment_modules sm ON sm.segment_key = ts.segment_key WHERE ts.salon_id = p_salon
    UNION SELECT module_key FROM tenant_modules WHERE salon_id = p_salon AND enabled
    UNION SELECT key FROM business_modules WHERE is_core
  ), closure(key) AS (
    SELECT key FROM seeds
    UNION SELECT d.requires_key FROM module_dependencies d JOIN closure c ON c.key = d.module_key
  )
  SELECT array_agg(DISTINCT c.key) INTO v_on FROM closure c JOIN business_modules m ON m.key = c.key
   WHERE m.is_core OR (
     NOT EXISTS (SELECT 1 FROM tenant_modules t WHERE t.salon_id = p_salon AND t.module_key = c.key AND NOT t.enabled)
     AND (m.plans IS NULL OR cardinality(m.plans) = 0 OR v_plan = ANY (m.plans)
          OR EXISTS (SELECT 1 FROM tenant_modules t WHERE t.salon_id = p_salon AND t.module_key = c.key AND t.enabled AND t.granted_by_platform)));

  LOOP
    SELECT coalesce(array_agg(k ORDER BY k), '{}') INTO v_on FROM unnest(v_on) k
     WHERE NOT EXISTS (SELECT 1 FROM module_dependencies d WHERE d.module_key = k AND NOT d.requires_key = ANY (v_on));
    GET DIAGNOSTICS v_removed = ROW_COUNT;
    EXIT WHEN NOT EXISTS (SELECT 1 FROM unnest(v_on) k JOIN module_dependencies d ON d.module_key = k WHERE NOT d.requires_key = ANY (v_on));
  END LOOP;

  IF EXISTS (SELECT 1 FROM tenant_segments t JOIN business_segments s ON s.key = t.segment_key
             WHERE t.salon_id = p_salon AND s.regulated) THEN
    v_on := ARRAY(SELECT k FROM unnest(v_on) k WHERE k NOT IN ('cupons','fidelidade','marketing','galeria'));
  END IF;
  RETURN ARRAY(SELECT k FROM unnest(v_on) k JOIN business_modules m ON m.key = k WHERE m.status IN ('available','beta') ORDER BY k);
END $$;

-- Históricos imutáveis ---------------------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.tenant_config_audit (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  salon_id uuid NOT NULL REFERENCES public.salons(id) ON DELETE CASCADE,
  actor uuid,
  actor_role text NOT NULL CHECK (actor_role IN ('super_admin','owner')),
  action text NOT NULL CHECK (action IN ('set_segments','set_module','clear_module')),
  segment_key text,
  module_key text,
  reason text NOT NULL CHECK (length(reason) BETWEEN 5 AND 300),
  before jsonb NOT NULL,
  after jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS tenant_config_audit_salon ON public.tenant_config_audit(salon_id, created_at DESC);

CREATE TABLE IF NOT EXISTS public.catalog_audit (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  actor uuid,
  entity text NOT NULL CHECK (entity IN ('segment','module')),
  entity_key text NOT NULL,
  reason text NOT NULL CHECK (length(reason) BETWEEN 5 AND 300),
  before jsonb,
  after jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS catalog_audit_entity ON public.catalog_audit(entity, entity_key, created_at DESC);

CREATE OR REPLACE FUNCTION public.audit_immutable()
RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
BEGIN RAISE EXCEPTION 'history_immutable'; END $$;
DROP TRIGGER IF EXISTS tenant_config_audit_immutable ON public.tenant_config_audit;
CREATE TRIGGER tenant_config_audit_immutable BEFORE UPDATE OR DELETE ON public.tenant_config_audit FOR EACH ROW EXECUTE FUNCTION public.audit_immutable();
DROP TRIGGER IF EXISTS catalog_audit_immutable ON public.catalog_audit;
CREATE TRIGGER catalog_audit_immutable BEFORE UPDATE OR DELETE ON public.catalog_audit FOR EACH ROW EXECUTE FUNCTION public.audit_immutable();

-- Versão de template recebida por segmento: gravada uma única vez, quando o segmento entra na empresa.
CREATE OR REPLACE FUNCTION public.tenant_segments_template_version()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  UPDATE tenant_settings t SET template_versions = t.template_versions || jsonb_build_object(NEW.segment_key, s.version)
    FROM business_segments s
   WHERE t.salon_id = NEW.salon_id AND s.key = NEW.segment_key AND NOT (t.template_versions ? NEW.segment_key);
  RETURN NULL;
END $$;
DROP TRIGGER IF EXISTS tenant_segments_template_version ON public.tenant_segments;
CREATE TRIGGER tenant_segments_template_version AFTER INSERT ON public.tenant_segments
  FOR EACH ROW EXECUTE FUNCTION public.tenant_segments_template_version();

CREATE OR REPLACE FUNCTION public.sa_require(p_reason text)
RETURNS void LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT public.is_super_admin() THEN RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501'; END IF;
  IF p_reason IS NOT NULL AND length(btrim(p_reason)) NOT BETWEEN 5 AND 300 THEN RAISE EXCEPTION 'reason_required'; END IF;
END $$;

-- Fotografia da configuração (sem dados de clientes).
CREATE OR REPLACE FUNCTION public.tenant_config_snapshot(p_salon uuid)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT jsonb_build_object(
    'primary_segment', (SELECT primary_segment FROM tenant_settings WHERE salon_id = p_salon),
    'secondary_segments', coalesce((SELECT jsonb_agg(segment_key ORDER BY segment_key) FROM tenant_segments WHERE salon_id = p_salon AND NOT is_primary), '[]'::jsonb),
    'overrides', coalesce((SELECT jsonb_agg(jsonb_build_object('key', module_key, 'enabled', enabled, 'platform', granted_by_platform) ORDER BY module_key)
                            FROM tenant_modules WHERE salon_id = p_salon), '[]'::jsonb),
    'active_modules', to_jsonb(public.tenant_active_modules(p_salon)));
$$;

-- Leitura para a ficha da empresa no Super Admin.
CREATE OR REPLACE FUNCTION public.sa_tenant_config(p_salon uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  PERFORM public.sa_require(NULL);
  IF NOT EXISTS (SELECT 1 FROM salons WHERE id = p_salon) THEN RAISE EXCEPTION 'salon_not_found'; END IF;
  RETURN public.tenant_config_snapshot(p_salon) || jsonb_build_object(
    'plan', public.tenant_plan(p_salon),
    'template_versions', coalesce((SELECT template_versions FROM tenant_settings WHERE salon_id = p_salon), '{}'::jsonb),
    'history', coalesce((SELECT jsonb_agg(h ORDER BY h.created_at DESC) FROM (
        SELECT action, segment_key, module_key, reason, before, after, actor_role, created_at FROM tenant_config_audit
         WHERE salon_id = p_salon ORDER BY created_at DESC LIMIT 50) h), '[]'::jsonb));
END $$;

-- Prévia: o que liga e o que desliga ao trocar segmentos (nada é gravado).
CREATE OR REPLACE FUNCTION public.sa_preview_tenant_segments(p_salon uuid, p_primary text, p_secondary text[])
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_before text[]; v_after text[];
BEGIN
  PERFORM public.sa_require(NULL);
  v_before := public.tenant_active_modules(p_salon);
  PERFORM public.sa_apply_segments(p_salon, p_primary, p_secondary);
  v_after := public.tenant_active_modules(p_salon);
  RAISE EXCEPTION 'preview_rollback' USING DETAIL = jsonb_build_object(
    'turn_on', to_jsonb(ARRAY(SELECT x FROM unnest(v_after) x EXCEPT SELECT y FROM unnest(v_before) y ORDER BY 1)),
    'turn_off', to_jsonb(ARRAY(SELECT x FROM unnest(v_before) x EXCEPT SELECT y FROM unnest(v_after) y ORDER BY 1)))::text;
EXCEPTION WHEN raise_exception THEN
  IF SQLERRM = 'preview_rollback' THEN
    DECLARE v_detail text; BEGIN GET STACKED DIAGNOSTICS v_detail = PG_EXCEPTION_DETAIL; RETURN v_detail::jsonb; END;
  END IF;
  RAISE;
END $$;

-- Aplica segmentos (interno). Não apaga módulos, cadastros nem overrides.
CREATE OR REPLACE FUNCTION public.sa_apply_segments(p_salon uuid, p_primary text, p_secondary text[])
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE k text;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM salons WHERE id = p_salon) THEN RAISE EXCEPTION 'salon_not_found'; END IF;
  IF NOT EXISTS (SELECT 1 FROM business_segments WHERE key = p_primary AND is_active) THEN RAISE EXCEPTION 'invalid_segment'; END IF;
  IF cardinality(coalesce(p_secondary, '{}')) > 5 THEN RAISE EXCEPTION 'too_many_segments'; END IF;
  FOREACH k IN ARRAY coalesce(p_secondary, '{}') LOOP
    IF k = p_primary OR NOT EXISTS (SELECT 1 FROM business_segments WHERE key = k AND is_active) THEN RAISE EXCEPTION 'invalid_segment'; END IF;
  END LOOP;
  PERFORM pg_advisory_xact_lock(hashtextextended('provision_tenant:' || p_salon::text, 0));
  -- Configurado pela plataforma: o dono não é obrigado a refazer o assistente.
  INSERT INTO tenant_settings (salon_id, primary_segment, onboarding_step, onboarding_completed_at, updated_at)
  VALUES (p_salon, p_primary, 5, now(), now())
  ON CONFLICT (salon_id) DO UPDATE SET primary_segment = excluded.primary_segment, updated_at = now();
  DELETE FROM tenant_segments WHERE salon_id = p_salon
     AND (segment_key <> ALL (array_append(coalesce(p_secondary, '{}'), p_primary)) OR (segment_key = p_primary) <> is_primary);
  INSERT INTO tenant_segments (salon_id, segment_key, is_primary) VALUES (p_salon, p_primary, true) ON CONFLICT DO NOTHING;
  INSERT INTO tenant_segments (salon_id, segment_key, is_primary)
  SELECT p_salon, x, false FROM unnest(coalesce(p_secondary, '{}')) x ON CONFLICT DO NOTHING;
END $$;

CREATE OR REPLACE FUNCTION public.sa_set_tenant_segments(p_salon uuid, p_primary text, p_secondary text[], p_reason text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_before jsonb; v_after jsonb;
BEGIN
  PERFORM public.sa_require(coalesce(p_reason, ''));
  v_before := public.tenant_config_snapshot(p_salon);
  PERFORM public.sa_apply_segments(p_salon, p_primary, p_secondary);
  v_after := public.tenant_config_snapshot(p_salon);
  INSERT INTO tenant_config_audit(salon_id, actor, actor_role, action, segment_key, reason, before, after)
  VALUES (p_salon, auth.uid(), 'super_admin', 'set_segments', p_primary, btrim(p_reason), v_before, v_after);
  RETURN v_after;
END $$;

-- Libera (true), suspende (false) ou devolve ao padrão (NULL) um módulo da empresa.
CREATE OR REPLACE FUNCTION public.sa_set_tenant_module(p_salon uuid, p_module text, p_enabled boolean, p_reason text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE m business_modules; v_before jsonb; v_after jsonb;
BEGIN
  PERFORM public.sa_require(coalesce(p_reason, ''));
  IF NOT EXISTS (SELECT 1 FROM salons WHERE id = p_salon) THEN RAISE EXCEPTION 'salon_not_found'; END IF;
  SELECT * INTO m FROM business_modules WHERE key = p_module;
  IF NOT FOUND OR m.is_core THEN RAISE EXCEPTION 'invalid_module'; END IF;
  IF p_enabled AND m.status NOT IN ('available','beta') THEN RAISE EXCEPTION 'module_unavailable'; END IF;
  IF p_enabled AND p_module IN ('cupons','fidelidade','marketing','galeria') AND EXISTS (
    SELECT 1 FROM tenant_segments t JOIN business_segments s ON s.key = t.segment_key WHERE t.salon_id = p_salon AND s.regulated) THEN
    RAISE EXCEPTION 'module_blocked_by_segment';
  END IF;
  v_before := public.tenant_config_snapshot(p_salon);
  IF p_enabled IS NULL THEN
    DELETE FROM tenant_modules WHERE salon_id = p_salon AND module_key = p_module;
  ELSE
    INSERT INTO tenant_modules (salon_id, module_key, enabled, granted_by_platform, updated_by)
    VALUES (p_salon, p_module, p_enabled, p_enabled, auth.uid())
    ON CONFLICT (salon_id, module_key) DO UPDATE SET enabled = excluded.enabled, granted_by_platform = excluded.granted_by_platform,
      updated_by = excluded.updated_by, updated_at = now();
  END IF;
  v_after := public.tenant_config_snapshot(p_salon);
  INSERT INTO tenant_config_audit(salon_id, actor, actor_role, action, module_key, reason, before, after)
  VALUES (p_salon, auth.uid(), 'super_admin', CASE WHEN p_enabled IS NULL THEN 'clear_module' ELSE 'set_module' END, p_module, btrim(p_reason), v_before, v_after);
  RETURN v_after;
END $$;

-- Dono continua usando set_tenant_module; passa a deixar histórico (motivo padrão) e não remove liberação da plataforma.
CREATE OR REPLACE FUNCTION public.set_tenant_module(p_salon uuid, p_module text, p_enabled boolean)
RETURNS text[] LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE m business_modules; v_before jsonb;
BEGIN
  IF NOT public.tenant_can_manage(p_salon) THEN RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501'; END IF;
  SELECT * INTO m FROM business_modules WHERE key = p_module;
  IF NOT FOUND OR m.is_core THEN RAISE EXCEPTION 'invalid_module'; END IF;
  IF p_enabled AND m.status NOT IN ('available','beta') THEN RAISE EXCEPTION 'module_unavailable'; END IF;
  IF p_enabled AND p_module IN ('cupons','fidelidade','marketing','galeria') AND EXISTS (
    SELECT 1 FROM tenant_segments t JOIN business_segments s ON s.key = t.segment_key WHERE t.salon_id = p_salon AND s.regulated) THEN
    RAISE EXCEPTION 'module_blocked_by_segment';
  END IF;
  v_before := public.tenant_config_snapshot(p_salon);
  INSERT INTO tenant_modules (salon_id, module_key, enabled, updated_by) VALUES (p_salon, p_module, p_enabled, auth.uid())
  ON CONFLICT (salon_id, module_key) DO UPDATE SET enabled = excluded.enabled, updated_by = excluded.updated_by, updated_at = now();
  INSERT INTO tenant_config_audit(salon_id, actor, actor_role, action, module_key, reason, before, after)
  VALUES (p_salon, auth.uid(), 'owner', 'set_module', p_module, 'Alterado pelo estabelecimento', v_before, public.tenant_config_snapshot(p_salon));
  RETURN public.tenant_active_modules(p_salon);
END $$;

-- Empresas que usam o módulo (só identificação, sem dados de clientes).
CREATE OR REPLACE FUNCTION public.sa_module_usage(p_module text)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  PERFORM public.sa_require(NULL);
  RETURN coalesce((SELECT jsonb_agg(jsonb_build_object('salon_id', s.id, 'name', s.name) ORDER BY s.name)
    FROM (SELECT id, name FROM salons ORDER BY name LIMIT 2000) s WHERE p_module = ANY (public.tenant_active_modules(s.id))), '[]'::jsonb);
END $$;

-- Catálogo -----------------------------------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.sa_upsert_segment(p_key text, p_label text, p_description text, p_icon text, p_family text,
  p_is_active boolean, p_sort_order int, p_modules text[], p_config jsonb, p_reason text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_before jsonb; v_row business_segments; k text;
BEGIN
  PERFORM public.sa_require(coalesce(p_reason, ''));
  IF p_key IS NULL OR p_key !~ '^[a-z][a-z0-9_]{1,40}$' THEN RAISE EXCEPTION 'invalid_key'; END IF;
  IF length(btrim(coalesce(p_label, ''))) NOT BETWEEN 2 AND 80 THEN RAISE EXCEPTION 'invalid_label'; END IF;
  IF p_config IS NOT NULL AND jsonb_typeof(p_config) <> 'object' THEN RAISE EXCEPTION 'invalid_config'; END IF;
  FOREACH k IN ARRAY coalesce(p_modules, '{}') LOOP
    IF NOT EXISTS (SELECT 1 FROM business_modules WHERE key = k) THEN RAISE EXCEPTION 'invalid_module'; END IF;
  END LOOP;
  SELECT to_jsonb(s) || jsonb_build_object('modules', coalesce((SELECT jsonb_agg(module_key ORDER BY module_key) FROM segment_modules WHERE segment_key = s.key), '[]'::jsonb))
    INTO v_before FROM business_segments s WHERE key = p_key;
  -- Segmento em uso não pode ser desativado (empresas existentes ficariam com segmento inválido).
  IF v_before IS NOT NULL AND NOT coalesce(p_is_active, true) AND EXISTS (SELECT 1 FROM tenant_segments WHERE segment_key = p_key) THEN
    RAISE EXCEPTION 'segment_in_use';
  END IF;
  INSERT INTO business_segments (key, family, label, description, icon, is_active, sort_order, config, version, updated_at)
  VALUES (p_key, coalesce(p_family, 'business'), btrim(p_label), coalesce(p_description, ''), coalesce(nullif(p_icon, ''), 'Briefcase'),
          coalesce(p_is_active, true), coalesce(p_sort_order, 999), coalesce(p_config, '{}'::jsonb), 1, now())
  ON CONFLICT (key) DO UPDATE SET family = excluded.family, label = excluded.label, description = excluded.description, icon = excluded.icon,
    is_active = excluded.is_active, sort_order = excluded.sort_order, config = coalesce(p_config, business_segments.config),
    version = business_segments.version + 1, updated_at = now()
  RETURNING * INTO v_row;
  IF p_modules IS NOT NULL THEN
    DELETE FROM segment_modules WHERE segment_key = p_key AND module_key <> ALL (p_modules);
    INSERT INTO segment_modules (segment_key, module_key) SELECT p_key, x FROM unnest(p_modules) x ON CONFLICT DO NOTHING;
  END IF;
  INSERT INTO catalog_audit(actor, entity, entity_key, reason, before, after)
  VALUES (auth.uid(), 'segment', p_key, btrim(p_reason), v_before,
          to_jsonb(v_row) || jsonb_build_object('modules', coalesce((SELECT jsonb_agg(module_key ORDER BY module_key) FROM segment_modules WHERE segment_key = p_key), '[]'::jsonb)));
  RETURN to_jsonb(v_row);
END $$;

CREATE OR REPLACE FUNCTION public.sa_upsert_module(p_key text, p_label text, p_description text, p_status text, p_requires text[], p_plans text[], p_reason text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_old business_modules; v_row business_modules; k text;
BEGIN
  PERFORM public.sa_require(coalesce(p_reason, ''));
  IF p_key IS NULL OR p_key !~ '^[a-z][a-z0-9_]{1,40}$' THEN RAISE EXCEPTION 'invalid_key'; END IF;
  IF length(btrim(coalesce(p_label, ''))) NOT BETWEEN 2 AND 80 THEN RAISE EXCEPTION 'invalid_label'; END IF;
  IF p_status NOT IN ('available','beta','planned','restricted') THEN RAISE EXCEPTION 'invalid_status'; END IF;
  SELECT * INTO v_old FROM business_modules WHERE key = p_key;
  IF FOUND THEN
    IF v_old.is_core AND p_status <> v_old.status THEN RAISE EXCEPTION 'core_module'; END IF;
    -- Clínicos: mudança de estado depende de revisão regulatória fora do sistema.
    IF (v_old.status = 'restricted' OR v_old.sensitive) AND p_status <> v_old.status THEN RAISE EXCEPTION 'regulatory_review_required'; END IF;
    IF p_status IN ('available','beta') AND cardinality(v_old.paths) = 0 THEN RAISE EXCEPTION 'module_not_implemented'; END IF;
  ELSIF p_status <> 'planned' THEN
    -- Módulo novo só existe no catálogo até ganhar telas e regras (desenvolvimento).
    RAISE EXCEPTION 'module_not_implemented';
  END IF;
  FOREACH k IN ARRAY coalesce(p_requires, '{}') LOOP
    IF k = p_key OR NOT EXISTS (SELECT 1 FROM business_modules WHERE key = k) THEN RAISE EXCEPTION 'invalid_dependency'; END IF;
  END LOOP;
  INSERT INTO business_modules (key, label, description, status, plans, version, updated_at)
  VALUES (p_key, btrim(p_label), coalesce(p_description, ''), p_status, nullif(p_plans, '{}'), 1, now())
  ON CONFLICT (key) DO UPDATE SET label = excluded.label, description = excluded.description, status = excluded.status,
    plans = excluded.plans, version = business_modules.version + 1, updated_at = now()
  RETURNING * INTO v_row;
  IF p_requires IS NOT NULL THEN
    DELETE FROM module_dependencies WHERE module_key = p_key AND requires_key <> ALL (p_requires);
    INSERT INTO module_dependencies (module_key, requires_key) SELECT p_key, x FROM unnest(p_requires) x ON CONFLICT DO NOTHING;
    IF EXISTS (WITH RECURSIVE r(dep) AS (SELECT requires_key FROM module_dependencies WHERE module_key = p_key
                 UNION SELECT d.requires_key FROM module_dependencies d JOIN r ON r.dep = d.module_key) SELECT 1 FROM r WHERE r.dep = p_key) THEN
      RAISE EXCEPTION 'dependency_cycle';
    END IF;
  END IF;
  INSERT INTO catalog_audit(actor, entity, entity_key, reason, before, after)
  VALUES (auth.uid(), 'module', p_key, btrim(p_reason), to_jsonb(v_old), to_jsonb(v_row));
  RETURN to_jsonb(v_row);
END $$;

CREATE OR REPLACE FUNCTION public.sa_catalog_history(p_entity text, p_key text)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  PERFORM public.sa_require(NULL);
  RETURN coalesce((SELECT jsonb_agg(h ORDER BY h.created_at DESC) FROM (
    SELECT reason, before, after, created_at FROM catalog_audit WHERE entity = p_entity AND entity_key = p_key ORDER BY created_at DESC LIMIT 50) h), '[]'::jsonb);
END $$;

-- Permissões --------------------------------------------------------------------------------------------------------
ALTER TABLE public.tenant_config_audit ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.catalog_audit ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.tenant_config_audit, public.catalog_audit FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.tenant_config_audit, public.catalog_audit TO authenticated;
REVOKE ALL ON public.tenant_config_audit, public.catalog_audit FROM service_role;
GRANT SELECT ON public.tenant_config_audit, public.catalog_audit TO service_role;
DROP POLICY IF EXISTS tenant_config_audit_read ON public.tenant_config_audit;
CREATE POLICY tenant_config_audit_read ON public.tenant_config_audit FOR SELECT TO authenticated
  USING (public.is_super_admin() OR public.tenant_can_manage(salon_id));
DROP POLICY IF EXISTS catalog_audit_read ON public.catalog_audit;
CREATE POLICY catalog_audit_read ON public.catalog_audit FOR SELECT TO authenticated USING (public.is_super_admin());

REVOKE ALL ON FUNCTION public.tenant_plan(uuid), public.audit_immutable(), public.tenant_segments_template_version(), public.sa_require(text),
  public.tenant_config_snapshot(uuid), public.sa_apply_segments(uuid, text, text[]) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.sa_tenant_config(uuid), public.sa_preview_tenant_segments(uuid, text, text[]),
  public.sa_set_tenant_segments(uuid, text, text[], text), public.sa_set_tenant_module(uuid, text, boolean, text), public.sa_module_usage(text),
  public.sa_upsert_segment(text, text, text, text, text, boolean, int, text[], jsonb, text),
  public.sa_upsert_module(text, text, text, text, text[], text[], text), public.sa_catalog_history(text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.sa_tenant_config(uuid), public.sa_preview_tenant_segments(uuid, text, text[]),
  public.sa_set_tenant_segments(uuid, text, text[], text), public.sa_set_tenant_module(uuid, text, boolean, text), public.sa_module_usage(text),
  public.sa_upsert_segment(text, text, text, text, text, boolean, int, text[], jsonb, text),
  public.sa_upsert_module(text, text, text, text, text[], text[], text), public.sa_catalog_history(text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.tenant_plan(uuid) TO service_role;

COMMIT;

-- Rollback (manual):
--  1. Recriar tenant_active_modules e set_tenant_module como em 20261202000200_multisegment_core.sql.
--  2. DROP FUNCTION IF EXISTS public.sa_catalog_history(text,text), public.sa_upsert_module(text,text,text,text,text[],text[],text),
--       public.sa_upsert_segment(text,text,text,text,text,boolean,int,text[],jsonb,text), public.sa_module_usage(text),
--       public.sa_set_tenant_module(uuid,text,boolean,text), public.sa_set_tenant_segments(uuid,text,text[],text),
--       public.sa_preview_tenant_segments(uuid,text,text[]), public.sa_apply_segments(uuid,text,text[]), public.sa_tenant_config(uuid),
--       public.tenant_config_snapshot(uuid), public.sa_require(text), public.tenant_plan(uuid);
--  3. DROP TRIGGER tenant_segments_template_version ON public.tenant_segments; DROP FUNCTION public.tenant_segments_template_version();
--  4. DROP TABLE IF EXISTS public.catalog_audit, public.tenant_config_audit; DROP FUNCTION IF EXISTS public.audit_immutable();
--  5. Colunas novas são inofensivas; se necessário: ALTER TABLE ... DROP COLUMN plans/version/granted_by_platform/template_versions.
