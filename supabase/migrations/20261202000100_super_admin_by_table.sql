-- Super admin pela tabela public.super_admins (fim da lista de e-mails fixa no código e no banco).
-- Antes: is_super_admin() comparava o e-mail com ('jefferson22gs@gmail.com','admin@syshair.com'); quem criasse uma conta
-- com o e-mail legado teria acesso total. Agora vale só quem está na tabela, vinculado por user_id (e-mail confirmado).
-- Mesma assinatura (is_super_admin() → boolean): as políticas e RPCs que já a chamam continuam iguais.
-- Aditiva e idempotente. Rollback comentado no fim.
BEGIN;

ALTER TABLE public.super_admins ADD COLUMN IF NOT EXISTS revoked_at timestamptz;
ALTER TABLE public.super_admins ADD COLUMN IF NOT EXISTS note text;
CREATE UNIQUE INDEX IF NOT EXISTS super_admins_user_id_key ON public.super_admins(user_id) WHERE user_id IS NOT NULL;

-- Vincula linhas antigas (só e-mail) à conta com e-mail confirmado. Linha sem conta continua sem acesso.
UPDATE public.super_admins sa
   SET user_id = u.id
  FROM auth.users u
 WHERE sa.user_id IS NULL
   AND lower(u.email) = lower(sa.email)
   AND u.email_confirmed_at IS NOT NULL;

CREATE OR REPLACE FUNCTION public.is_super_admin()
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
AS $$
  SELECT auth.uid() IS NOT NULL AND EXISTS (
    SELECT 1 FROM public.super_admins sa
     WHERE sa.user_id = auth.uid() AND sa.revoked_at IS NULL
  );
$$;
REVOKE ALL ON FUNCTION public.is_super_admin() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_super_admin() TO authenticated, service_role;

-- Tabela: ninguém do navegador escreve; o próprio super admin lê.
ALTER TABLE public.super_admins ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.super_admins FROM anon, authenticated;
GRANT SELECT ON public.super_admins TO authenticated;
GRANT ALL ON public.super_admins TO service_role;
DROP POLICY IF EXISTS super_admins_self_read ON public.super_admins;
CREATE POLICY super_admins_self_read ON public.super_admins FOR SELECT TO authenticated USING (user_id = auth.uid());

COMMIT;

-- Rollback (manual):
-- BEGIN;
-- CREATE OR REPLACE FUNCTION public.is_super_admin() RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER AS $$
-- BEGIN RETURN (SELECT email FROM auth.users WHERE id = auth.uid()) IN ('jefferson22gs@gmail.com','admin@syshair.com'); END $$;
-- DROP POLICY IF EXISTS super_admins_self_read ON public.super_admins;
-- COMMIT;
