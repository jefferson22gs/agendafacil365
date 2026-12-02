-- Trava de módulo no banco (Fase 1): esconder o menu não basta — com o módulo desligado, o painel não grava nas tabelas dele.
-- Política RESTRICTIVE só para escrita do papel authenticated (soma-se às políticas existentes; nunca amplia acesso).
-- Leitura e anônimo não mudam (link público continua igual). Workers/Edge Functions (service_role) não são afetados.
-- Salão legado (sem segmento) tem todos os módulos disponíveis: nenhum efeito nos salões atuais.
BEGIN;

-- Usada dentro de políticas: precisa ser executável pelo papel que grava.
GRANT EXECUTE ON FUNCTION public.tenant_has_module(uuid, text) TO authenticated;

DO $guard$
DECLARE r record;
BEGIN
  FOR r IN SELECT * FROM (VALUES
    ('coupons', 'cupons'), ('products', 'produtos'), ('service_packages', 'pacotes'),
    ('loyalty_settings', 'fidelidade'), ('loyalty_tiers', 'fidelidade'), ('loyalty_rewards', 'fidelidade'),
    ('referral_settings', 'fidelidade'), ('goals', 'fidelidade'), ('lookbook_items', 'fidelidade'),
    ('client_gallery', 'galeria'), ('procedure_return_alerts', 'retornos')
  ) AS t(tbl, module)
  LOOP
    CONTINUE WHEN to_regclass('public.' || r.tbl) IS NULL;
    CONTINUE WHEN NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = r.tbl AND column_name = 'salon_id');
    EXECUTE format('DROP POLICY IF EXISTS module_guard_insert ON public.%I', r.tbl);
    EXECUTE format('DROP POLICY IF EXISTS module_guard_update ON public.%I', r.tbl);
    EXECUTE format('DROP POLICY IF EXISTS module_guard_delete ON public.%I', r.tbl);
    EXECUTE format('CREATE POLICY module_guard_insert ON public.%I AS RESTRICTIVE FOR INSERT TO authenticated WITH CHECK (public.tenant_has_module(salon_id, %L))', r.tbl, r.module);
    EXECUTE format('CREATE POLICY module_guard_update ON public.%I AS RESTRICTIVE FOR UPDATE TO authenticated USING (public.tenant_has_module(salon_id, %L)) WITH CHECK (public.tenant_has_module(salon_id, %L))', r.tbl, r.module, r.module);
    EXECUTE format('CREATE POLICY module_guard_delete ON public.%I AS RESTRICTIVE FOR DELETE TO authenticated USING (public.tenant_has_module(salon_id, %L))', r.tbl, r.module);
  END LOOP;
END $guard$;

COMMIT;

-- Rollback (manual): para cada tabela acima, DROP POLICY module_guard_insert/update/delete;
-- REVOKE EXECUTE ON FUNCTION public.tenant_has_module(uuid, text) FROM authenticated;
