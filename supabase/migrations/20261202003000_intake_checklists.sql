-- Rotinas de entrada (pet shop, estética automotiva, oficina, prestadores): checklist de recebimento na ordem de serviço,
-- fotos privadas e retirada autorizada. Reaproveita work_orders (2700) e crm_assets (2000); nada de sistema paralelo.
--  * wo_checklist_templates: modelos de checklist por empresa (ex.: "Entrada do veículo", "Recepção do pet").
--  * wo_intakes: checklist preenchido na entrada da OS (respostas congeladas + quem conferiu + aceite do cliente).
--    Um por OS; depois de registrado não muda (correção = observação nova).
--  * wo_photos: fotos privadas no bucket 'work-order-photos' (pasta = salão/OS). Só equipe do salão lê; anônimo nunca.
--  * wo_pickup_people: quem pode retirar (além do titular). A entrega (wo_set_status 'delivered') passa a exigir
--    que delivered_to seja o titular ou alguém autorizado, quando a OS tem lista de autorizados.
-- Sem dado clínico: checklist operacional (estado, pertences, avarias). Aditiva e idempotente.
BEGIN;

CREATE TABLE IF NOT EXISTS public.wo_checklist_templates (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  salon_id uuid NOT NULL,
  name text NOT NULL CHECK (length(btrim(name)) BETWEEN 2 AND 80),
  asset_kind text CHECK (asset_kind IS NULL OR asset_kind IN ('pets','veiculos')),
  items jsonb NOT NULL CHECK (jsonb_typeof(items) = 'array' AND jsonb_array_length(items) BETWEEN 1 AND 40),
  archived boolean NOT NULL DEFAULT false,
  version int NOT NULL DEFAULT 1,
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS wo_checklist_templates_salon ON public.wo_checklist_templates(salon_id, archived);

CREATE TABLE IF NOT EXISTS public.wo_intakes (
  work_order_id uuid PRIMARY KEY REFERENCES public.work_orders(id) ON DELETE CASCADE,
  salon_id uuid NOT NULL,
  template_id uuid REFERENCES public.wo_checklist_templates(id),
  template_name text NOT NULL,
  answers jsonb NOT NULL CHECK (jsonb_typeof(answers) = 'array'),
  notes text CHECK (notes IS NULL OR length(notes) <= 2000),
  checked_by uuid DEFAULT auth.uid(),
  client_ack_name text CHECK (client_ack_name IS NULL OR length(client_ack_name) BETWEEN 3 AND 160),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.wo_photos (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  work_order_id uuid NOT NULL REFERENCES public.work_orders(id) ON DELETE CASCADE,
  salon_id uuid NOT NULL,
  stage text NOT NULL CHECK (stage IN ('intake','progress','delivery')),
  path text NOT NULL UNIQUE CHECK (path ~ '^[0-9a-f-]{36}/[0-9a-f-]{36}/[0-9a-f-]{36}\.(jpg|jpeg|png|webp)$'),
  caption text CHECK (caption IS NULL OR length(caption) <= 200),
  uploaded_by uuid DEFAULT auth.uid(),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS wo_photos_wo ON public.wo_photos(work_order_id, created_at);

CREATE TABLE IF NOT EXISTS public.wo_pickup_people (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  work_order_id uuid NOT NULL REFERENCES public.work_orders(id) ON DELETE CASCADE,
  salon_id uuid NOT NULL,
  name text NOT NULL CHECK (length(btrim(name)) BETWEEN 3 AND 160),
  document_last4 text CHECK (document_last4 IS NULL OR document_last4 ~ '^[0-9A-Za-z]{2,4}$'),
  created_by uuid DEFAULT auth.uid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (work_order_id, name)
);

DO $t$ BEGIN
  DROP TRIGGER IF EXISTS wo_intakes_immutable ON public.wo_intakes;
  CREATE TRIGGER wo_intakes_immutable BEFORE UPDATE OR DELETE ON public.wo_intakes FOR EACH ROW EXECUTE FUNCTION public.qo_immutable();
END $t$;

-- Bucket privado das fotos. Leitura só para a equipe do salão (pasta 1 = salão); escrita só pelo servidor (RPC gera caminho).
INSERT INTO storage.buckets(id, name, public, file_size_limit, allowed_mime_types)
VALUES ('work-order-photos', 'work-order-photos', false, 8388608, ARRAY['image/jpeg','image/png','image/webp'])
ON CONFLICT (id) DO UPDATE SET public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

CREATE OR REPLACE FUNCTION public.wo_photo_folder_ok(p_name text, p_write boolean) RETURNS boolean
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE v_salon uuid; v_wo uuid;
BEGIN
  IF p_name !~ '^[0-9a-f-]{36}/[0-9a-f-]{36}/[0-9a-f-]{36}\.(jpg|jpeg|png|webp)$' THEN RETURN false; END IF;
  v_salon := split_part(p_name, '/', 1)::uuid; v_wo := split_part(p_name, '/', 2)::uuid;
  IF NOT public.salon_staff_can_read(v_salon) OR NOT public.tenant_has_module(v_salon, 'ordens_servico') THEN RETURN false; END IF;
  IF NOT EXISTS (SELECT 1 FROM work_orders WHERE id = v_wo AND salon_id = v_salon) THEN RETURN false; END IF;
  -- Escrita: só no caminho reservado pela RPC (linha em wo_photos já criada).
  RETURN NOT p_write OR EXISTS (SELECT 1 FROM wo_photos WHERE path = p_name AND salon_id = v_salon);
END $$;
REVOKE ALL ON FUNCTION public.wo_photo_folder_ok(text, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.wo_photo_folder_ok(text, boolean) TO authenticated;

DROP POLICY IF EXISTS "WO photos read" ON storage.objects;
CREATE POLICY "WO photos read" ON storage.objects FOR SELECT TO authenticated
  USING (bucket_id = 'work-order-photos' AND public.wo_photo_folder_ok(name, false));
DROP POLICY IF EXISTS "WO photos insert" ON storage.objects;
CREATE POLICY "WO photos insert" ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (bucket_id = 'work-order-photos' AND public.wo_photo_folder_ok(name, true));

-- RPCs ----------------------------------------------------------------------------------------------------------------
-- items = [{label, kind: 'check'|'text'}]
CREATE OR REPLACE FUNCTION public.wo_save_template(p_salon uuid, p_template uuid, p_name text, p_asset_kind text, p_items jsonb)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_id uuid; it jsonb;
BEGIN
  PERFORM public.qo_require(p_salon, 'ordens_servico');
  IF NOT public.tenant_can_manage(p_salon) THEN RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501'; END IF;
  IF p_name IS NULL OR length(btrim(p_name)) NOT BETWEEN 2 AND 80 OR (p_asset_kind IS NOT NULL AND p_asset_kind NOT IN ('pets','veiculos'))
     OR p_items IS NULL OR jsonb_typeof(p_items) <> 'array' OR jsonb_array_length(p_items) NOT BETWEEN 1 AND 40 THEN RAISE EXCEPTION 'invalid_template'; END IF;
  FOR it IN SELECT * FROM jsonb_array_elements(p_items) LOOP
    IF length(btrim(coalesce(it->>'label', ''))) NOT BETWEEN 1 AND 120 OR coalesce(it->>'kind', '') NOT IN ('check','text') THEN RAISE EXCEPTION 'invalid_template'; END IF;
  END LOOP;
  IF p_template IS NULL THEN
    INSERT INTO wo_checklist_templates(salon_id, name, asset_kind, items) VALUES (p_salon, btrim(p_name), p_asset_kind, p_items) RETURNING id INTO v_id;
  ELSE
    UPDATE wo_checklist_templates SET name = btrim(p_name), asset_kind = p_asset_kind, items = p_items, version = version + 1, updated_at = now()
     WHERE id = p_template AND salon_id = p_salon RETURNING id INTO v_id;
    IF v_id IS NULL THEN RAISE EXCEPTION 'template_not_found'; END IF;
  END IF;
  RETURN v_id;
END $$;

CREATE OR REPLACE FUNCTION public.wo_list_templates(p_salon uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  PERFORM public.qo_require(p_salon, 'ordens_servico');
  RETURN coalesce((SELECT jsonb_agg(jsonb_build_object('id', id, 'name', name, 'asset_kind', asset_kind, 'items', items, 'version', version) ORDER BY name)
    FROM wo_checklist_templates WHERE salon_id = p_salon AND NOT archived), '[]'::jsonb);
END $$;

-- Registra o checklist de entrada (uma vez por OS). answers = [{label, value}] na ordem do modelo.
CREATE OR REPLACE FUNCTION public.wo_record_intake(p_salon uuid, p_wo uuid, p_template uuid, p_answers jsonb, p_notes text, p_client_ack text)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE w work_orders; t wo_checklist_templates; v_out jsonb := '[]'::jsonb; it jsonb; ans jsonb; i int := 0;
BEGIN
  PERFORM public.qo_require(p_salon, 'ordens_servico');
  SELECT * INTO w FROM work_orders WHERE id = p_wo AND salon_id = p_salon FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'work_order_not_found'; END IF;
  IF w.status IN ('delivered','cancelled') THEN RAISE EXCEPTION 'work_order_locked'; END IF;
  IF EXISTS (SELECT 1 FROM wo_intakes WHERE work_order_id = p_wo) THEN RAISE EXCEPTION 'intake_exists'; END IF;
  SELECT * INTO t FROM wo_checklist_templates WHERE id = p_template AND salon_id = p_salon AND NOT archived;
  IF NOT FOUND THEN RAISE EXCEPTION 'template_not_found'; END IF;
  IF p_answers IS NULL OR jsonb_typeof(p_answers) <> 'array' OR jsonb_array_length(p_answers) <> jsonb_array_length(t.items) THEN RAISE EXCEPTION 'invalid_answers'; END IF;
  FOR it IN SELECT * FROM jsonb_array_elements(t.items) LOOP
    ans := p_answers->i;
    IF it->>'kind' = 'check' AND jsonb_typeof(ans->'value') <> 'boolean' THEN RAISE EXCEPTION 'invalid_answers'; END IF;
    IF it->>'kind' = 'text' AND (jsonb_typeof(ans->'value') <> 'string' OR length(ans->>'value') > 500) THEN RAISE EXCEPTION 'invalid_answers'; END IF;
    v_out := v_out || jsonb_build_array(jsonb_build_object('label', it->>'label', 'kind', it->>'kind', 'value', ans->'value'));
    i := i + 1;
  END LOOP;
  IF p_client_ack IS NOT NULL AND length(btrim(p_client_ack)) NOT BETWEEN 3 AND 160 THEN RAISE EXCEPTION 'invalid_answers'; END IF;
  INSERT INTO wo_intakes(work_order_id, salon_id, template_id, template_name, answers, notes, client_ack_name)
  VALUES (p_wo, p_salon, t.id, t.name || ' (v' || t.version || ')', v_out, left(nullif(btrim(coalesce(p_notes, '')), ''), 2000), nullif(btrim(coalesce(p_client_ack, '')), ''));
  PERFORM public.wo_log(p_wo, p_salon, 'intake', t.name);
  RETURN true;
END $$;

-- Reserva o caminho da foto (o navegador envia o arquivo para esse caminho; a política só aceita caminho reservado).
CREATE OR REPLACE FUNCTION public.wo_reserve_photo(p_salon uuid, p_wo uuid, p_stage text, p_ext text, p_caption text DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_id uuid := gen_random_uuid(); v_path text;
BEGIN
  PERFORM public.qo_require(p_salon, 'ordens_servico');
  IF NOT EXISTS (SELECT 1 FROM work_orders WHERE id = p_wo AND salon_id = p_salon AND status <> 'cancelled') THEN RAISE EXCEPTION 'work_order_not_found'; END IF;
  IF p_stage NOT IN ('intake','progress','delivery') OR lower(coalesce(p_ext, '')) NOT IN ('jpg','jpeg','png','webp') THEN RAISE EXCEPTION 'invalid_photo'; END IF;
  IF (SELECT count(*) FROM wo_photos WHERE work_order_id = p_wo) >= 40 THEN RAISE EXCEPTION 'too_many_photos'; END IF;
  v_path := p_salon || '/' || p_wo || '/' || v_id || '.' || lower(p_ext);
  INSERT INTO wo_photos(id, work_order_id, salon_id, stage, path, caption) VALUES (v_id, p_wo, p_salon, p_stage, v_path, left(nullif(btrim(coalesce(p_caption, '')), ''), 200));
  RETURN jsonb_build_object('id', v_id, 'path', v_path, 'bucket', 'work-order-photos');
END $$;

CREATE OR REPLACE FUNCTION public.wo_set_pickup_people(p_salon uuid, p_wo uuid, p_people jsonb)
RETURNS int LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE pp jsonb;
BEGIN
  PERFORM public.qo_require(p_salon, 'ordens_servico');
  IF NOT EXISTS (SELECT 1 FROM work_orders WHERE id = p_wo AND salon_id = p_salon AND status NOT IN ('delivered','cancelled')) THEN RAISE EXCEPTION 'work_order_locked'; END IF;
  IF p_people IS NULL OR jsonb_typeof(p_people) <> 'array' OR jsonb_array_length(p_people) > 5 THEN RAISE EXCEPTION 'invalid_people'; END IF;
  FOR pp IN SELECT * FROM jsonb_array_elements(p_people) LOOP
    IF length(btrim(coalesce(pp->>'name', ''))) NOT BETWEEN 3 AND 160 OR (pp->>'document_last4' IS NOT NULL AND pp->>'document_last4' !~ '^[0-9A-Za-z]{2,4}$') THEN RAISE EXCEPTION 'invalid_people'; END IF;
  END LOOP;
  DELETE FROM wo_pickup_people WHERE work_order_id = p_wo;
  INSERT INTO wo_pickup_people(work_order_id, salon_id, name, document_last4)
  SELECT DISTINCT ON (lower(btrim(e->>'name'))) p_wo, p_salon, btrim(e->>'name'), nullif(e->>'document_last4', '') FROM jsonb_array_elements(p_people) e;
  PERFORM public.wo_log(p_wo, p_salon, 'pickup_people', (SELECT count(*) FROM wo_pickup_people WHERE work_order_id = p_wo)::text || ' autorizado(s)');
  RETURN (SELECT count(*) FROM wo_pickup_people WHERE work_order_id = p_wo)::int;
END $$;

-- Dados de entrada da OS para a tela (checklist, fotos, autorizados).
CREATE OR REPLACE FUNCTION public.wo_intake_get(p_salon uuid, p_wo uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  PERFORM public.qo_require(p_salon, 'ordens_servico');
  IF NOT EXISTS (SELECT 1 FROM work_orders WHERE id = p_wo AND salon_id = p_salon) THEN RAISE EXCEPTION 'work_order_not_found'; END IF;
  RETURN jsonb_build_object(
    'intake', (SELECT to_jsonb(i) - 'salon_id' FROM wo_intakes i WHERE i.work_order_id = p_wo),
    'photos', coalesce((SELECT jsonb_agg(jsonb_build_object('id', id, 'stage', stage, 'path', path, 'caption', caption, 'at', created_at) ORDER BY created_at) FROM wo_photos WHERE work_order_id = p_wo), '[]'::jsonb),
    'pickup_people', coalesce((SELECT jsonb_agg(jsonb_build_object('name', name, 'document_last4', document_last4) ORDER BY name) FROM wo_pickup_people WHERE work_order_id = p_wo), '[]'::jsonb));
END $$;

-- Entrega: com lista de autorizados, delivered_to precisa ser o titular ou alguém da lista (sem diferenciar maiúsculas).
DO $d$
DECLARE v_def text; v_new text;
BEGIN
  v_def := pg_get_functiondef('public.wo_set_status(uuid,uuid,text,text,text)'::regprocedure);
  IF position('pickup_not_authorized' IN v_def) = 0 THEN
    v_new := replace(v_def, $a$  IF p_status = 'cancelled' AND (p_note IS NULL OR length(btrim(p_note)) < 3) THEN RAISE EXCEPTION 'reason_required'; END IF;$a$,
      $b$  IF p_status = 'cancelled' AND (p_note IS NULL OR length(btrim(p_note)) < 3) THEN RAISE EXCEPTION 'reason_required'; END IF;
  IF p_status = 'delivered' AND EXISTS (SELECT 1 FROM wo_pickup_people WHERE work_order_id = w.id)
     AND lower(regexp_replace(btrim(p_delivered_to), '\s+', ' ', 'g')) <> lower(regexp_replace(btrim((SELECT name FROM clients WHERE id = w.client_id)), '\s+', ' ', 'g'))
     AND NOT EXISTS (SELECT 1 FROM wo_pickup_people WHERE work_order_id = w.id AND lower(regexp_replace(btrim(name), '\s+', ' ', 'g')) = lower(regexp_replace(btrim(p_delivered_to), '\s+', ' ', 'g')))
  THEN RAISE EXCEPTION 'pickup_not_authorized'; END IF;$b$);
    IF v_new = v_def THEN RAISE EXCEPTION 'intake_patch_failed: wo_set_status'; END IF;
    EXECUTE v_new;
  END IF;
END $d$;

-- Permissões ----------------------------------------------------------------------------------------------------------
DO $g$ DECLARE t text; BEGIN
  FOREACH t IN ARRAY ARRAY['wo_checklist_templates','wo_intakes','wo_photos','wo_pickup_people'] LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('REVOKE ALL ON public.%I FROM PUBLIC, anon, authenticated', t);
    EXECUTE format('GRANT ALL ON public.%I TO service_role', t);
    EXECUTE format('GRANT SELECT ON public.%I TO authenticated', t);
    EXECUTE format('DROP POLICY IF EXISTS %1$s_read ON public.%1$I', t);
    EXECUTE format('CREATE POLICY %1$s_read ON public.%1$I FOR SELECT TO authenticated USING (public.salon_staff_can_read(salon_id))', t);
  END LOOP;
END $g$;
REVOKE ALL ON FUNCTION public.wo_save_template(uuid, uuid, text, text, jsonb), public.wo_list_templates(uuid),
  public.wo_record_intake(uuid, uuid, uuid, jsonb, text, text), public.wo_reserve_photo(uuid, uuid, text, text, text),
  public.wo_set_pickup_people(uuid, uuid, jsonb), public.wo_intake_get(uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.wo_save_template(uuid, uuid, text, text, jsonb), public.wo_list_templates(uuid),
  public.wo_record_intake(uuid, uuid, uuid, jsonb, text, text), public.wo_reserve_photo(uuid, uuid, text, text, text),
  public.wo_set_pickup_people(uuid, uuid, jsonb), public.wo_intake_get(uuid, uuid) TO authenticated;

COMMIT;

-- Rollback (manual; exportar checklists e baixar as fotos antes):
--  recriar wo_set_status como em 20261202002700; DROP POLICY "WO photos read"/"WO photos insert" ON storage.objects;
--  esvaziar o bucket pelo painel antes de DELETE FROM storage.buckets WHERE id='work-order-photos';
--  DROP FUNCTION das RPCs acima e wo_photo_folder_ok; DROP TABLE public.wo_pickup_people, public.wo_photos, public.wo_intakes, public.wo_checklist_templates;
