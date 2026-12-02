// Super admin pela tabela (migration 20261202000100). Rodar: node --test tests/db/super-admin.test.cjs
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path');
const { createDb, root } = require('./harness.cjs');

const OWNER = '11111111-1111-1111-1111-111111111111';
const LEGACY = '22222222-2222-2222-2222-222222222222';
const OTHER = '33333333-3333-3333-3333-333333333333';
// Estado de produção antes da migration: tabela com e-mail e user_id nulo, função por e-mail fixo.
const PROD_BEFORE = `
CREATE TABLE public.super_admins(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), email text NOT NULL, user_id uuid, created_at timestamptz DEFAULT now());
INSERT INTO public.super_admins(email) VALUES ('jefferson22gs@gmail.com');
CREATE FUNCTION public.is_super_admin() RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER AS $$
BEGIN RETURN (SELECT email FROM auth.users WHERE id = auth.uid()) IN ('jefferson22gs@gmail.com','admin@syshair.com'); END $$;
GRANT EXECUTE ON FUNCTION public.is_super_admin() TO anon, authenticated;`;

async function setup() {
  const db = await createDb(PROD_BEFORE);
  await db.addUser(OWNER, 'Jefferson22GS@gmail.com');
  await db.addUser(LEGACY, 'admin@syshair.com'); // e-mail legado: qualquer um poderia criar esta conta
  await db.addUser(OTHER, 'dono@salao.com');
  return db;
}
const isSuper = async (db, uid) => (await db.as(uid, 'SELECT public.is_super_admin() ok')).rows[0].ok;

test('antes: e-mail legado tinha acesso total (o risco que a migration fecha)', async () => {
  const db = await setup();
  assert.equal(await isSuper(db, LEGACY), true);
});

test('depois: só a conta vinculada na tabela; e-mail legado, outros e anônimo não', async () => {
  const db = await setup();
  await db.migrate('20261202000100_super_admin_by_table.sql');
  assert.equal(await isSuper(db, OWNER), true, 'vincula por e-mail confirmado, sem diferenciar maiúsculas');
  assert.equal(await isSuper(db, LEGACY), false);
  assert.equal(await isSuper(db, OTHER), false);
  assert.match(await db.rejects(null, 'SELECT public.is_super_admin()'), /permission denied/);
});

test('e-mail não confirmado não é vinculado; revogação corta o acesso', async () => {
  const db = await createDb(PROD_BEFORE);
  await db.addUser(OWNER, 'jefferson22gs@gmail.com', false);
  await db.migrate('20261202000100_super_admin_by_table.sql');
  assert.equal(await isSuper(db, OWNER), false);
  await db.query('UPDATE auth.users SET email_confirmed_at = now()');
  await db.query('UPDATE public.super_admins SET user_id = $1', [OWNER]);
  assert.equal(await isSuper(db, OWNER), true);
  await db.query('UPDATE public.super_admins SET revoked_at = now()');
  assert.equal(await isSuper(db, OWNER), false);
});

test('tabela: navegador não escreve; cada um só lê a própria linha', async () => {
  const db = await setup();
  await db.migrate('20261202000100_super_admin_by_table.sql');
  assert.match(await db.rejects(OTHER, `INSERT INTO public.super_admins(email,user_id) VALUES('x@x.com','${OTHER}')`), /permission denied/);
  assert.equal((await db.as(OTHER, 'SELECT * FROM public.super_admins')).rows.length, 0);
  assert.equal((await db.as(OWNER, 'SELECT * FROM public.super_admins')).rows.length, 1);
});

test('idempotente: aplicar duas vezes não falha nem duplica', async () => {
  const db = await setup();
  await db.migrate('20261202000100_super_admin_by_table.sql');
  await db.migrate('20261202000100_super_admin_by_table.sql');
  assert.equal((await db.query('SELECT count(*)::int n FROM public.super_admins')).rows[0].n, 1);
});

test('código: nenhuma lista de e-mails de super admin no front nem na Edge Function', () => {
  for (const f of ['src/pages/SuperAdmin.tsx', 'supabase/functions/super-admin-actions/index.ts']) {
    const src = fs.readFileSync(path.join(root, f), 'utf8');
    assert.doesNotMatch(src, /SUPER_ADMIN_EMAILS|admin@syshair\.com/, f);
  }
});
