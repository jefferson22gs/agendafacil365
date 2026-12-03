-- CRM 2.0, parte 1 (módulo universal 3): etiquetas de clientes e tarefas com responsável e prazo.
-- Acesso direto pela API com RLS (sem RPC): leitura para a equipe do salão; escrita conforme o papel e com o módulo 'crm' ligado.
--  * Etiquetas: só quem administra o salão cria/edita/apaga; a equipe aplica e remove etiquetas dos clientes.
--  * Tarefas: a equipe cria e atualiza; só quem administra apaga. Cliente e responsável precisam ser do mesmo salão.
-- Aditiva: nada muda nas tabelas legadas.
BEGIN;

CREATE TABLE IF NOT EXISTS public.crm_tags (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  salon_id uuid NOT NULL REFERENCES public.salons(id) ON DELETE CASCADE,
  name text NOT NULL CHECK (length(btrim(name)) BETWEEN 1 AND 40),
  color text NOT NULL DEFAULT 'slate' CHECK (color IN ('slate','red','orange','amber','green','teal','blue','violet','pink')),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS crm_tags_name ON public.crm_tags(salon_id, lower(btrim(name)));

CREATE TABLE IF NOT EXISTS public.crm_client_tags (
  salon_id uuid NOT NULL REFERENCES public.salons(id) ON DELETE CASCADE,
  client_id uuid NOT NULL REFERENCES public.clients(id) ON DELETE CASCADE,
  tag_id uuid NOT NULL REFERENCES public.crm_tags(id) ON DELETE CASCADE,
  created_by uuid DEFAULT auth.uid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (client_id, tag_id)
);
CREATE INDEX IF NOT EXISTS crm_client_tags_tag ON public.crm_client_tags(tag_id);

CREATE TABLE IF NOT EXISTS public.crm_tasks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  salon_id uuid NOT NULL REFERENCES public.salons(id) ON DELETE CASCADE,
  client_id uuid REFERENCES public.clients(id) ON DELETE SET NULL,
  title text NOT NULL CHECK (length(btrim(title)) BETWEEN 1 AND 160),
  notes text CHECK (notes IS NULL OR length(notes) <= 2000),
  assigned_to uuid,
  due_at timestamptz,
  priority text NOT NULL DEFAULT 'normal' CHECK (priority IN ('low','normal','high')),
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open','done','cancelled')),
  done_at timestamptz,
  created_by uuid DEFAULT auth.uid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS crm_tasks_open ON public.crm_tasks(salon_id, status, due_at);
CREATE INDEX IF NOT EXISTS crm_tasks_client ON public.crm_tasks(client_id);

-- Integridade entre salões (cliente, etiqueta e responsável do mesmo salão) e carimbo de conclusão.
CREATE OR REPLACE FUNCTION public.crm_same_tenant()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF TG_TABLE_NAME = 'crm_client_tags' THEN
    IF NOT EXISTS (SELECT 1 FROM clients WHERE id = NEW.client_id AND salon_id = NEW.salon_id)
       OR NOT EXISTS (SELECT 1 FROM crm_tags WHERE id = NEW.tag_id AND salon_id = NEW.salon_id) THEN
      RAISE EXCEPTION 'cross_tenant_crm';
    END IF;
    RETURN NEW;
  END IF;
  IF TG_OP = 'UPDATE' AND NEW.salon_id IS DISTINCT FROM OLD.salon_id THEN RAISE EXCEPTION 'cross_tenant_crm'; END IF;
  IF NEW.client_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM clients WHERE id = NEW.client_id AND salon_id = NEW.salon_id) THEN
    RAISE EXCEPTION 'cross_tenant_crm';
  END IF;
  IF NEW.assigned_to IS NOT NULL AND NOT (
       EXISTS (SELECT 1 FROM salons WHERE id = NEW.salon_id AND owner_id = NEW.assigned_to)
       OR EXISTS (SELECT 1 FROM user_roles WHERE salon_id = NEW.salon_id AND user_id = NEW.assigned_to AND role IN ('admin','professional'))) THEN
    RAISE EXCEPTION 'invalid_assignee';
  END IF;
  NEW.updated_at := now();
  NEW.done_at := CASE WHEN NEW.status = 'done' THEN coalesce(NEW.done_at, now()) ELSE NULL END;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS crm_client_tags_tenant ON public.crm_client_tags;
CREATE TRIGGER crm_client_tags_tenant BEFORE INSERT OR UPDATE ON public.crm_client_tags FOR EACH ROW EXECUTE FUNCTION public.crm_same_tenant();
DROP TRIGGER IF EXISTS crm_tasks_tenant ON public.crm_tasks;
CREATE TRIGGER crm_tasks_tenant BEFORE INSERT OR UPDATE ON public.crm_tasks FOR EACH ROW EXECUTE FUNCTION public.crm_same_tenant();

-- Permissões
ALTER TABLE public.crm_tags ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.crm_client_tags ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.crm_tasks ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.crm_tags, public.crm_client_tags, public.crm_tasks FROM anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.crm_tags, public.crm_client_tags, public.crm_tasks TO authenticated;
GRANT ALL ON public.crm_tags, public.crm_client_tags, public.crm_tasks TO service_role;

DROP POLICY IF EXISTS crm_tags_read ON public.crm_tags;
CREATE POLICY crm_tags_read ON public.crm_tags FOR SELECT TO authenticated USING (public.salon_staff_can_read(salon_id));
DROP POLICY IF EXISTS crm_tags_manage ON public.crm_tags;
CREATE POLICY crm_tags_manage ON public.crm_tags FOR ALL TO authenticated
  USING (public.tenant_can_manage(salon_id)) WITH CHECK (public.tenant_can_manage(salon_id) AND public.tenant_has_module(salon_id, 'crm'));

DROP POLICY IF EXISTS crm_client_tags_read ON public.crm_client_tags;
CREATE POLICY crm_client_tags_read ON public.crm_client_tags FOR SELECT TO authenticated USING (public.salon_staff_can_read(salon_id));
DROP POLICY IF EXISTS crm_client_tags_add ON public.crm_client_tags;
CREATE POLICY crm_client_tags_add ON public.crm_client_tags FOR INSERT TO authenticated
  WITH CHECK (public.salon_staff_can_read(salon_id) AND public.tenant_has_module(salon_id, 'crm'));
DROP POLICY IF EXISTS crm_client_tags_remove ON public.crm_client_tags;
CREATE POLICY crm_client_tags_remove ON public.crm_client_tags FOR DELETE TO authenticated
  USING (public.salon_staff_can_read(salon_id) AND public.tenant_has_module(salon_id, 'crm'));

DROP POLICY IF EXISTS crm_tasks_read ON public.crm_tasks;
CREATE POLICY crm_tasks_read ON public.crm_tasks FOR SELECT TO authenticated USING (public.salon_staff_can_read(salon_id));
DROP POLICY IF EXISTS crm_tasks_add ON public.crm_tasks;
CREATE POLICY crm_tasks_add ON public.crm_tasks FOR INSERT TO authenticated
  WITH CHECK (public.salon_staff_can_read(salon_id) AND public.tenant_has_module(salon_id, 'crm'));
DROP POLICY IF EXISTS crm_tasks_edit ON public.crm_tasks;
CREATE POLICY crm_tasks_edit ON public.crm_tasks FOR UPDATE TO authenticated
  USING (public.salon_staff_can_read(salon_id)) WITH CHECK (public.salon_staff_can_read(salon_id) AND public.tenant_has_module(salon_id, 'crm'));
DROP POLICY IF EXISTS crm_tasks_delete ON public.crm_tasks;
CREATE POLICY crm_tasks_delete ON public.crm_tasks FOR DELETE TO authenticated USING (public.tenant_can_manage(salon_id));

REVOKE ALL ON FUNCTION public.crm_same_tenant() FROM PUBLIC, anon, authenticated;

COMMIT;

-- Rollback (manual): DROP TABLE IF EXISTS public.crm_tasks, public.crm_client_tags, public.crm_tags; DROP FUNCTION IF EXISTS public.crm_same_tenant();
