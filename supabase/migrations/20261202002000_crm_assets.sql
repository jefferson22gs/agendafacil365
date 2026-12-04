-- Cadastro operacional, sem prontuário. Opt-in por salão e tipo; não promove módulos no catálogo.
BEGIN;

CREATE TABLE IF NOT EXISTS public.crm_asset_modules (
  salon_id uuid NOT NULL REFERENCES public.salons(id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('pets','veiculos')),
  enabled boolean NOT NULL,
  PRIMARY KEY (salon_id, kind)
);
-- A FK composta protege também contra a mudança posterior de salão do cliente.
CREATE UNIQUE INDEX IF NOT EXISTS crm_assets_client_scope ON public.clients(salon_id,id);
CREATE TABLE IF NOT EXISTS public.crm_assets (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  salon_id uuid NOT NULL,
  client_id uuid NOT NULL,
  kind text NOT NULL CHECK (kind IN ('pets','veiculos')),
  label text NOT NULL CHECK (length(label) BETWEEN 1 AND 100 AND label = btrim(label) AND label !~ '[[:cntrl:]]'),
  detail text NOT NULL CHECK (length(detail) BETWEEN 1 AND 60 AND detail = btrim(detail) AND detail !~ '[[:cntrl:]]'),
  CHECK (kind <> 'veiculos' OR detail ~ '^[A-Z]{3}[0-9][A-Z0-9][0-9]{2}$'),
  FOREIGN KEY (salon_id, client_id) REFERENCES public.clients(salon_id,id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS crm_assets_by_client ON public.crm_assets(salon_id,client_id,kind);
CREATE UNIQUE INDEX IF NOT EXISTS crm_assets_plate ON public.crm_assets(salon_id,detail) WHERE kind='veiculos';
ALTER TABLE public.crm_asset_modules ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.crm_assets ENABLE ROW LEVEL SECURITY;
-- Default deny: apenas as RPCs públicas abaixo; sem DML direto via PostgREST.
REVOKE ALL ON public.crm_asset_modules, public.crm_assets FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.crm_asset_module_enabled(p_salon uuid, p_kind text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT public.tenant_has_module(p_salon,'crm') AND public.tenant_has_module(p_salon,'clientes') AND EXISTS (
    SELECT 1 FROM public.crm_asset_modules opt
    JOIN public.business_modules m ON m.key=opt.kind
    WHERE opt.salon_id=p_salon AND opt.kind=p_kind AND opt.enabled
      AND (m.status='planned' OR (m.status IN ('available','beta') AND public.tenant_has_module(p_salon,p_kind)))
      AND NOT EXISTS (SELECT 1 FROM public.tenant_modules t WHERE t.salon_id=p_salon AND t.module_key=p_kind AND NOT t.enabled)
  );
$$;
REVOKE ALL ON FUNCTION public.crm_asset_module_enabled(uuid,text) FROM PUBLIC, anon, authenticated;

-- NULL consulta sem gravar; retorna estado efetivo, não só a preferência local.
CREATE OR REPLACE FUNCTION public.set_crm_asset_module(p_salon uuid,p_kind text,p_enabled boolean DEFAULT NULL)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF NOT public.tenant_can_manage(p_salon) THEN RAISE EXCEPTION 'forbidden' USING ERRCODE='42501'; END IF;
  IF p_kind IS NULL OR p_kind NOT IN ('pets','veiculos') THEN RAISE EXCEPTION 'invalid_asset_kind'; END IF;
  IF p_enabled IS NOT NULL THEN
    INSERT INTO public.crm_asset_modules(salon_id,kind,enabled) VALUES (p_salon,p_kind,p_enabled)
      ON CONFLICT (salon_id,kind) DO UPDATE SET enabled=excluded.enabled;
  END IF;
  RETURN public.crm_asset_module_enabled(p_salon,p_kind);
END $$;

CREATE OR REPLACE FUNCTION public.crm_client_assets(p_salon uuid,p_client uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE pets boolean; vehicles boolean; assets jsonb;
BEGIN
  IF NOT public.salon_staff_can_read(p_salon) THEN RAISE EXCEPTION 'forbidden' USING ERRCODE='42501'; END IF;
  pets := public.crm_asset_module_enabled(p_salon,'pets');
  vehicles := public.crm_asset_module_enabled(p_salon,'veiculos');
  IF NOT pets AND NOT vehicles THEN RETURN jsonb_build_object('pets',false,'veiculos',false,'assets','[]'::jsonb); END IF;
  IF NOT EXISTS (SELECT 1 FROM public.clients WHERE salon_id=p_salon AND id=p_client) THEN RAISE EXCEPTION 'client_not_found'; END IF;
  SELECT coalesce(jsonb_agg(jsonb_build_object('id',a.id,'kind',a.kind,'label',a.label,'detail',a.detail) ORDER BY a.kind, a.label, a.id),'[]'::jsonb)
    INTO assets FROM public.crm_assets a WHERE a.salon_id=p_salon AND a.client_id=p_client
      AND ((a.kind='pets' AND pets) OR (a.kind='veiculos' AND vehicles));
  RETURN jsonb_build_object('pets',pets,'veiculos',vehicles,'assets',assets);
END $$;

CREATE OR REPLACE FUNCTION public.create_crm_client_asset(p_salon uuid,p_client uuid,p_kind text,p_label text,p_detail text)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE asset_id uuid; label text := btrim(p_label); detail text := btrim(p_detail);
BEGIN
  IF NOT public.salon_staff_can_read(p_salon) THEN RAISE EXCEPTION 'forbidden' USING ERRCODE='42501'; END IF;
  IF p_kind IS NULL OR p_kind NOT IN ('pets','veiculos') THEN RAISE EXCEPTION 'invalid_asset_kind'; END IF;
  IF NOT public.crm_asset_module_enabled(p_salon,p_kind) THEN RAISE EXCEPTION 'module_disabled' USING ERRCODE='42501'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.clients WHERE salon_id=p_salon AND id=p_client) THEN RAISE EXCEPTION 'client_not_found'; END IF;
  IF label IS NULL OR length(label) NOT BETWEEN 1 AND 100 OR label ~ '[[:cntrl:]]'
    OR detail IS NULL OR length(detail) NOT BETWEEN 1 AND 60 OR detail ~ '[[:cntrl:]]' THEN RAISE EXCEPTION 'invalid_asset'; END IF;
  IF p_kind='veiculos' THEN
    IF upper(detail) !~ '^[A-Z]{3}-?[0-9][A-Z0-9][0-9]{2}$' THEN RAISE EXCEPTION 'invalid_asset_plate'; END IF;
    detail := replace(upper(detail),'-','');
  END IF;
  INSERT INTO public.crm_assets(salon_id,client_id,kind,label,detail) VALUES(p_salon,p_client,p_kind,label,detail) RETURNING id INTO asset_id;
  RETURN asset_id;
END $$;
REVOKE ALL ON FUNCTION public.set_crm_asset_module(uuid,text,boolean),public.crm_client_assets(uuid,uuid),public.create_crm_client_asset(uuid,uuid,text,text,text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_crm_asset_module(uuid,text,boolean),public.crm_client_assets(uuid,uuid),public.create_crm_client_asset(uuid,uuid,text,text,text) TO authenticated;
COMMIT;

-- Rollback manual (exportar os cadastros antes da remoção):
-- BEGIN;
-- DROP FUNCTION public.create_crm_client_asset(uuid,uuid,text,text,text), public.crm_client_assets(uuid,uuid), public.set_crm_asset_module(uuid,text,boolean);
-- DROP FUNCTION public.crm_asset_module_enabled(uuid,text);
-- DROP TABLE public.crm_assets, public.crm_asset_modules;
-- DROP INDEX public.crm_assets_client_scope;
-- COMMIT;
