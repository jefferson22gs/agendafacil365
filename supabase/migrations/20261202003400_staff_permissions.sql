-- Permissões granulares da equipe (camada aditiva sobre user_roles; o enum user_role não muda).
--  * staff_roles: função de um membro da equipe no salão (gestor, recepção, financeiro, estoquista, atendente).
--    Só para quem já é equipe (user_roles admin/professional do salão). Dono e administrador definem.
--  * staff_role_permissions: matriz função → permissão (catálogo fixo, sem escrita por cliente).
--  * tenant_can(salon, perm): dono e administrador podem tudo que é administrativo; demais conforme a função.
--    'clinical.read' NÃO está em nenhuma função: dado clínico continua só para o profissional responsável (módulos restritos).
--  * Aplicada nos módulos novos: financeiro completo (finance.manage), estoque (stock.manage), matrículas (memberships.manage).
--    O comportamento de dono/administrador não muda; quem não tem função continua como antes.
-- Aditiva e idempotente.
BEGIN;

CREATE TABLE IF NOT EXISTS public.staff_role_permissions (
  role text NOT NULL CHECK (role IN ('manager','receptionist','finance','stock','attendant')),
  perm text NOT NULL CHECK (perm IN ('schedule.manage','clients.manage','finance.manage','stock.manage','memberships.manage','work_orders.manage','reports.read')),
  PRIMARY KEY (role, perm)
);
INSERT INTO public.staff_role_permissions(role, perm) VALUES
  ('manager','schedule.manage'), ('manager','clients.manage'), ('manager','finance.manage'), ('manager','stock.manage'),
  ('manager','memberships.manage'), ('manager','work_orders.manage'), ('manager','reports.read'),
  ('receptionist','schedule.manage'), ('receptionist','clients.manage'), ('receptionist','memberships.manage'),
  ('finance','finance.manage'), ('finance','reports.read'),
  ('stock','stock.manage'),
  ('attendant','schedule.manage')
ON CONFLICT DO NOTHING;

CREATE TABLE IF NOT EXISTS public.staff_roles (
  salon_id uuid NOT NULL REFERENCES public.salons(id) ON DELETE CASCADE,
  user_id uuid NOT NULL,
  role text NOT NULL CHECK (role IN ('manager','receptionist','finance','stock','attendant')),
  updated_by uuid DEFAULT auth.uid(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (salon_id, user_id)
);

CREATE TABLE IF NOT EXISTS public.staff_role_audit (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  salon_id uuid NOT NULL,
  user_id uuid NOT NULL,
  old_role text,
  new_role text,
  actor uuid DEFAULT auth.uid(),
  created_at timestamptz NOT NULL DEFAULT now()
);
DROP TRIGGER IF EXISTS staff_role_audit_immutable ON public.staff_role_audit;
CREATE TRIGGER staff_role_audit_immutable BEFORE UPDATE OR DELETE ON public.staff_role_audit FOR EACH ROW EXECUTE FUNCTION public.audit_immutable();

CREATE OR REPLACE FUNCTION public.tenant_can(p_salon uuid, p_perm text) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT auth.uid() IS NOT NULL AND (
    public.tenant_can_manage(p_salon)
    OR (public.salon_staff_can_read(p_salon) AND EXISTS (
      SELECT 1 FROM staff_roles r JOIN staff_role_permissions rp ON rp.role = r.role
       WHERE r.salon_id = p_salon AND r.user_id = auth.uid() AND rp.perm = p_perm)));
$$;

-- Aplicar nos módulos novos (troca a exigência de dono/administrador pela permissão correspondente).
DO $p$
DECLARE f text; v_def text; v_new text; v_from text; v_to text;
BEGIN
  FOR f, v_from, v_to IN VALUES
    ('public.fin_require(uuid)', 'IF NOT public.tenant_can_manage(p_salon) THEN', 'IF NOT public.tenant_can(p_salon, ''finance.manage'') THEN'),
    ('public.inv_require(uuid)', 'IF NOT public.tenant_can_manage(p_salon) THEN', 'IF NOT public.tenant_can(p_salon, ''stock.manage'') THEN'),
    ('public.mb_require(uuid,boolean)', 'IF p_manage AND NOT public.tenant_can_manage(p_salon) THEN', 'IF p_manage AND NOT public.tenant_can(p_salon, ''memberships.manage'') THEN')
  LOOP
    CONTINUE WHEN to_regprocedure(f) IS NULL;
    v_def := pg_get_functiondef(f::regprocedure);
    CONTINUE WHEN position('tenant_can(p_salon' IN v_def) > 0;
    v_new := replace(v_def, v_from, v_to);
    IF v_new = v_def THEN RAISE EXCEPTION 'perm_patch_failed: %', f; END IF;
    EXECUTE v_new;
  END LOOP;
END $p$;

-- RPCs ----------------------------------------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.staff_display_name(p_salon uuid, p_user uuid) RETURNS text
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE v text;
BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'professionals' AND column_name = 'user_id') THEN
    EXECUTE 'SELECT name FROM public.professionals WHERE salon_id = $1 AND user_id = $2 LIMIT 1' INTO v USING p_salon, p_user;
  END IF;
  RETURN v;
END $$;
REVOKE ALL ON FUNCTION public.staff_display_name(uuid, uuid) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.staff_list(p_salon uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT public.tenant_can_manage(p_salon) THEN RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501'; END IF;
  -- Nome pelo cadastro de profissional quando vinculado (professionals.user_id existe em produção).
  RETURN coalesce((SELECT jsonb_agg(jsonb_build_object('user_id', u.user_id, 'base_role', u.role::text,
      'name', coalesce(public.staff_display_name(p_salon, u.user_id), 'Membro da equipe'),
      'role', (SELECT r.role FROM staff_roles r WHERE r.salon_id = p_salon AND r.user_id = u.user_id)) ORDER BY u.role::text, u.user_id)
    FROM (SELECT DISTINCT user_id, role FROM user_roles WHERE salon_id = p_salon AND role::text IN ('admin','professional')) u), '[]'::jsonb);
END $$;

CREATE OR REPLACE FUNCTION public.staff_set_role(p_salon uuid, p_user uuid, p_role text)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_old text;
BEGIN
  IF NOT public.tenant_can_manage(p_salon) THEN RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501'; END IF;
  IF p_role IS NOT NULL AND p_role NOT IN ('manager','receptionist','finance','stock','attendant') THEN RAISE EXCEPTION 'invalid_role'; END IF;
  IF p_user = auth.uid() THEN RAISE EXCEPTION 'cannot_change_self'; END IF;
  IF NOT EXISTS (SELECT 1 FROM user_roles WHERE salon_id = p_salon AND user_id = p_user AND role::text = 'professional') THEN RAISE EXCEPTION 'not_staff'; END IF;
  SELECT role INTO v_old FROM staff_roles WHERE salon_id = p_salon AND user_id = p_user;
  IF p_role IS NULL THEN DELETE FROM staff_roles WHERE salon_id = p_salon AND user_id = p_user;
  ELSE
    INSERT INTO staff_roles(salon_id, user_id, role) VALUES (p_salon, p_user, p_role)
    ON CONFLICT (salon_id, user_id) DO UPDATE SET role = excluded.role, updated_by = auth.uid(), updated_at = now();
  END IF;
  IF v_old IS DISTINCT FROM p_role THEN INSERT INTO staff_role_audit(salon_id, user_id, old_role, new_role) VALUES (p_salon, p_user, v_old, p_role); END IF;
  RETURN p_role;
END $$;

-- O que o usuário logado pode fazer neste salão (o front usa para mostrar telas; o servidor revalida).
CREATE OR REPLACE FUNCTION public.my_permissions(p_salon uuid)
RETURNS text[] LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT CASE WHEN public.tenant_can_manage(p_salon) THEN ARRAY(SELECT DISTINCT perm FROM staff_role_permissions ORDER BY perm)
    WHEN public.salon_staff_can_read(p_salon) THEN coalesce((SELECT array_agg(rp.perm ORDER BY rp.perm) FROM staff_roles r JOIN staff_role_permissions rp ON rp.role = r.role
      WHERE r.salon_id = p_salon AND r.user_id = auth.uid()), '{}') ELSE '{}' END;
$$;

ALTER TABLE public.staff_roles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.staff_role_permissions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.staff_role_audit ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.staff_roles, public.staff_role_permissions, public.staff_role_audit FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.staff_roles, public.staff_role_permissions, public.staff_role_audit TO service_role;
REVOKE ALL ON FUNCTION public.tenant_can(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.tenant_can(uuid, text) TO authenticated, service_role;
REVOKE ALL ON FUNCTION public.staff_list(uuid), public.staff_set_role(uuid, uuid, text), public.my_permissions(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.staff_list(uuid), public.staff_set_role(uuid, uuid, text), public.my_permissions(uuid) TO authenticated;

COMMIT;

-- Rollback (manual): recriar fin_require/inv_require/mb_require com tenant_can_manage (como nas migrations 2800/2900/3100);
--  DROP FUNCTION public.my_permissions(uuid), public.staff_set_role(uuid, uuid, text), public.staff_list(uuid), public.tenant_can(uuid, text);
--  DROP TABLE public.staff_role_audit, public.staff_roles, public.staff_role_permissions;
