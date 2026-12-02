-- Núcleo multissegmento (Fase 1). Aditiva, idempotente, compatível com o app atual.
-- Salão sem linha em tenant_settings.primary_segment = experiência atual (modo legado), nada muda para os 10 salões em produção.
-- Catálogo (business_segments/business_modules) é semeado por 20261202000300_multisegment_seed.sql (gerado de src/features/segments).
BEGIN;

-- Catálogo ------------------------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.business_modules (
  key text PRIMARY KEY CHECK (key ~ '^[a-z][a-z0-9_]{1,40}$'),
  label text NOT NULL,
  description text NOT NULL DEFAULT '',
  status text NOT NULL DEFAULT 'planned' CHECK (status IN ('available','beta','planned','restricted')),
  is_core boolean NOT NULL DEFAULT false,
  sensitive boolean NOT NULL DEFAULT false,
  paths text[] NOT NULL DEFAULT '{}',
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.module_dependencies (
  module_key text NOT NULL REFERENCES public.business_modules(key) ON DELETE CASCADE,
  requires_key text NOT NULL REFERENCES public.business_modules(key) ON DELETE RESTRICT,
  PRIMARY KEY (module_key, requires_key),
  CHECK (module_key <> requires_key)
);

CREATE TABLE IF NOT EXISTS public.business_segments (
  key text PRIMARY KEY CHECK (key ~ '^[a-z][a-z0-9_]{1,40}$'),
  family text NOT NULL CHECK (family IN ('dental','health','beauty','pet','fitness','auto','business')),
  label text NOT NULL,
  description text NOT NULL DEFAULT '',
  icon text NOT NULL DEFAULT 'Briefcase',
  keywords text NOT NULL DEFAULT '',
  regulated boolean NOT NULL DEFAULT false,
  -- Configuração validada: terms (objeto de strings), questions (array), starter_services (array sem preço).
  config jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(config) = 'object'),
  is_active boolean NOT NULL DEFAULT true,
  version int NOT NULL DEFAULT 1 CHECK (version > 0),
  sort_order int NOT NULL DEFAULT 0,
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (NOT (config ? 'starter_services') OR jsonb_typeof(config->'starter_services') = 'array'),
  CHECK (NOT (config ? 'terms') OR jsonb_typeof(config->'terms') = 'object')
);

CREATE TABLE IF NOT EXISTS public.segment_modules (
  segment_key text NOT NULL REFERENCES public.business_segments(key) ON DELETE CASCADE,
  module_key text NOT NULL REFERENCES public.business_modules(key) ON DELETE RESTRICT,
  PRIMARY KEY (segment_key, module_key)
);

-- Perfil do tenant -------------------------------------------------------------------------------------------
-- Um por salão. primary_segment NULL = legado. onboarding guarda o progresso do assistente (retomar depois).
CREATE TABLE IF NOT EXISTS public.tenant_settings (
  salon_id uuid PRIMARY KEY REFERENCES public.salons(id) ON DELETE CASCADE,
  primary_segment text REFERENCES public.business_segments(key) ON DELETE RESTRICT,
  operational_profile jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(operational_profile) = 'object'),
  terminology jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(terminology) = 'object'),
  onboarding_step int NOT NULL DEFAULT 0 CHECK (onboarding_step BETWEEN 0 AND 5),
  onboarding_completed_at timestamptz,
  provisioned_at timestamptz,
  provision_key text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.tenant_segments (
  salon_id uuid NOT NULL REFERENCES public.salons(id) ON DELETE CASCADE,
  segment_key text NOT NULL REFERENCES public.business_segments(key) ON DELETE RESTRICT,
  is_primary boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (salon_id, segment_key)
);
CREATE UNIQUE INDEX IF NOT EXISTS tenant_segments_one_primary ON public.tenant_segments(salon_id) WHERE is_primary;

-- Override explícito do dono (enabled=false desliga sugestão do segmento; true liga módulo extra).
CREATE TABLE IF NOT EXISTS public.tenant_modules (
  salon_id uuid NOT NULL REFERENCES public.salons(id) ON DELETE CASCADE,
  module_key text NOT NULL REFERENCES public.business_modules(key) ON DELETE RESTRICT,
  enabled boolean NOT NULL,
  updated_by uuid,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (salon_id, module_key)
);

-- Feature flags globais ou por salão (liberação gradual). salon_id NULL = global.
CREATE TABLE IF NOT EXISTS public.feature_flags (
  key text NOT NULL CHECK (key ~ '^[a-z][a-z0-9_.]{1,60}$'),
  salon_id uuid REFERENCES public.salons(id) ON DELETE CASCADE,
  enabled boolean NOT NULL DEFAULT false,
  note text,
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS feature_flags_scope ON public.feature_flags(key, coalesce(salon_id, '00000000-0000-0000-0000-000000000000'::uuid));

-- Funções -------------------------------------------------------------------------------------------------------
-- Quem administra o salão (dono ou papel admin). Mesma regra de whatsapp_can_manage_salon / authorizeSalon.
CREATE OR REPLACE FUNCTION public.tenant_can_manage(p_salon uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT auth.uid() IS NOT NULL AND (
    EXISTS (SELECT 1 FROM salons s WHERE s.id = p_salon AND s.owner_id = auth.uid())
    OR EXISTS (SELECT 1 FROM user_roles r WHERE r.salon_id = p_salon AND r.user_id = auth.uid() AND r.role = 'admin'));
$$;

-- Módulos ativos do salão, com dependências fechadas. Legado (sem segmento) = todos os disponíveis menos desligados.
CREATE OR REPLACE FUNCTION public.tenant_active_modules(p_salon uuid)
RETURNS text[] LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_primary text;
  v_on text[];
  v_removed int;
BEGIN
  SELECT primary_segment INTO v_primary FROM tenant_settings WHERE salon_id = p_salon;
  IF v_primary IS NULL THEN
    SELECT coalesce(array_agg(m.key ORDER BY m.key), '{}') INTO v_on FROM business_modules m
     WHERE m.status IN ('available','beta')
       AND (m.is_core OR NOT EXISTS (SELECT 1 FROM tenant_modules t WHERE t.salon_id = p_salon AND t.module_key = m.key AND NOT t.enabled));
    RETURN v_on;
  END IF;

  -- Sugeridos pelos segmentos + ligados explicitamente − desligados explicitamente, fechando dependências.
  WITH RECURSIVE seeds AS (
    SELECT sm.module_key AS key FROM tenant_segments ts JOIN segment_modules sm ON sm.segment_key = ts.segment_key WHERE ts.salon_id = p_salon
    UNION SELECT module_key FROM tenant_modules WHERE salon_id = p_salon AND enabled
    UNION SELECT key FROM business_modules WHERE is_core
  ), closure(key) AS (
    SELECT key FROM seeds
    UNION SELECT d.requires_key FROM module_dependencies d JOIN closure c ON c.key = d.module_key
  )
  SELECT array_agg(DISTINCT c.key) INTO v_on FROM closure c JOIN business_modules m ON m.key = c.key
   WHERE m.is_core OR NOT EXISTS (SELECT 1 FROM tenant_modules t WHERE t.salon_id = p_salon AND t.module_key = c.key AND NOT t.enabled);

  -- Dependência desligada derruba dependentes (ponto fixo).
  LOOP
    SELECT coalesce(array_agg(k ORDER BY k), '{}') INTO v_on FROM unnest(v_on) k
     WHERE NOT EXISTS (SELECT 1 FROM module_dependencies d WHERE d.module_key = k AND NOT d.requires_key = ANY (v_on));
    GET DIAGNOSTICS v_removed = ROW_COUNT;
    EXIT WHEN NOT EXISTS (SELECT 1 FROM unnest(v_on) k JOIN module_dependencies d ON d.module_key = k WHERE NOT d.requires_key = ANY (v_on));
  END LOOP;

  -- Regra no servidor: um segmento secundário regulado também protege a combinação.
  IF EXISTS (SELECT 1 FROM tenant_segments t JOIN business_segments s ON s.key = t.segment_key
             WHERE t.salon_id = p_salon AND s.regulated) THEN
    v_on := ARRAY(SELECT k FROM unnest(v_on) k WHERE k NOT IN ('cupons','fidelidade','marketing','galeria'));
  END IF;
  RETURN ARRAY(SELECT k FROM unnest(v_on) k JOIN business_modules m ON m.key = k WHERE m.status IN ('available','beta') ORDER BY k);
END $$;

CREATE OR REPLACE FUNCTION public.tenant_has_module(p_salon uuid, p_module text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT p_module = ANY (public.tenant_active_modules(p_salon));
$$;

-- Perfil completo para o painel (só quem administra o salão).
CREATE OR REPLACE FUNCTION public.get_tenant_profile(p_salon uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE v jsonb;
BEGIN
  IF NOT public.tenant_can_manage(p_salon) THEN RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501'; END IF;
  SELECT jsonb_build_object(
    'primary_segment', ts.primary_segment,
    'secondary_segments', coalesce((SELECT jsonb_agg(segment_key ORDER BY segment_key) FROM tenant_segments WHERE salon_id = p_salon AND NOT is_primary), '[]'),
    'module_overrides', coalesce((SELECT jsonb_agg(jsonb_build_object('key', module_key, 'enabled', enabled)) FROM tenant_modules WHERE salon_id = p_salon), '[]'),
    'active_modules', to_jsonb(public.tenant_active_modules(p_salon)),
    'terminology', coalesce(ts.terminology, '{}'),
    'operational_profile', coalesce(ts.operational_profile, '{}'),
    'onboarding_step', coalesce(ts.onboarding_step, 0),
    'onboarding_completed', ts.onboarding_completed_at IS NOT NULL)
  INTO v FROM (SELECT p_salon AS id) x LEFT JOIN tenant_settings ts ON ts.salon_id = x.id;
  RETURN v;
END $$;

-- Provisionamento: grava segmentos, perfil e overrides; cria serviços sugeridos UMA vez (idempotente por p_request_key
-- e por provisioned_at). Transacional: tudo ou nada. Nunca altera serviços/preços existentes.
CREATE OR REPLACE FUNCTION public.provision_tenant(
  p_salon uuid, p_primary text, p_secondary text[], p_profile jsonb, p_overrides jsonb, p_create_services boolean, p_request_key text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_seg business_segments;
  v_settings tenant_settings;
  v_created int := 0;
  v_item jsonb;
  k text;
BEGIN
  IF NOT public.tenant_can_manage(p_salon) THEN RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501'; END IF;
  IF p_request_key IS NULL OR length(p_request_key) NOT BETWEEN 8 AND 80 THEN RAISE EXCEPTION 'invalid_request_key'; END IF;
  IF p_profile IS NOT NULL AND jsonb_typeof(p_profile) <> 'object' THEN RAISE EXCEPTION 'invalid_profile'; END IF;
  IF p_overrides IS NOT NULL AND jsonb_typeof(p_overrides) <> 'array' THEN RAISE EXCEPTION 'invalid_overrides'; END IF;
  SELECT * INTO v_seg FROM business_segments WHERE key = p_primary AND is_active;
  IF NOT FOUND THEN RAISE EXCEPTION 'invalid_segment'; END IF;
  IF cardinality(coalesce(p_secondary, '{}')) > 5 THEN RAISE EXCEPTION 'too_many_segments'; END IF;
  FOREACH k IN ARRAY coalesce(p_secondary, '{}') LOOP
    IF k = p_primary OR NOT EXISTS (SELECT 1 FROM business_segments WHERE key = k AND is_active) THEN RAISE EXCEPTION 'invalid_segment'; END IF;
  END LOOP;

  -- Trava por salão: duas abas/cliques simultâneos não provisionam em dobro.
  PERFORM pg_advisory_xact_lock(hashtextextended('provision_tenant:' || p_salon::text, 0));
  SELECT * INTO v_settings FROM tenant_settings WHERE salon_id = p_salon;
  IF FOUND AND v_settings.provision_key = p_request_key THEN
    RETURN jsonb_build_object('status', 'duplicate', 'services_created', 0);
  END IF;

  INSERT INTO tenant_settings (salon_id, primary_segment, operational_profile, provision_key, onboarding_step, updated_at)
  VALUES (p_salon, p_primary, coalesce(p_profile, '{}'), p_request_key, 4, now())
  ON CONFLICT (salon_id) DO UPDATE SET primary_segment = excluded.primary_segment,
    operational_profile = coalesce(p_profile, tenant_settings.operational_profile), provision_key = excluded.provision_key,
    onboarding_step = greatest(tenant_settings.onboarding_step, 4), updated_at = now();

  DELETE FROM tenant_segments WHERE salon_id = p_salon;
  INSERT INTO tenant_segments (salon_id, segment_key, is_primary) VALUES (p_salon, p_primary, true);
  INSERT INTO tenant_segments (salon_id, segment_key, is_primary) SELECT p_salon, x, false FROM unnest(coalesce(p_secondary, '{}')) x ON CONFLICT DO NOTHING;

  FOR v_item IN SELECT * FROM jsonb_array_elements(coalesce(p_overrides, '[]')) LOOP
    IF jsonb_typeof(v_item->'enabled') <> 'boolean' OR NOT EXISTS (SELECT 1 FROM business_modules WHERE key = v_item->>'key' AND NOT is_core) THEN
      RAISE EXCEPTION 'invalid_overrides';
    END IF;
    INSERT INTO tenant_modules (salon_id, module_key, enabled, updated_by) VALUES (p_salon, v_item->>'key', (v_item->>'enabled')::boolean, auth.uid())
    ON CONFLICT (salon_id, module_key) DO UPDATE SET enabled = excluded.enabled, updated_by = excluded.updated_by, updated_at = now();
  END LOOP;

  -- Serviços sugeridos: só na primeira vez e só se o salão ainda não tem serviço com o mesmo nome. Preço 0 = definir.
  IF p_create_services AND (v_settings.provisioned_at IS NULL) THEN
    INSERT INTO services (salon_id, name, duration_minutes, price, icon, is_active, description)
    SELECT p_salon, left(s->>'name', 120), (s->>'duration')::int, 0, nullif(s->>'icon', ''), false, 'Sugestão do modelo do segmento: revise nome, duração e preço.'
      FROM jsonb_array_elements(coalesce(v_seg.config->'starter_services', '[]')) s
     WHERE (s->>'duration')::int BETWEEN 5 AND 480
       AND NOT EXISTS (SELECT 1 FROM services e WHERE e.salon_id = p_salon AND lower(e.name) = lower(s->>'name'));
    GET DIAGNOSTICS v_created = ROW_COUNT;
  END IF;

  UPDATE tenant_settings SET provisioned_at = coalesce(provisioned_at, now()) WHERE salon_id = p_salon;
  RETURN jsonb_build_object('status', 'provisioned', 'services_created', v_created, 'active_modules', to_jsonb(public.tenant_active_modules(p_salon)));
END $$;

-- Progresso do assistente (etapas 1–5) sem provisionar.
CREATE OR REPLACE FUNCTION public.save_onboarding_progress(p_salon uuid, p_step int, p_profile jsonb, p_completed boolean)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT public.tenant_can_manage(p_salon) THEN RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501'; END IF;
  IF p_step NOT BETWEEN 0 AND 5 OR (p_profile IS NOT NULL AND jsonb_typeof(p_profile) <> 'object') THEN RAISE EXCEPTION 'invalid_progress'; END IF;
  INSERT INTO tenant_settings (salon_id, onboarding_step, operational_profile, onboarding_completed_at)
  VALUES (p_salon, p_step, coalesce(p_profile, '{}'), CASE WHEN p_completed THEN now() END)
  ON CONFLICT (salon_id) DO UPDATE SET onboarding_step = greatest(tenant_settings.onboarding_step, excluded.onboarding_step),
    operational_profile = CASE WHEN p_profile IS NULL THEN tenant_settings.operational_profile ELSE tenant_settings.operational_profile || p_profile END,
    onboarding_completed_at = coalesce(tenant_settings.onboarding_completed_at, excluded.onboarding_completed_at), updated_at = now();
  RETURN true;
END $$;

-- Ligar/desligar módulo pelo dono, sem passar pelo onboarding. Núcleo e restritos não mudam por aqui.
CREATE OR REPLACE FUNCTION public.set_tenant_module(p_salon uuid, p_module text, p_enabled boolean)
RETURNS text[] LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE m business_modules;
BEGIN
  IF NOT public.tenant_can_manage(p_salon) THEN RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501'; END IF;
  SELECT * INTO m FROM business_modules WHERE key = p_module;
  IF NOT FOUND OR m.is_core THEN RAISE EXCEPTION 'invalid_module'; END IF;
  IF p_enabled AND m.status NOT IN ('available','beta') THEN RAISE EXCEPTION 'module_unavailable'; END IF;
  -- Promoções ficam desligadas em atividade regulada (saúde): ligar aqui não teria efeito, então recusa com motivo claro.
  IF p_enabled AND p_module IN ('cupons','fidelidade','marketing','galeria') AND EXISTS (
    SELECT 1 FROM tenant_segments t JOIN business_segments s ON s.key = t.segment_key WHERE t.salon_id = p_salon AND s.regulated) THEN
    RAISE EXCEPTION 'module_blocked_by_segment';
  END IF;
  INSERT INTO tenant_modules (salon_id, module_key, enabled, updated_by) VALUES (p_salon, p_module, p_enabled, auth.uid())
  ON CONFLICT (salon_id, module_key) DO UPDATE SET enabled = excluded.enabled, updated_by = excluded.updated_by, updated_at = now();
  RETURN public.tenant_active_modules(p_salon);
END $$;

-- Permissões ---------------------------------------------------------------------------------------------------
ALTER TABLE public.business_modules ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.module_dependencies ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.business_segments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.segment_modules ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.tenant_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.tenant_segments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.tenant_modules ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.feature_flags ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.business_modules, public.module_dependencies, public.business_segments, public.segment_modules,
  public.tenant_settings, public.tenant_segments, public.tenant_modules, public.feature_flags FROM anon, authenticated;
-- Catálogo é público (landing, onboarding e página do salão usam). Escrita só pelo servidor/super admin.
GRANT SELECT ON public.business_modules, public.module_dependencies, public.business_segments, public.segment_modules TO anon, authenticated;
GRANT SELECT ON public.tenant_settings, public.tenant_segments, public.tenant_modules TO authenticated;
GRANT ALL ON public.business_modules, public.module_dependencies, public.business_segments, public.segment_modules,
  public.tenant_settings, public.tenant_segments, public.tenant_modules, public.feature_flags TO service_role;

DROP POLICY IF EXISTS catalog_read ON public.business_modules;
CREATE POLICY catalog_read ON public.business_modules FOR SELECT TO anon, authenticated USING (true);
DROP POLICY IF EXISTS catalog_read ON public.module_dependencies;
CREATE POLICY catalog_read ON public.module_dependencies FOR SELECT TO anon, authenticated USING (true);
-- Anônimo vê só segmentos ativos; is_super_admin() não é executável por anon (não pode aparecer na política dele).
DROP POLICY IF EXISTS catalog_read ON public.business_segments;
CREATE POLICY catalog_read ON public.business_segments FOR SELECT TO anon USING (is_active);
DROP POLICY IF EXISTS catalog_read_auth ON public.business_segments;
CREATE POLICY catalog_read_auth ON public.business_segments FOR SELECT TO authenticated USING (is_active OR public.is_super_admin());
DROP POLICY IF EXISTS catalog_read ON public.segment_modules;
CREATE POLICY catalog_read ON public.segment_modules FOR SELECT TO anon, authenticated USING (true);
DROP POLICY IF EXISTS tenant_read ON public.tenant_settings;
CREATE POLICY tenant_read ON public.tenant_settings FOR SELECT TO authenticated USING (public.tenant_can_manage(salon_id) OR public.is_super_admin());
DROP POLICY IF EXISTS tenant_read ON public.tenant_segments;
CREATE POLICY tenant_read ON public.tenant_segments FOR SELECT TO authenticated USING (public.tenant_can_manage(salon_id) OR public.is_super_admin());
DROP POLICY IF EXISTS tenant_read ON public.tenant_modules;
CREATE POLICY tenant_read ON public.tenant_modules FOR SELECT TO authenticated USING (public.tenant_can_manage(salon_id) OR public.is_super_admin());

REVOKE ALL ON FUNCTION public.tenant_can_manage(uuid), public.tenant_active_modules(uuid), public.tenant_has_module(uuid, text),
  public.get_tenant_profile(uuid), public.provision_tenant(uuid, text, text[], jsonb, jsonb, boolean, text),
  public.save_onboarding_progress(uuid, int, jsonb, boolean), public.set_tenant_module(uuid, text, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.tenant_can_manage(uuid), public.get_tenant_profile(uuid),
  public.provision_tenant(uuid, text, text[], jsonb, jsonb, boolean, text), public.save_onboarding_progress(uuid, int, jsonb, boolean),
  public.set_tenant_module(uuid, text, boolean) TO authenticated, service_role;
-- Módulos ativos: usados por outras RPCs (SECURITY DEFINER) e pelo servidor; o navegador lê via get_tenant_profile.
GRANT EXECUTE ON FUNCTION public.tenant_active_modules(uuid), public.tenant_has_module(uuid, text) TO service_role;

COMMIT;

-- Rollback (manual; só tabelas novas, nada legado é tocado):
-- BEGIN;
-- DROP FUNCTION IF EXISTS public.set_tenant_module(uuid,text,boolean), public.save_onboarding_progress(uuid,int,jsonb,boolean),
--   public.provision_tenant(uuid,text,text[],jsonb,jsonb,boolean,text), public.get_tenant_profile(uuid),
--   public.tenant_has_module(uuid,text), public.tenant_active_modules(uuid), public.tenant_can_manage(uuid);
-- DROP TABLE IF EXISTS public.feature_flags, public.tenant_modules, public.tenant_segments, public.tenant_settings,
--   public.segment_modules, public.business_segments, public.module_dependencies, public.business_modules;
-- COMMIT;
-- Serviços sugeridos criados pelo provisionamento têm description 'Sugestão do modelo do segmento: ...' (podem ser revistos pelo dono).
