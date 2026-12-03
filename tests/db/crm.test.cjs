// CRM 2.0 — etiquetas e tarefas (20261202001400). Rodar: node --test tests/db/crm.test.cjs
const test = require('node:test'), assert = require('node:assert/strict');
const { createDb } = require('./harness.cjs');

const OWNER = 'aaaaaaaa-0000-0000-0000-000000000001', OTHER = 'bbbbbbbb-0000-0000-0000-000000000002', PRO_USER = 'cccccccc-0000-0000-0000-000000000003';
const CLIENT_USER = 'dddddddd-0000-0000-0000-000000000004';
const SALON = 'a0000000-0000-0000-0000-00000000000a', SALON_B = 'b0000000-0000-0000-0000-00000000000b';
const MARIA = 'e0000000-0000-0000-0000-000000000001', JOAO_B = 'e0000000-0000-0000-0000-00000000000b';

const LEGACY = `
CREATE TABLE public.salons(id uuid PRIMARY KEY, owner_id uuid, name text);
CREATE TABLE public.user_roles(id uuid DEFAULT gen_random_uuid(), user_id uuid, role text, salon_id uuid);
CREATE TABLE public.clients(id uuid PRIMARY KEY, salon_id uuid, name text);
CREATE TABLE public.super_admins(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), email text NOT NULL, user_id uuid, created_at timestamptz DEFAULT now());
CREATE TABLE public.services(id uuid PRIMARY KEY, salon_id uuid, name text, price numeric, duration_minutes int, is_active boolean DEFAULT true);
CREATE TABLE public.appointments(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), salon_id uuid, service_id uuid, professional_id uuid, date date, start_time time, end_time time, status text);
INSERT INTO public.salons VALUES ('${SALON}', '${OWNER}', 'A'), ('${SALON_B}', '${OTHER}', 'B');
INSERT INTO public.user_roles(user_id, role, salon_id) VALUES ('${PRO_USER}', 'professional', '${SALON}'), ('${CLIENT_USER}', 'client', '${SALON}');
INSERT INTO public.clients VALUES ('${MARIA}', '${SALON}', 'Maria'), ('${JOAO_B}', '${SALON_B}', 'João');`;

async function setup() {
  const db = await createDb(LEGACY);
  for (const [id, e] of [[OWNER, 'a@a.com'], [OTHER, 'b@b.com'], [PRO_USER, 'p@a.com'], [CLIENT_USER, 'c@a.com']]) await db.addUser(id, e);
  for (const f of ['20261202000100_super_admin_by_table.sql', '20261202000200_multisegment_core.sql', '20261202000300_multisegment_seed.sql',
    '20261202000400_appointment_items.sql', '20261202000600_module_write_guard.sql', '20261202001400_crm_tags_tasks.sql']) await db.migrate(f);
  return db;
}
const tag = (db, uid, name, salon = SALON) => db.as(uid, 'INSERT INTO public.crm_tags(salon_id, name) VALUES ($1,$2) RETURNING id', [salon, name]).then((r) => r.rows[0].id);
const task = (db, uid, extra = {}) => db.as(uid, `INSERT INTO public.crm_tasks(salon_id, client_id, title, assigned_to, due_at)
  VALUES ($1,$2,$3,$4,$5) RETURNING id`, [extra.salon ?? SALON, extra.client ?? MARIA, extra.title ?? 'Ligar para confirmar orçamento', extra.assigned ?? null, extra.due ?? null]).then((r) => r.rows[0].id);

test('etiquetas: dono cria (nome único sem diferenciar maiúsculas), equipe aplica e remove; profissional não cria', async () => {
  const db = await setup();
  const vip = await tag(db, OWNER, 'VIP');
  assert.match(await db.rejects(OWNER, 'INSERT INTO public.crm_tags(salon_id, name) VALUES ($1,$2)', [SALON, ' vip ']), /duplicate key/);
  assert.match(await db.rejects(PRO_USER, 'INSERT INTO public.crm_tags(salon_id, name) VALUES ($1,$2)', [SALON, 'Novo']), /row-level security/);
  await db.as(PRO_USER, 'INSERT INTO public.crm_client_tags(salon_id, client_id, tag_id) VALUES ($1,$2,$3)', [SALON, MARIA, vip]);
  assert.equal((await db.as(PRO_USER, 'SELECT count(*)::int n FROM public.crm_client_tags')).rows[0].n, 1);
  await db.as(PRO_USER, 'DELETE FROM public.crm_client_tags WHERE client_id=$1', [MARIA]);
  assert.equal((await db.query('SELECT count(*)::int n FROM public.crm_client_tags')).rows[0].n, 0);
});

test('etiquetas: cliente ou etiqueta de outro salão é recusado; outro dono, cliente e anônimo não veem', async () => {
  const db = await setup();
  const vip = await tag(db, OWNER, 'VIP');
  const tagB = await tag(db, OTHER, 'Outra', SALON_B);
  assert.match(await db.rejects(OWNER, 'INSERT INTO public.crm_client_tags(salon_id, client_id, tag_id) VALUES ($1,$2,$3)', [SALON, JOAO_B, vip]), /cross_tenant_crm/);
  assert.match(await db.rejects(OWNER, 'INSERT INTO public.crm_client_tags(salon_id, client_id, tag_id) VALUES ($1,$2,$3)', [SALON, MARIA, tagB]), /cross_tenant_crm/);
  assert.match(await db.rejects(OTHER, 'INSERT INTO public.crm_client_tags(salon_id, client_id, tag_id) VALUES ($1,$2,$3)', [SALON, MARIA, vip]), /row-level security/);
  for (const uid of [OTHER, CLIENT_USER]) assert.deepEqual((await db.as(uid, 'SELECT name FROM public.crm_tags WHERE salon_id=$1', [SALON])).rows, []);
  assert.match(await db.rejects(null, 'SELECT * FROM public.crm_tags'), /permission denied/);
});

test('tarefas: equipe cria e conclui (carimbo de conclusão); responsável precisa ser da equipe; só o dono apaga', async () => {
  const db = await setup();
  const id = await task(db, PRO_USER, { assigned: OWNER, due: '2026-12-10T12:00:00Z' });
  assert.match(await db.rejects(PRO_USER, 'INSERT INTO public.crm_tasks(salon_id, title, assigned_to) VALUES ($1,$2,$3)', [SALON, 'x', CLIENT_USER]), /invalid_assignee/);
  assert.match(await db.rejects(PRO_USER, 'INSERT INTO public.crm_tasks(salon_id, title, assigned_to) VALUES ($1,$2,$3)', [SALON, 'x', OTHER]), /invalid_assignee/);
  await db.as(PRO_USER, `UPDATE public.crm_tasks SET status='done' WHERE id=$1`, [id]);
  const t = (await db.query('SELECT status, done_at IS NOT NULL d FROM public.crm_tasks WHERE id=$1', [id])).rows[0];
  assert.deepEqual(t, { status: 'done', d: true });
  await db.as(PRO_USER, `UPDATE public.crm_tasks SET status='open' WHERE id=$1`, [id]);
  assert.equal((await db.query('SELECT done_at FROM public.crm_tasks WHERE id=$1', [id])).rows[0].done_at, null);
  await db.as(PRO_USER, 'DELETE FROM public.crm_tasks WHERE id=$1', [id]); // RLS: sem efeito para profissional
  assert.equal((await db.query('SELECT count(*)::int n FROM public.crm_tasks')).rows[0].n, 1);
  await db.as(OWNER, 'DELETE FROM public.crm_tasks WHERE id=$1', [id]);
  assert.equal((await db.query('SELECT count(*)::int n FROM public.crm_tasks')).rows[0].n, 0);
});

test('tarefas: isolamento entre salões e troca de salão bloqueada', async () => {
  const db = await setup();
  const id = await task(db, OWNER);
  assert.match(await db.rejects(OWNER, `INSERT INTO public.crm_tasks(salon_id, client_id, title) VALUES ($1,$2,'x')`, [SALON, JOAO_B]), /cross_tenant_crm/);
  assert.match(await db.rejects(OTHER, `INSERT INTO public.crm_tasks(salon_id, title) VALUES ($1,'x')`, [SALON]), /row-level security/);
  assert.equal((await db.as(OTHER, 'SELECT count(*)::int n FROM public.crm_tasks')).rows[0].n, 0);
  assert.match(await db.rejects(OWNER, 'UPDATE public.crm_tasks SET salon_id=$1 WHERE id=$2', [SALON_B, id]), /cross_tenant_crm|row-level security/);
});

test('módulo crm desligado bloqueia escrita (leitura continua para a equipe)', async () => {
  const db = await setup();
  const id = await task(db, OWNER);
  await db.query(`INSERT INTO public.tenant_modules(salon_id, module_key, enabled) VALUES ($1,'crm',false)`, [SALON]);
  assert.match(await db.rejects(OWNER, `INSERT INTO public.crm_tasks(salon_id, title) VALUES ($1,'x')`, [SALON]), /row-level security/);
  assert.match(await db.rejects(OWNER, 'INSERT INTO public.crm_tags(salon_id, name) VALUES ($1,$2)', [SALON, 'VIP']), /row-level security/);
  assert.equal((await db.as(PRO_USER, 'SELECT count(*)::int n FROM public.crm_tasks WHERE id=$1', [id])).rows[0].n, 1);
});
