// CRM — importação de clientes com prévia e confirmação (20261202001900). Rodar: node --test tests/db/crm-import.test.cjs
const test = require('node:test'), assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path');
const { createDb, root } = require('./harness.cjs');

const OWNER = 'aaaaaaaa-0000-0000-0000-000000000001', OTHER = 'bbbbbbbb-0000-0000-0000-000000000002', PRO_USER = 'cccccccc-0000-0000-0000-000000000003';
const ADMIN = 'dddddddd-0000-0000-0000-000000000004';
const SALON = 'a0000000-0000-0000-0000-00000000000a', SALON_B = 'b0000000-0000-0000-0000-00000000000b';
const MARIA = 'e0000000-0000-0000-0000-000000000001', ANA = 'e0000000-0000-0000-0000-000000000002', BIA = 'e0000000-0000-0000-0000-000000000003';
const TWIN1 = 'e0000000-0000-0000-0000-000000000004', TWIN2 = 'e0000000-0000-0000-0000-000000000005', JOAO_B = 'e0000000-0000-0000-0000-00000000000b';

const PHONE_KEY = (() => { const s = fs.readFileSync(path.join(root, 'supabase/migrations/20261112000100_client_portal.sql'), 'utf8');
  const i = s.indexOf('CREATE OR REPLACE FUNCTION public.portal_phone_key'); return s.slice(i, s.indexOf('$$;', i) + 3); })();
// clients como em produção: email, notes, phone_normalized; birth_date vem da migration (ADD COLUMN IF NOT EXISTS).
const LEGACY = `
CREATE TABLE public.salons(id uuid PRIMARY KEY, owner_id uuid, name text);
CREATE TABLE public.user_roles(id uuid DEFAULT gen_random_uuid(), user_id uuid, role text, salon_id uuid);
CREATE TABLE public.services(id uuid PRIMARY KEY, salon_id uuid, name text, price numeric, duration_minutes int, is_active boolean DEFAULT true);
CREATE TABLE public.appointments(id uuid PRIMARY KEY, salon_id uuid, service_id uuid, professional_id uuid, date date, start_time time, end_time time, status text);
CREATE TABLE public.super_admins(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), email text NOT NULL, user_id uuid, created_at timestamptz DEFAULT now());
CREATE TABLE public.clients(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), salon_id uuid NOT NULL REFERENCES public.salons(id), name text NOT NULL,
  email text, phone text, phone_normalized text, notes text, marketing_consent_at timestamptz, created_at timestamptz NOT NULL DEFAULT now());
INSERT INTO public.salons VALUES ('${SALON}','${OWNER}','A'), ('${SALON_B}','${OTHER}','B');
INSERT INTO public.user_roles(user_id, role, salon_id) VALUES ('${PRO_USER}','professional','${SALON}'), ('${ADMIN}','admin','${SALON}');
INSERT INTO public.clients(id, salon_id, name, phone, phone_normalized, email, notes) VALUES
  ('${MARIA}','${SALON}','Maria','(11) 98888-0000',NULL,NULL,'cliente antiga'),
  ('${ANA}','${SALON}','Ana',NULL,NULL,'Ana@Mail.com',NULL),
  ('${BIA}','${SALON}','Bia','+5511977770000','+5511977770000','bia@mail.com',NULL),
  ('${TWIN1}','${SALON}','Gêmeo 1','11966660000',NULL,'gemeo@mail.com',NULL),
  ('${TWIN2}','${SALON}','Gêmeo 2','+55 11 96666-0000',NULL,NULL,NULL),
  ('${JOAO_B}','${SALON_B}','João','+5511955550000','+5511955550000','joao@mail.com',NULL);`;

async function setup() {
  const db = await createDb(LEGACY + PHONE_KEY);
  for (const [id, e] of [[OWNER, 'a@a.com'], [OTHER, 'b@b.com'], [PRO_USER, 'p@a.com'], [ADMIN, 'adm@a.com']]) await db.addUser(id, e);
  for (const f of ['20261202000100_super_admin_by_table.sql', '20261202000200_multisegment_core.sql', '20261202000300_multisegment_seed.sql',
    '20261202000400_appointment_items.sql', '20261202001900_crm_import.sql']) await db.migrate(f);
  return db;
}
const J = (v) => JSON.stringify(v);
const preview = (db, uid, rows, salon = SALON) => db.as(uid, 'SELECT public.crm_import_preview($1,$2::jsonb) r', [salon, J(rows)]).then((x) => x.rows[0].r);
const confirm = (db, uid, rows, fill = false, salon = SALON) =>
  db.as(uid, 'SELECT public.crm_import_clients($1,$2::jsonb,$3,$4,$5) r', [salon, J(rows), fill, 'csv', 'clientes.csv']).then((x) => x.rows[0].r);
const count = (db, salon = SALON) => db.query('SELECT count(*)::int n FROM public.clients WHERE salon_id=$1', [salon]).then((r) => r.rows[0].n);

const FILE = [
  { row: 2, name: 'Nova Pessoa', phone: '+5511912345678', email: 'nova@mail.com', birth_date: '1990-05-17', notes: 'veio pelo Instagram' },
  { row: 3, name: 'Maria S.', phone: '+5511988880000' },                         // Maria pelo telefone (chave de produção)
  { row: 4, name: 'Ana Paula', email: ' ANA@mail.com ', phone: '+5511944440000' },  // Ana pelo e-mail (sem caixa/espaço)
  { row: 5, name: 'Bia', email: 'BIA@mail.com' },                                  // Bia só pelo e-mail
  { row: 6, name: 'Gêmeo', phone: '+5511966660000' },                              // telefone de 2 clientes = ambíguo
  { row: 7, name: 'Conflito', phone: '+5511977770000', email: 'gemeo@mail.com' },  // telefone da Bia, e-mail do Gêmeo 1 = conflito
  { row: 8, name: 'Nova Pessoa 2', phone: '+55 11 91234-5678'.replace(/[^+\d]/g, '') }, // repetido no arquivo (linha 2)
  { row: 9, name: '', phone: '+5511900000001' },
  { row: 10, name: 'Sem contato' },
  { row: 11, name: 'Fone ruim', phone: '11 9999' },
  { row: 12, name: 'Email ruim', email: 'sem-arroba' },
  { row: 13, name: 'Data ruim', phone: '+5511900000002', birth_date: '2023-02-30' },
  { row: 14, name: 'Futuro', phone: '+5511900000003', birth_date: '2999-01-01' },
  { row: 15, name: 'Outro salão', phone: '+5511955550000', email: 'joao@mail.com' }, // existe só no salão B = novo aqui
];

test('prévia classifica sem gravar: novo, existente (telefone/e-mail), ambíguo, conflito, repetido e inválidos', async () => {
  const db = await setup();
  const before = await count(db);
  const r = await preview(db, OWNER, FILE);
  const by = Object.fromEntries(r.map((x) => [x.row, [x.status, x.reason, x.client_id]]));
  assert.deepEqual(by[2], ['new', null, null]);
  assert.deepEqual(by[3], ['existing', null, MARIA]);
  assert.deepEqual(by[4], ['existing', null, ANA]);
  assert.deepEqual(by[5], ['existing', null, BIA]);
  assert.deepEqual(by[6], ['ambiguous', 'phone_shared', null]);
  assert.deepEqual(by[7], ['conflict', 'phone_email_mismatch', null]);
  assert.deepEqual(by[8], ['duplicate_in_file', 'duplicate_in_file', null]);
  assert.deepEqual([9, 10, 11, 12, 13, 14].map((n) => by[n][1]),
    ['invalid_name', 'missing_contact', 'invalid_phone', 'invalid_email', 'invalid_birth_date', 'invalid_birth_date']);
  assert.deepEqual(by[15], ['new', null, null], 'cliente de outro salão nunca aparece nem é associado');
  assert.equal(r.find((x) => x.row === 3).client_name, 'Maria');
  assert.equal(await count(db), before, 'prévia não grava');
  assert.equal((await db.query('SELECT count(*)::int n FROM public.crm_import_batches')).rows[0].n, 0);
});

test('confirmação grava só os novos; repetir não duplica; já cadastrado intacto sem a opção de completar', async () => {
  const db = await setup();
  const before = await count(db);
  const r = await confirm(db, OWNER, FILE);
  assert.deepEqual([r.created, r.updated, r.skipped, r.invalid], [2, 0, 6, 6]);
  assert.equal(await count(db), before + 2);
  const nova = (await db.query("SELECT phone, phone_normalized, email, birth_date::text, notes, marketing_consent_at FROM public.clients WHERE name='Nova Pessoa'")).rows[0];
  assert.deepEqual(nova, { phone: '+5511912345678', phone_normalized: '+5511912345678', email: 'nova@mail.com', birth_date: '1990-05-17', notes: 'veio pelo Instagram', marketing_consent_at: null });
  const maria = (await db.query('SELECT name, phone, notes FROM public.clients WHERE id=$1', [MARIA])).rows[0];
  assert.deepEqual(maria, { name: 'Maria', phone: '(11) 98888-0000', notes: 'cliente antiga' });
  assert.equal(r.results.find((x) => x.row === 3).reason, 'already_exists');
  const again = await confirm(db, OWNER, FILE);
  assert.equal(again.created, 0, 'segunda importação do mesmo arquivo não cria nada');
  assert.equal(await count(db), before + 2);
  const batches = (await db.as(OWNER, 'SELECT source, file_name, total, created FROM public.crm_import_batches ORDER BY created_at, created DESC')).rows;
  assert.equal(batches.length, 2);
  assert.deepEqual(batches.map((b) => [b.source, b.file_name, b.total]), [['csv', 'clientes.csv', 14], ['csv', 'clientes.csv', 14]]);
});

test('completar dados vazios: preenche só campos em branco, nunca sobrescreve nome, telefone ou e-mail', async () => {
  const db = await setup();
  const r = await confirm(db, OWNER, [
    { row: 2, name: 'Maria Trocada', phone: '+5511988880000', email: 'maria@novo.com', birth_date: '1985-01-02', notes: 'não deve sobrescrever' },
    { row: 3, name: 'Ana Trocada', email: 'ana@mail.com', phone: '+5511944440000' },
    { row: 4, name: 'Bia', phone: '+5511977770000', email: 'bia@mail.com' },
  ], true);
  assert.deepEqual([r.created, r.updated, r.skipped], [0, 2, 1]);
  assert.deepEqual(r.results.map((x) => x.status), ['updated', 'updated', 'unchanged']);
  const m = (await db.query('SELECT name, phone, email, birth_date::text, notes FROM public.clients WHERE id=$1', [MARIA])).rows[0];
  assert.deepEqual(m, { name: 'Maria', phone: '(11) 98888-0000', email: 'maria@novo.com', birth_date: '1985-01-02', notes: 'cliente antiga' });
  const a = (await db.query('SELECT name, phone, phone_normalized, email FROM public.clients WHERE id=$1', [ANA])).rows[0];
  assert.deepEqual(a, { name: 'Ana', phone: '+5511944440000', phone_normalized: '+5511944440000', email: 'Ana@Mail.com' });
});

test('permissões: dono e admin importam; profissional, outro dono e anônimo não; módulo CRM desligado bloqueia', async () => {
  const db = await setup();
  const one = [{ row: 2, name: 'X', phone: '+5511900000009' }];
  assert.equal((await preview(db, ADMIN, one))[0].status, 'new');
  for (const uid of [PRO_USER, OTHER]) {
    assert.match(await db.rejects(uid, 'SELECT public.crm_import_preview($1,$2::jsonb)', [SALON, J(one)]), /forbidden/);
    assert.match(await db.rejects(uid, 'SELECT public.crm_import_clients($1,$2::jsonb)', [SALON, J(one)]), /forbidden/);
  }
  assert.match(await db.rejects(null, 'SELECT public.crm_import_preview($1,$2::jsonb)', [SALON, J(one)]), /permission denied/);
  for (const uid of [OWNER, PRO_USER, OTHER]) assert.match(await db.rejects(uid, 'SELECT * FROM public.crm_import_classify($1,$2::jsonb)', [SALON, J(one)]), /permission denied/);
  assert.match(await db.rejects(OWNER, 'INSERT INTO public.crm_import_batches(salon_id, source) VALUES ($1,$2)', [SALON, 'csv']), /permission denied/);
  await confirm(db, OWNER, one);
  assert.equal((await db.as(OTHER, 'SELECT count(*)::int n FROM public.crm_import_batches')).rows[0].n, 0, 'outro dono não vê lotes');
  assert.equal((await db.as(PRO_USER, 'SELECT count(*)::int n FROM public.crm_import_batches')).rows[0].n, 0, 'profissional não vê lotes');
  await db.query(`INSERT INTO public.tenant_modules(salon_id, module_key, enabled) VALUES ($1,'crm',false)`, [SALON]);
  assert.match(await db.rejects(OWNER, 'SELECT public.crm_import_clients($1,$2::jsonb)', [SALON, J(one)]), /module_disabled/);
});

test('limites e entrada malformada: vazio, acima de 1000, não-array, fonte inválida; migration idempotente', async () => {
  const db = await setup();
  for (const bad of ['[]', '{}', J(Array.from({ length: 1001 }, (_, i) => ({ row: i + 2, name: 'A', phone: '+5511900000001' })))])
    assert.match(await db.rejects(OWNER, 'SELECT public.crm_import_preview($1,$2::jsonb)', [SALON, bad]), /invalid_rows/);
  assert.match(await db.rejects(OWNER, "SELECT public.crm_import_clients($1,$2::jsonb,false,'pdf')", [SALON, J([{ name: 'A', phone: '+5511900000001' }])]), /invalid_source/);
  const r = await preview(db, OWNER, ['texto', { name: 'Sem número de linha', phone: '+5511900000001' }]);
  assert.deepEqual(r.map((x) => [x.row, x.status, x.reason]), [[1, 'invalid', 'invalid_row'], [2, 'new', null]]);
  await db.migrate('20261202001900_crm_import.sql');
  assert.equal((await preview(db, OWNER, [{ name: 'A', phone: '+5511900000001' }]))[0].status, 'new');
});
