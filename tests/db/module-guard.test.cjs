// Trava de módulo no banco (20261202000600). Rodar: node --test tests/db/module-guard.test.cjs
const test = require('node:test'), assert = require('node:assert/strict');
const { createDb } = require('./harness.cjs');

const OWNER_A = 'aaaaaaaa-0000-0000-0000-000000000001', OWNER_B = 'bbbbbbbb-0000-0000-0000-000000000002';
const SALON_A = 'a0000000-0000-0000-0000-00000000000a', SALON_B = 'b0000000-0000-0000-0000-00000000000b';
// coupons com a política permissiva de dono, como em produção.
const LEGACY = `
CREATE TABLE public.salons(id uuid PRIMARY KEY, owner_id uuid, name text, is_active boolean DEFAULT true);
CREATE TABLE public.user_roles(id uuid DEFAULT gen_random_uuid(), user_id uuid, role text, salon_id uuid);
CREATE TABLE public.services(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), salon_id uuid, name text, description text, price numeric DEFAULT 0, duration_minutes int DEFAULT 30, icon text, is_active boolean DEFAULT true);
CREATE TABLE public.super_admins(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), email text NOT NULL, user_id uuid, created_at timestamptz DEFAULT now());
CREATE TABLE public.coupons(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), salon_id uuid NOT NULL, code text, value numeric, is_active boolean DEFAULT true);
ALTER TABLE public.coupons ENABLE ROW LEVEL SECURITY;
CREATE POLICY owner_all ON public.coupons FOR ALL TO authenticated
  USING (EXISTS (SELECT 1 FROM public.salons s WHERE s.id = salon_id AND s.owner_id = auth.uid()))
  WITH CHECK (EXISTS (SELECT 1 FROM public.salons s WHERE s.id = salon_id AND s.owner_id = auth.uid()));
CREATE POLICY public_read ON public.coupons FOR SELECT TO anon USING (is_active);
GRANT SELECT ON public.coupons TO anon; GRANT ALL ON public.coupons TO authenticated;
GRANT SELECT ON public.salons, public.services TO authenticated;
INSERT INTO public.salons VALUES ('${SALON_A}', '${OWNER_A}', 'Salão legado'), ('${SALON_B}', '${OWNER_B}', 'Clínica odonto');
INSERT INTO public.coupons(salon_id, code, value) VALUES ('${SALON_A}', 'A10', 10), ('${SALON_B}', 'B10', 10);`;

async function setup() {
  const db = await createDb(LEGACY);
  await db.addUser(OWNER_A, 'a@a.com'); await db.addUser(OWNER_B, 'b@b.com');
  for (const f of ['20261202000100_super_admin_by_table.sql', '20261202000200_multisegment_core.sql', '20261202000300_multisegment_seed.sql', '20261202000600_module_write_guard.sql']) await db.migrate(f);
  // Clínica escolhe odontologia com promoções desligadas (padrão de segmento regulado).
  await db.as(OWNER_B, 'SELECT public.provision_tenant($1,$2,$3,$4,$5,$6,$7)', [SALON_B, 'odontologia', [], {}, '[{"key":"cupons","enabled":false}]', false, 'req-odonto-0001']);
  return db;
}

test('salão legado: dono continua criando, editando e apagando cupons', async () => {
  const db = await setup();
  await db.as(OWNER_A, `INSERT INTO public.coupons(salon_id, code, value) VALUES ($1, 'NOVO', 5)`, [SALON_A]);
  const up = await db.as(OWNER_A, `UPDATE public.coupons SET value = 15 WHERE code = 'A10'`);
  assert.equal(up.affectedRows, 1);
  const del = await db.as(OWNER_A, `DELETE FROM public.coupons WHERE code = 'NOVO'`);
  assert.equal(del.affectedRows, 1);
});

test('módulo desligado: dono não cria nem altera pela API; leitura e link público seguem iguais', async () => {
  const db = await setup();
  assert.match(await db.rejects(OWNER_B, `INSERT INTO public.coupons(salon_id, code, value) VALUES ($1, 'X', 5)`, [SALON_B]), /row-level security/);
  assert.equal((await db.as(OWNER_B, `UPDATE public.coupons SET value = 99 WHERE code = 'B10'`)).affectedRows, 0);
  assert.equal((await db.as(OWNER_B, `DELETE FROM public.coupons WHERE code = 'B10'`)).affectedRows, 0);
  assert.equal((await db.as(OWNER_B, `SELECT count(*)::int n FROM public.coupons`)).rows[0].n, 1, 'dono ainda lê');
  assert.equal((await db.as(null, `SELECT count(*)::int n FROM public.coupons`)).rows[0].n, 2, 'anônimo inalterado');
});

test('regulado: religar promoção é recusado com motivo (não finge sucesso)', async () => {
  const db = await setup();
  assert.match(await db.rejects(OWNER_B, `SELECT public.set_tenant_module($1, 'cupons', true)`, [SALON_B]), /module_blocked_by_segment/);
});

test('não regulado: desligar e religar devolve a escrita; trava nunca amplia acesso a outro salão', async () => {
  const db = await setup();
  await db.as(OWNER_A, 'SELECT public.provision_tenant($1,$2,$3,$4,$5,$6,$7)', [SALON_A, 'barbearia', [], {}, '[]', false, 'req-barbearia-01']);
  await db.as(OWNER_A, `SELECT public.set_tenant_module($1, 'cupons', false)`, [SALON_A]);
  assert.match(await db.rejects(OWNER_A, `INSERT INTO public.coupons(salon_id, code, value) VALUES ($1, 'OFF', 5)`, [SALON_A]), /row-level security/);
  await db.as(OWNER_A, `SELECT public.set_tenant_module($1, 'cupons', true)`, [SALON_A]);
  await db.as(OWNER_A, `INSERT INTO public.coupons(salon_id, code, value) VALUES ($1, 'VOLTOU', 5)`, [SALON_A]);
  assert.match(await db.rejects(OWNER_A, `INSERT INTO public.coupons(salon_id, code, value) VALUES ($1, 'INTRUSO', 5)`, [SALON_B]), /row-level security/);
});

test('idempotente: reaplicar não duplica políticas', async () => {
  const db = await setup();
  await db.migrate('20261202000600_module_write_guard.sql');
  const n = (await db.query(`SELECT count(*)::int n FROM pg_policies WHERE tablename = 'coupons' AND policyname LIKE 'module_guard_%'`)).rows[0].n;
  assert.equal(n, 3);
});
