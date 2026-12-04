-- CRM administrativo. Nenhum campo pré-criado; não altera nem exige dados dos clientes legados.
BEGIN;
CREATE TABLE IF NOT EXISTS public.crm_custom_fields (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), salon_id uuid NOT NULL REFERENCES public.salons ON DELETE CASCADE,
  segment_key text REFERENCES public.business_segments(key), key text NOT NULL CHECK (key ~ '^[a-z][a-z0-9_]{0,39}$'),
  label text NOT NULL CHECK (label = btrim(label) AND length(label) BETWEEN 1 AND 80),
  type text NOT NULL CHECK (type IN ('text','number','date','boolean','select')), options text[] NOT NULL DEFAULT '{}',
  required boolean NOT NULL DEFAULT false, position integer NOT NULL DEFAULT 0 CHECK (position BETWEEN 0 AND 9999),
  UNIQUE (salon_id,id)
);
CREATE UNIQUE INDEX IF NOT EXISTS crm_custom_fields_scope_key ON public.crm_custom_fields(salon_id,coalesce(segment_key,''),key);
CREATE TABLE IF NOT EXISTS public.crm_client_field_values (
  salon_id uuid NOT NULL, client_id uuid NOT NULL REFERENCES public.clients ON DELETE CASCADE,
  field_id uuid NOT NULL, value jsonb NOT NULL, PRIMARY KEY(client_id,field_id),
  FOREIGN KEY(salon_id,field_id) REFERENCES public.crm_custom_fields(salon_id,id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS crm_field_values_field ON public.crm_client_field_values(salon_id,field_id);

-- Uma definição é estável: mudar tipo/opções invalidaria valores antigos. API v1 só adiciona definições.
CREATE OR REPLACE FUNCTION public.crm_custom_definition_guard() RETURNS trigger
LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  IF TG_OP='UPDATE' THEN RAISE EXCEPTION 'field_definition_immutable'; END IF;
  IF NEW.type='select' THEN
    IF cardinality(NEW.options) NOT BETWEEN 1 AND 40 OR array_ndims(NEW.options) <> 1 OR
       EXISTS (SELECT 1 FROM unnest(NEW.options) o WHERE o IS NULL OR o <> btrim(o) OR length(o) NOT BETWEEN 1 AND 80) OR
       (SELECT count(DISTINCT lower(o)) FROM unnest(NEW.options) o) <> cardinality(NEW.options)
    THEN RAISE EXCEPTION 'invalid_options'; END IF;
  ELSIF cardinality(NEW.options) <> 0 THEN RAISE EXCEPTION 'invalid_options'; END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS crm_custom_definition_guard ON public.crm_custom_fields;
CREATE TRIGGER crm_custom_definition_guard BEFORE INSERT OR UPDATE ON public.crm_custom_fields FOR EACH ROW EXECUTE FUNCTION public.crm_custom_definition_guard();

CREATE OR REPLACE FUNCTION public.crm_custom_value_guard() RETURNS trigger
LANGUAGE plpgsql SET search_path = '' AS $$
DECLARE f public.crm_custom_fields; s text := NEW.value #>> '{}'; ok boolean;
BEGIN
  SELECT * INTO f FROM public.crm_custom_fields WHERE salon_id=NEW.salon_id AND id=NEW.field_id;
  IF NOT FOUND OR NOT EXISTS(SELECT 1 FROM public.clients WHERE id=NEW.client_id AND salon_id=NEW.salon_id) THEN RAISE EXCEPTION 'invalid_field'; END IF;
  ok := CASE f.type WHEN 'text' THEN jsonb_typeof(NEW.value)='string' AND length(s) <= 1000 AND s ~ '[^[:space:]]'
    WHEN 'number' THEN jsonb_typeof(NEW.value)='number' WHEN 'boolean' THEN jsonb_typeof(NEW.value)='boolean'
    WHEN 'select' THEN jsonb_typeof(NEW.value)='string' AND s=ANY(f.options)
    WHEN 'date' THEN jsonb_typeof(NEW.value)='string' AND s ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' END;
  IF ok IS NOT TRUE THEN RAISE EXCEPTION 'invalid_field_value'; END IF;
  IF f.type='date' THEN PERFORM s::date; END IF;
  RETURN NEW;
EXCEPTION WHEN datetime_field_overflow OR invalid_datetime_format THEN RAISE EXCEPTION 'invalid_field_value';
END $$;
DROP TRIGGER IF EXISTS crm_custom_value_guard ON public.crm_client_field_values;
CREATE TRIGGER crm_custom_value_guard BEFORE INSERT OR UPDATE ON public.crm_client_field_values FOR EACH ROW EXECUTE FUNCTION public.crm_custom_value_guard();

-- SECURITY DEFINER pois tenant_segments não é visível diretamente para profissionais. Nenhuma consulta sem vínculo.
CREATE OR REPLACE FUNCTION public.crm_custom_field_visible(p_salon uuid,p_segment text) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
 SELECT public.salon_staff_can_read(p_salon) AND (p_segment IS NULL OR EXISTS(
   SELECT 1 FROM public.tenant_segments WHERE salon_id=p_salon AND segment_key=p_segment))
$$;
ALTER TABLE public.crm_custom_fields ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.crm_client_field_values ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.crm_custom_fields,public.crm_client_field_values FROM PUBLIC,anon,authenticated;
GRANT SELECT ON public.crm_custom_fields,public.crm_client_field_values TO authenticated;
DROP POLICY IF EXISTS crm_custom_fields_read ON public.crm_custom_fields;
CREATE POLICY crm_custom_fields_read ON public.crm_custom_fields FOR SELECT TO authenticated USING(public.crm_custom_field_visible(salon_id,segment_key));
DROP POLICY IF EXISTS crm_custom_values_read ON public.crm_client_field_values;
CREATE POLICY crm_custom_values_read ON public.crm_client_field_values FOR SELECT TO authenticated USING(EXISTS(
 SELECT 1 FROM public.crm_custom_fields f WHERE f.id=field_id AND f.salon_id=crm_client_field_values.salon_id));

CREATE OR REPLACE FUNCTION public.crm_define_custom_field(p_salon uuid,p_key text,p_label text,p_type text,p_options text[],p_required boolean,p_position integer,p_segment text)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE new_id uuid;
BEGIN
  IF NOT public.tenant_can_manage(p_salon) OR NOT EXISTS(SELECT 1 FROM public.salons WHERE id=p_salon AND owner_id=auth.uid()) THEN RAISE EXCEPTION 'forbidden' USING ERRCODE='42501'; END IF;
  IF NOT public.tenant_has_module(p_salon,'crm') THEN RAISE EXCEPTION 'module_disabled'; END IF;
  IF NOT public.crm_custom_field_visible(p_salon,p_segment) THEN RAISE EXCEPTION 'invalid_segment'; END IF;
  INSERT INTO public.crm_custom_fields(salon_id,key,label,type,options,required,position,segment_key)
  VALUES(p_salon,p_key,btrim(p_label),p_type,p_options,p_required,p_position,p_segment) RETURNING id INTO new_id;
  RETURN new_id;
END $$;

CREATE OR REPLACE FUNCTION public.crm_get_custom_fields(p_salon uuid,p_client uuid) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF NOT public.salon_staff_can_read(p_salon) THEN RAISE EXCEPTION 'forbidden' USING ERRCODE='42501'; END IF;
  IF NOT EXISTS(SELECT 1 FROM public.clients WHERE salon_id=p_salon AND id=p_client) THEN RAISE EXCEPTION 'client_not_found'; END IF;
  RETURN (SELECT jsonb_build_object(
    'fields',coalesce(jsonb_agg(to_jsonb(f)-'salon_id' ORDER BY f.position,f.label,f.id),'[]'),
    'values',coalesce(jsonb_object_agg(f.id,v.value) FILTER(WHERE v.value IS NOT NULL),'{}'),
    'segments',(SELECT coalesce(jsonb_agg(jsonb_build_object('key',s.key,'label',s.label) ORDER BY s.label),'[]') FROM public.tenant_segments ts JOIN public.business_segments s ON s.key=ts.segment_key WHERE ts.salon_id=p_salon),
    'writable',public.tenant_has_module(p_salon,'crm'))
    FROM public.crm_custom_fields f LEFT JOIN public.crm_client_field_values v ON v.field_id=f.id AND v.client_id=p_client AND v.salon_id=p_salon
    WHERE f.salon_id=p_salon AND public.crm_custom_field_visible(p_salon,f.segment_key));
END $$;

-- Patch atômico indexado pelo UUID da definição. Chave ausente preserva; null limpa opcional.
-- Obrigatoriedade vale no salvamento do formulário, nunca na criação de um cliente legado.
CREATE OR REPLACE FUNCTION public.crm_save_custom_fields(p_salon uuid,p_client uuid,p_values jsonb) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE item record; f public.crm_custom_fields;
BEGIN
  IF NOT public.salon_staff_can_read(p_salon) THEN RAISE EXCEPTION 'forbidden' USING ERRCODE='42501'; END IF;
  IF NOT public.tenant_has_module(p_salon,'crm') THEN RAISE EXCEPTION 'module_disabled'; END IF;
  PERFORM 1 FROM public.clients WHERE id=p_client AND salon_id=p_salon FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'client_not_found'; END IF;
  IF jsonb_typeof(p_values) IS DISTINCT FROM 'object' THEN RAISE EXCEPTION 'invalid_values'; END IF;
  FOR item IN SELECT * FROM jsonb_each(p_values) LOOP
    IF item.key !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN RAISE EXCEPTION 'invalid_field'; END IF;
    SELECT * INTO f FROM public.crm_custom_fields WHERE id=item.key::uuid AND salon_id=p_salon;
    IF NOT FOUND OR NOT public.crm_custom_field_visible(p_salon,f.segment_key) THEN RAISE EXCEPTION 'invalid_field'; END IF;
    IF item.value='null'::jsonb THEN
      IF f.required THEN RAISE EXCEPTION 'required_field'; END IF;
      DELETE FROM public.crm_client_field_values WHERE client_id=p_client AND field_id=f.id AND salon_id=p_salon;
    ELSE
      INSERT INTO public.crm_client_field_values(salon_id,client_id,field_id,value) VALUES(p_salon,p_client,f.id,item.value)
      ON CONFLICT(client_id,field_id) DO UPDATE SET value=excluded.value;
    END IF;
  END LOOP;
  IF EXISTS(SELECT 1 FROM public.crm_custom_fields cf WHERE cf.salon_id=p_salon AND cf.required AND public.crm_custom_field_visible(p_salon,cf.segment_key)
    AND NOT EXISTS(SELECT 1 FROM public.crm_client_field_values v WHERE v.client_id=p_client AND v.field_id=cf.id AND v.salon_id=p_salon)) THEN RAISE EXCEPTION 'required_field'; END IF;
END $$;
REVOKE ALL ON FUNCTION public.crm_custom_definition_guard(),public.crm_custom_value_guard(),public.crm_custom_field_visible(uuid,text),public.crm_get_custom_fields(uuid,uuid),public.crm_define_custom_field(uuid,text,text,text,text[],boolean,integer,text),public.crm_save_custom_fields(uuid,uuid,jsonb) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.crm_custom_field_visible(uuid,text),public.crm_get_custom_fields(uuid,uuid),public.crm_define_custom_field(uuid,text,text,text,text[],boolean,integer,text),public.crm_save_custom_fields(uuid,uuid,jsonb) TO authenticated;
COMMIT;
-- Rollback manual (exportar os dados novos antes):
-- BEGIN;
-- DROP FUNCTION public.crm_get_custom_fields(uuid,uuid),public.crm_define_custom_field(uuid,text,text,text,text[],boolean,integer,text),public.crm_save_custom_fields(uuid,uuid,jsonb);
-- DROP TABLE public.crm_client_field_values,public.crm_custom_fields;
-- DROP FUNCTION public.crm_custom_field_visible(uuid,text),public.crm_custom_definition_guard(),public.crm_custom_value_guard();
-- COMMIT;
