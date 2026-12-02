// Banco Postgres real em memória (PGlite) com o mínimo do Supabase: papéis anon/authenticated/service_role,
// auth.users, auth.uid() pela claim da sessão e storage. Base para testar migrations com RLS de verdade, offline.
// Uso: const db = await createDb(); await db.migrate('20261202000100_super_admin_by_table.sql'); await db.as(userId, sql)
const fs = require('node:fs'), path = require('node:path');
const { PGlite } = require('@electric-sql/pglite');

const root = path.resolve(__dirname, '../..');
const BOOT = `
CREATE ROLE anon NOLOGIN; CREATE ROLE authenticated NOLOGIN; CREATE ROLE service_role NOLOGIN BYPASSRLS;
CREATE SCHEMA auth; CREATE SCHEMA storage; CREATE SCHEMA extensions;
CREATE TABLE auth.users(id uuid PRIMARY KEY, email text, email_confirmed_at timestamptz, raw_user_meta_data jsonb DEFAULT '{}');
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
CREATE FUNCTION auth.role() RETURNS text LANGUAGE sql STABLE AS $$ SELECT current_setting('request.jwt.claim.role', true) $$;
GRANT USAGE ON SCHEMA auth, public, storage, extensions TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION auth.uid(), auth.role() TO anon, authenticated, service_role;
CREATE TABLE storage.buckets(id text PRIMARY KEY, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]);
CREATE TABLE storage.objects(id uuid DEFAULT gen_random_uuid(), bucket_id text, name text, owner uuid);
ALTER TABLE storage.objects ENABLE ROW LEVEL SECURITY;
`;

async function createDb(extraSql = '') {
  const pg = new PGlite();
  await pg.exec(BOOT);
  if (extraSql) await pg.exec(extraSql);
  const db = {
    pg,
    exec: (sql) => pg.exec(sql),
    query: (sql, params) => pg.query(sql, params),
    /** Aplica um arquivo de supabase/migrations (BEGIN/COMMIT do próprio arquivo são respeitados). */
    migrate: (file) => pg.exec(fs.readFileSync(path.join(root, 'supabase/migrations', file), 'utf8')),
    /** Executa como usuário (role authenticated + claim sub) ou anon (userId null) e volta ao superusuário. */
    async as(userId, sql, params = []) {
      const role = userId === 'service' ? 'service_role' : userId ? 'authenticated' : 'anon';
      await pg.exec(`SELECT set_config('request.jwt.claim.sub', '${userId && userId !== 'service' ? userId : ''}', false), set_config('request.jwt.claim.role', '${role}', false); SET ROLE ${role};`);
      try { return await pg.query(sql, params); }
      finally { await pg.exec(`RESET ROLE; SELECT set_config('request.jwt.claim.sub', '', false), set_config('request.jwt.claim.role', '', false);`); }
    },
    /** Espera erro (RLS, permissão, exceção) e devolve a mensagem. */
    async rejects(userId, sql, params = []) {
      try { await db.as(userId, sql, params); } catch (e) { return e.message; }
      throw new Error(`esperava erro, mas passou: ${sql}`);
    },
    addUser: (id, email, confirmed = true) =>
      pg.query('INSERT INTO auth.users(id,email,email_confirmed_at) VALUES($1,$2,$3)', [id, email, confirmed ? new Date() : null]),
  };
  return db;
}

module.exports = { createDb, root };
