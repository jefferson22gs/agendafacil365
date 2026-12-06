// Governança de segmentos e módulos pelo Super Admin (20261202002500). Rodar: node --test tests/db/segment-governance.test.cjs
// Cenários da missão: salão só beleza; odontologia sem barbearia; Super Admin liga Pet Shop sem perder Beauty; desliga
// Pet Shop e o histórico fica; rota/escrita de módulo não liberado recusada no servidor; três segmentos; onboarding;
// atualização de template não sobrescreve empresa; legado idêntico; plano; histórico imutável; não-super-admin recusado.
const test = require('node:test'), assert = require('node:assert/strict');
const { createDb } = require('./harness.cjs');

const OWNER_A = 'aaaaaaaa-0000-0000-0000-000000000001', OWNER_B = 'bbbbbbbb-0000-0000-0000-000000000002', SUPER = 'cccccccc-0000-0000-0000-000000000004';
const SALON_A = 'a0000000-0000-0000-0000-00000000000a', SALON_B = 'b0000000-0000-0000-0000-00000000000b', SALON_L = 'c0000000-0000-0000-0000-00000000000c';

const LEGACY = `
CREATE TABLE public.salons(id uuid PRIMARY KEY, owner_id uuid, name text, is_active boolean DEFAULT true);
CREATE TABLE public.user_roles(id uuid DEFAULT gen_random_uuid(), user_id uuid, role text, salon_id uuid);
CREATE TABLE public.services(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), salon_id uuid NOT NULL REFERENCES public.salons(id), name text NOT NULL,
  description text, price numeric NOT NULL DEFAULT 0, duration_minutes int NOT NULL DEFAULT 30, icon text, is_active boolean DEFAULT true);
CREATE TABLE public.super_admins(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), email text NOT NULL, user_id uuid, created_at timestamptz DEFAULT now());
CREATE TABLE public.subscriptions(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), salon_id uuid, plan_id text, status text, created_at timestamptz DEFAULT now());
CREATE TABLE public.coupons(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), salon_id uuid, code text);
CREATE TABLE public.products(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), salon_id uuid, name text);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.coupons, public.products TO authenticated;
GRANT SELECT ON public.salons TO authenticated;
ALTER TABLE public.coupons ENABLE ROW LEVEL SECURITY; ALTER TABLE public.products ENABLE ROW LEVEL SECURITY;
CREATE POLICY own ON public.coupons FOR ALL TO authenticated USING (salon_id IN (SELECT id FROM public.salons WHERE owner_id = auth.uid()))
  WITH CHECK (salon_id IN (SELECT id FROM public.salons WHERE owner_id = auth.uid()));
CREATE POLICY own ON public.products FOR ALL TO authenticated USING (salon_id IN (SELECT id FROM public.salons WHERE owner_id = auth.uid()))
  WITH CHECK (salon_id IN (SELECT id FROM public.salons WHERE owner_id = auth.uid()));
INSERT INTO public.salons VALUES ('${SALON_A}', '${OWNER_A}', 'Salão A'), ('${SALON_B}', '${OWNER_B}', 'Clínica B'), ('${SALON_L}', '${OWNER_B}', 'Legado');
INSERT INTO public.subscriptions(salon_id, plan_id, status) VALUES ('${SALON_A}', 'syshair-premium', 'trial'), ('${SALON_L}', 'syshair-premium', 'trial');`;

async function setup() {
  const db = await createDb(LEGACY);
  for (const [id, email] of [[OWNER_A, 'a@a.com'], [OWNER_B, 'b@b.com'], [SUPER, 'root@af.com']]) await db.addUser(id, email);
  await db.query(`INSERT INTO public.super_admins(email, user_id) VALUES ('root@af.com', $1)`, [SUPER]);
  for (const f of ['20261202000100_super_admin_by_table.sql', '20261202000200_multisegment_core.sql', '20261202000300_multisegment_seed.sql',
    '20261202000600_module_write_guard.sql']) await db.migrate(f);
  const legacyBefore = await mods(db, SALON_L);
  await db.migrate('20261202002500_segment_governance.sql');
  return { db, legacyBefore };
}
const one = async (db, uid, sql, args = []) => (await db.as(uid, sql, args)).rows[0].r;
const mods = async (db, salon) => (await db.query('SELECT public.tenant_active_modules($1) m', [salon])).rows[0].m;
const provision = (db, uid, salon, primary, secondary = []) =>
  one(db, uid, `SELECT public.provision_tenant($1,$2,$3,'{}','[]',false,$4) r`, [salon, primary, secondary, `req-${primary}-0001`]);
const setSegments = (db, salon, primary, secondary, reason = 'pedido do cliente por e-mail') =>
  one(db, SUPER, 'SELECT public.sa_set_tenant_segments($1,$2,$3,$4) r', [salon, primary, secondary, reason]);

test('legado: mesmo conjunto de módulos antes e depois da migration; planos nulos não mudam nada', async () => {
  const { db, legacyBefore } = await setup();
  assert.deepEqual(await mods(db, SALON_L), legacyBefore);
  assert.equal((await db.query('SELECT count(*)::int n FROM public.business_modules WHERE plans IS NOT NULL')).rows[0].n, 0);
});

test('cenários 1 e 2: salão só beleza; odontologia sem ferramentas de beleza', async () => {
  const { db } = await setup();
  await provision(db, OWNER_A, SALON_A, 'salao_beleza');
  const beauty = await mods(db, SALON_A);
  for (const k of ['cupons', 'produtos', 'fidelidade', 'galeria']) assert.ok(beauty.includes(k), k);
  assert.ok(!beauty.includes('pets') && !beauty.includes('prontuario') && !beauty.includes('turmas'));
  await provision(db, OWNER_B, SALON_B, 'odontologia');
  const dental = await mods(db, SALON_B);
  for (const k of ['cupons', 'galeria', 'marketing', 'fidelidade']) assert.ok(!dental.includes(k), `odonto sem ${k}`);
  assert.ok(dental.includes('recursos') && dental.includes('agenda'));
});

test('cenários 3 e 4: Super Admin liga Pet Shop sem perder Beauty; desliga e o histórico fica', async () => {
  const { db } = await setup();
  await provision(db, OWNER_A, SALON_A, 'salao_beleza');
  const before = await mods(db, SALON_A);
  await db.as(OWNER_A, `INSERT INTO public.products(salon_id, name) VALUES ($1, 'Shampoo')`, [SALON_A]);
  const after = await setSegments(db, SALON_A, 'salao_beleza', ['pet_shop']);
  for (const k of before) assert.ok(after.active_modules.includes(k), `mantém ${k}`);
  assert.equal(after.secondary_segments[0], 'pet_shop');
  // Desliga Pet Shop: produtos (módulo também de beleza) continuam; dados não somem.
  await setSegments(db, SALON_A, 'salao_beleza', [], 'cliente cancelou o pet shop');
  assert.deepEqual(await mods(db, SALON_A), before);
  assert.equal((await db.query('SELECT count(*)::int n FROM public.products WHERE salon_id=$1', [SALON_A])).rows[0].n, 1);
  const hist = (await one(db, SUPER, 'SELECT public.sa_tenant_config($1) r', [SALON_A])).history;
  assert.equal(hist.length, 2);
  assert.equal(hist[0].reason, 'cliente cancelou o pet shop');
});

test('cenário 5: módulo suspenso pelo Super Admin bloqueia escrita no banco; leitura do histórico continua', async () => {
  const { db } = await setup();
  await provision(db, OWNER_A, SALON_A, 'salao_beleza');
  await db.as(OWNER_A, `INSERT INTO public.coupons(salon_id, code) VALUES ($1, 'ANTIGO')`, [SALON_A]);
  await one(db, SUPER, 'SELECT public.sa_set_tenant_module($1,$2,$3,$4) r', [SALON_A, 'cupons', false, 'inadimplência do módulo extra']);
  assert.match(await db.rejects(OWNER_A, `INSERT INTO public.coupons(salon_id, code) VALUES ($1, 'NOVO')`, [SALON_A]), /row-level security/);
  assert.equal((await db.as(OWNER_A, 'SELECT count(*)::int n FROM public.coupons WHERE salon_id=$1', [SALON_A])).rows[0].n, 1);
  // Devolver ao padrão do segmento.
  await one(db, SUPER, 'SELECT public.sa_set_tenant_module($1,$2,$3,$4) r', [SALON_A, 'cupons', null, 'regularizado pelo financeiro']);
  assert.ok((await mods(db, SALON_A)).includes('cupons'));
});

test('cenário 7: três segmentos somam módulos; regulado como secundário desliga promoções', async () => {
  const { db } = await setup();
  await provision(db, OWNER_A, SALON_A, 'salao_beleza');
  const r = await setSegments(db, SALON_A, 'salao_beleza', ['barbearia', 'pet_shop']);
  assert.deepEqual(r.secondary_segments, ['barbearia', 'pet_shop']);
  await setSegments(db, SALON_A, 'salao_beleza', ['veterinaria'], 'abriu consultório veterinário');
  assert.ok(!(await mods(db, SALON_A)).includes('cupons'), 'segmento regulado remove promoções');
});

test('Super Admin: só ele altera; motivo obrigatório; dono não altera outra empresa; histórico imutável', async () => {
  const { db } = await setup();
  await provision(db, OWNER_A, SALON_A, 'salao_beleza');
  assert.match(await db.rejects(OWNER_A, 'SELECT public.sa_set_tenant_segments($1,$2,$3,$4)', [SALON_A, 'barbearia', [], 'tentativa do dono']), /forbidden/);
  assert.match(await db.rejects(OWNER_B, 'SELECT public.sa_tenant_config($1)', [SALON_A]), /forbidden/);
  assert.match(await db.rejects(SUPER, 'SELECT public.sa_set_tenant_segments($1,$2,$3,$4)', [SALON_A, 'barbearia', [], 'x']), /reason_required/);
  assert.match(await db.rejects(SUPER, 'SELECT public.sa_set_tenant_module($1,$2,$3,$4)', [SALON_A, 'prontuario', true, 'liberar clínico']), /module_unavailable/);
  await setSegments(db, SALON_A, 'barbearia', []);
  await assert.rejects(db.query('UPDATE public.tenant_config_audit SET reason = $1', ['apagar rastro']), /history_immutable/);
  await assert.rejects(db.query('DELETE FROM public.tenant_config_audit'), /history_immutable/);
  // Dono lê o próprio histórico; outro dono não.
  assert.equal((await db.as(OWNER_A, 'SELECT count(*)::int n FROM public.tenant_config_audit')).rows[0].n, 1);
  assert.equal((await db.as(OWNER_B, 'SELECT count(*)::int n FROM public.tenant_config_audit')).rows[0].n, 0);
});

test('prévia não grava; dono alterando módulo também fica no histórico', async () => {
  const { db } = await setup();
  await provision(db, OWNER_A, SALON_A, 'salao_beleza');
  const p = await one(db, SUPER, 'SELECT public.sa_preview_tenant_segments($1,$2,$3) r', [SALON_A, 'salao_beleza', ['pet_shop']]);
  assert.ok(Array.isArray(p.turn_on) && Array.isArray(p.turn_off));
  assert.equal((await db.query('SELECT count(*)::int n FROM public.tenant_segments WHERE salon_id=$1', [SALON_A])).rows[0].n, 1);
  await db.as(OWNER_A, `SELECT public.set_tenant_module($1,'galeria',false)`, [SALON_A]);
  const h = await db.query(`SELECT actor_role, module_key FROM public.tenant_config_audit WHERE salon_id=$1`, [SALON_A]);
  assert.deepEqual(h.rows, [{ actor_role: 'owner', module_key: 'galeria' }]);
});

test('cenário 10: atualizar template do segmento não altera empresa existente; versão recebida fica registrada', async () => {
  const { db } = await setup();
  await provision(db, OWNER_A, SALON_A, 'salao_beleza');
  const v0 = (await db.query('SELECT template_versions t FROM public.tenant_settings WHERE salon_id=$1', [SALON_A])).rows[0].t;
  await db.as(OWNER_A, `SELECT public.set_tenant_module($1,'galeria',false)`, [SALON_A]);
  const before = await mods(db, SALON_A);
  const seg = (await db.query(`SELECT label, description, icon, family, sort_order, config FROM public.business_segments WHERE key='salao_beleza'`)).rows[0];
  const r = await one(db, SUPER, 'SELECT public.sa_upsert_segment($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) r',
    ['salao_beleza', seg.label, seg.description + ' Novo texto.', seg.icon, seg.family, true, seg.sort_order, null, seg.config, 'revisão do texto comercial']);
  assert.equal(r.version, Number(v0.salao_beleza) + 1);
  assert.deepEqual(await mods(db, SALON_A), before, 'personalização do dono preservada');
  assert.deepEqual((await db.query('SELECT template_versions t FROM public.tenant_settings WHERE salon_id=$1', [SALON_A])).rows[0].t, v0);
});

test('catálogo: segmento novo sem código; módulo clínico não muda de estado; módulo sem tela não fica disponível; ciclo recusado', async () => {
  const { db } = await setup();
  const s = await one(db, SUPER, 'SELECT public.sa_upsert_segment($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) r',
    ['coworking', 'Coworking', 'Salas e estações por hora.', 'Building2', 'business', true, 50, ['recursos', 'financeiro'], null, 'novo nicho comercial']);
  assert.equal(s.key, 'coworking');
  await provision(db, OWNER_B, SALON_B, 'coworking');
  assert.ok((await mods(db, SALON_B)).includes('recursos'));
  assert.match(await db.rejects(SUPER, 'SELECT public.sa_upsert_segment($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)',
    ['coworking', 'Coworking', '', 'Building2', 'business', false, 50, null, null, 'desativar em uso']), /segment_in_use/);
  assert.match(await db.rejects(SUPER, 'SELECT public.sa_upsert_module($1,$2,$3,$4,$5,$6,$7)',
    ['prontuario', 'Prontuário', 'x', 'available', null, null, 'liberar prontuário']), /regulatory_review_required/);
  assert.match(await db.rejects(SUPER, 'SELECT public.sa_upsert_module($1,$2,$3,$4,$5,$6,$7)',
    ['orcamentos', 'Orçamentos', 'x', 'available', null, null, 'liberar orçamentos']), /module_not_implemented/);
  assert.match(await db.rejects(SUPER, 'SELECT public.sa_upsert_module($1,$2,$3,$4,$5,$6,$7)',
    ['agenda_x', 'Agenda X', 'x', 'available', null, null, 'módulo novo']), /module_not_implemented/);
  // whatsapp → clientes já existe; clientes → whatsapp fecha o ciclo.
  assert.match(await db.rejects(SUPER, 'SELECT public.sa_upsert_module($1,$2,$3,$4,$5,$6,$7)',
    ['clientes', 'Clientes', 'x', 'available', ['whatsapp'], null, 'ciclo proposital']), /dependency_cycle/);
  assert.deepEqual((await db.query(`SELECT requires_key FROM public.module_dependencies WHERE module_key='clientes'`)).rows, [], 'ciclo desfeito');
  assert.match(await db.rejects(OWNER_A, 'SELECT public.sa_upsert_module($1,$2,$3,$4,$5,$6,$7)',
    ['x_mod', 'X', 'x', 'planned', null, null, 'sem permissão']), /forbidden/);
  assert.ok((await one(db, SUPER, 'SELECT public.sa_catalog_history($1,$2) r', ['segment', 'coworking'])).length >= 1);
});

test('plano: módulo restrito a plano some sem o plano e volta com liberação da plataforma', async () => {
  const { db } = await setup();
  await provision(db, OWNER_A, SALON_A, 'salao_beleza');
  await one(db, SUPER, 'SELECT public.sa_upsert_module($1,$2,$3,$4,$5,$6,$7) r',
    ['galeria', 'Galeria pública', 'Portfólio.', 'available', null, ['plano-pro'], 'galeria passa a ser do plano Pro']);
  assert.ok(!(await mods(db, SALON_A)).includes('galeria'));
  await one(db, SUPER, 'SELECT public.sa_set_tenant_module($1,$2,$3,$4) r', [SALON_A, 'galeria', true, 'cortesia comercial']);
  assert.ok((await mods(db, SALON_A)).includes('galeria'));
  const usage = await one(db, SUPER, 'SELECT public.sa_module_usage($1) r', ['galeria']);
  assert.deepEqual(usage.map((u) => u.name), ['Salão A']);
});
