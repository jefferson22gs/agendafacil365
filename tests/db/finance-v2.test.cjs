// Financeiro 2.0 (20261202002800). Rodar: node --test tests/db/finance-v2.test.cjs
const test = require('node:test'), assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path');
const { createDb, root } = require('./harness.cjs');

const OWNER = 'aaaaaaaa-0000-0000-0000-000000000001', OTHER = 'bbbbbbbb-0000-0000-0000-000000000002', PRO = 'cccccccc-0000-0000-0000-000000000003';
const ADMIN = 'dddddddd-0000-0000-0000-000000000004';
const SALON = 'a0000000-0000-0000-0000-00000000000a', SALON_B = 'b0000000-0000-0000-0000-00000000000b';
const MARIA = 'e0000000-0000-0000-0000-000000000001', DUP = 'e0000000-0000-0000-0000-000000000002', JOAO_B = 'e0000000-0000-0000-0000-00000000000b';
const ANA = 'c1000000-0000-0000-0000-000000000001', ANA_B = 'c1000000-0000-0000-0000-00000000000b';
const SVC = 'd0000000-0000-0000-0000-000000000001';

const PHONE_KEY = (() => { const s = fs.readFileSync(path.join(root, 'supabase/migrations/20261112000100_client_portal.sql'), 'utf8');
  const i = s.indexOf('CREATE OR REPLACE FUNCTION public.portal_phone_key'); return s.slice(i, s.indexOf('$$;', i) + 3); })();
const LEGACY = `
CREATE TYPE public.appointment_status AS ENUM ('pending','confirmed','completed','cancelled','no_show');
CREATE TABLE public.salons(id uuid PRIMARY KEY, owner_id uuid, name text, is_active boolean DEFAULT true, public_booking_enabled boolean DEFAULT true,
  timezone text DEFAULT 'America/Sao_Paulo', working_hours jsonb, working_days int[] DEFAULT ARRAY[0,1,2,3,4,5,6],
  opening_time time DEFAULT '09:00', closing_time time DEFAULT '18:00', lunch_break_config jsonb, created_at timestamptz DEFAULT now());
CREATE TABLE public.user_roles(id uuid DEFAULT gen_random_uuid(), user_id uuid, role text, salon_id uuid);
CREATE TABLE public.products(id uuid PRIMARY KEY, salon_id uuid, name text, price numeric, stock int);
CREATE TABLE public.services(id uuid PRIMARY KEY, salon_id uuid, name text, description text, icon text, price numeric DEFAULT 0, duration_minutes int, is_active boolean DEFAULT true);
CREATE TABLE public.professionals(id uuid PRIMARY KEY, salon_id uuid, name text, is_active boolean DEFAULT true, working_days int[], commission_rate numeric);
CREATE TABLE public.professional_services(id uuid DEFAULT gen_random_uuid(), professional_id uuid, service_id uuid, custom_price numeric);
CREATE TABLE public.clients(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), salon_id uuid, name text, phone text, phone_normalized text, email text, notes text,
  birth_date date, marketing_consent_at timestamptz, marketing_opt_out boolean NOT NULL DEFAULT false, total_visits int DEFAULT 0, total_spent numeric DEFAULT 0,
  last_visit_at timestamptz, created_at timestamptz DEFAULT now(), updated_at timestamptz DEFAULT now());
CREATE TABLE public.whatsapp_webhook_events(id uuid PRIMARY KEY, salon_id uuid, sender_phone text, status text);
CREATE TABLE public.super_admins(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), email text NOT NULL, user_id uuid, created_at timestamptz DEFAULT now());
CREATE TABLE public.appointments(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), salon_id uuid NOT NULL REFERENCES public.salons(id), service_id uuid,
  professional_id uuid, client_id uuid REFERENCES public.clients(id), client_name text, client_phone text, client_email text, date date, start_time time, end_time time,
  status public.appointment_status DEFAULT 'pending', price numeric, discount numeric DEFAULT 0, final_price numeric, notes text,
  cancellation_token text DEFAULT md5(random()::text), updated_at timestamptz DEFAULT now());
CREATE TABLE public.waitlist(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), salon_id uuid NOT NULL, client_id uuid, client_name varchar(200), client_phone varchar(20),
  service_id uuid, professional_id uuid, preferred_date date, preferred_time_start time, preferred_time_end time, notes text,
  status varchar(50) DEFAULT 'waiting', priority int DEFAULT 0, notified_at timestamptz, scheduled_at timestamptz, created_at timestamptz DEFAULT now(), updated_at timestamptz DEFAULT now());
INSERT INTO public.salons(id, owner_id, name) VALUES ('${SALON}', '${OWNER}', 'Oficina Boa'), ('${SALON_B}', '${OTHER}', 'Outro');
INSERT INTO public.user_roles(user_id, role, salon_id) VALUES ('${PRO}', 'professional', '${SALON}'), ('${ADMIN}', 'admin', '${SALON}');
INSERT INTO public.professionals(id, salon_id, name, commission_rate) VALUES ('${ANA}', '${SALON}', 'Ana', 40), ('${ANA_B}', '${SALON_B}', 'Ana B', 10);
INSERT INTO public.clients(id, salon_id, name, phone) VALUES ('${MARIA}', '${SALON}', 'Maria da Silva', '(11) 98888-0000'),
  ('${DUP}', '${SALON}', 'Maria S.', '+55 11 98888-0000'), ('${JOAO_B}', '${SALON_B}', 'João', NULL);
INSERT INTO public.services(id, salon_id, name, price, duration_minutes) VALUES ('${SVC}', '${SALON}', 'Revisão', 300, 120);`;

const CHAIN = fs.readdirSync(path.join(root, 'supabase/migrations')).filter((f) => f >= '20261202000100' && f < '20261202009999' && f.endsWith('.sql')).sort();
async function setup() {
  const db = await createDb(LEGACY + PHONE_KEY);
  for (const [id, e] of [[OWNER, 'a@a.com'], [OTHER, 'b@b.com'], [PRO, 'p@a.com'], [ADMIN, 'd@a.com']]) await db.addUser(id, e);
  await db.migrate('20261009000800_whatsapp_booking_domain.sql');
  for (const f of CHAIN) await db.migrate(f);
  return db;
}
const one = (db, uid, sql, args = []) => db.as(uid, sql, args).then((r) => r.rows[0].r);
const create = (db, uid, kind, total, n = 1, extra = {}) => one(db, uid,
  'SELECT public.fin_create_entry($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) r',
  [SALON, kind, extra.description ?? 'Revisão completa', total, n, extra.due ?? '2026-12-10', extra.client ?? null, extra.counterparty ?? null,
   extra.category ?? null, extra.professional ?? null, extra.rate ?? null]);
const installments = (db, entry) => db.query('SELECT id, number, due_date::text AS due, amount_cents, paid_cents, status FROM public.fin_installments WHERE entry_id=$1 ORDER BY number', [entry]).then((r) => r.rows);
const entryStatus = (db, entry) => db.query('SELECT status FROM public.fin_entries WHERE id=$1', [entry]).then((r) => r.rows[0].status);

test('catálogo: financeiro completo disponível; parcelas somam o total com centavos nas primeiras', async () => {
  const db = await setup();
  assert.equal((await db.query(`SELECT status FROM public.business_modules WHERE key='financeiro_completo'`)).rows[0].status, 'available');
  const e = await create(db, OWNER, 'receivable', 10000, 3, { client: MARIA });
  const ins = await installments(db, e);
  assert.deepEqual(ins.map((i) => Number(i.amount_cents)), [3334, 3333, 3333]);
  assert.deepEqual(ins.map((i) => i.due), ['2026-12-10', '2027-01-10', '2027-02-10']);
  assert.match(await db.rejects(OWNER, 'SELECT public.fin_create_entry($1,$2,$3,$4)', [SALON, 'receivable', 'X', 100]), /invalid_entry/);
  assert.match(await db.rejects(OWNER, 'SELECT public.fin_create_entry($1,$2,$3,$4,$5)', [SALON, 'receivable', 'Pouco', 2, 3]), /invalid_entry/);
  assert.match(await db.rejects(OWNER, 'SELECT public.fin_create_entry($1,$2,$3,$4,1,NULL,$5)', [SALON, 'receivable', 'Cliente de fora', 100, JOAO_B]), /client_not_found/);
});

test('permissões: só dono e administrador; profissional e outro salão não; tabelas sem escrita direta', async () => {
  const db = await setup();
  assert.ok(await create(db, ADMIN, 'payable', 5000, 1, { counterparty: 'Fornecedor' }));
  assert.match(await db.rejects(PRO, 'SELECT public.fin_list($1)', [SALON]), /forbidden/);
  assert.match(await db.rejects(OTHER, 'SELECT public.fin_create_entry($1,$2,$3,$4)', [SALON, 'payable', 'Invasão', 100]), /forbidden/);
  assert.match(await db.rejects(null, 'SELECT public.fin_summary($1)', [SALON]), /permission denied|forbidden/);
  assert.equal((await db.as(PRO, 'SELECT count(*)::int n FROM public.fin_entries')).rows[0].n, 0, 'profissional não lê títulos');
  assert.equal((await db.as(OTHER, 'SELECT count(*)::int n FROM public.fin_entries')).rows[0].n, 0, 'outro salão não lê');
  assert.match(await db.rejects(OWNER, `INSERT INTO public.fin_entries(salon_id, kind, description, total_cents) VALUES ($1,'receivable','Direto',100)`, [SALON]), /permission denied/);
  assert.match(await db.rejects(OWNER, `UPDATE public.fin_installments SET paid_cents = amount_cents`), /permission denied/);
  await db.exec(`INSERT INTO public.tenant_modules(salon_id, module_key, enabled) VALUES ('${SALON}', 'financeiro_completo', false)`);
  assert.match(await db.rejects(OWNER, 'SELECT public.fin_list($1)', [SALON]), /module_disabled/);
});

test('baixa parcial e total; excesso recusado; estorno uma vez com motivo e histórico imutável', async () => {
  const db = await setup();
  const e = await create(db, OWNER, 'receivable', 30000, 2, { client: MARIA });
  const [p1, p2] = await installments(db, e);
  const r1 = await one(db, OWNER, 'SELECT public.fin_pay($1,$2,$3,$4) r', [SALON, p1.id, 5000, 'pix']);
  assert.deepEqual([r1.installment_status, r1.entry_status], ['partial', 'partial']);
  assert.match(await db.rejects(OWNER, 'SELECT public.fin_pay($1,$2,$3,$4)', [SALON, p1.id, 10001, 'pix']), /amount_exceeds_balance/);
  assert.match(await db.rejects(OWNER, 'SELECT public.fin_pay($1,$2,$3,$4)', [SALON, p1.id, 100, 'bitcoin']), /invalid_method/);
  await one(db, OWNER, 'SELECT public.fin_pay($1,$2,$3,$4) r', [SALON, p1.id, 10000, 'card']);
  const r3 = await one(db, OWNER, 'SELECT public.fin_pay($1,$2,$3,$4) r', [SALON, p2.id, 15000, 'transfer']);
  assert.equal(r3.entry_status, 'paid');
  assert.match(await db.rejects(OWNER, 'SELECT public.fin_reverse_payment($1,$2,$3)', [SALON, r1.payment_id, 'x']), /reason_required/);
  await one(db, OWNER, 'SELECT public.fin_reverse_payment($1,$2,$3) r', [SALON, r1.payment_id, 'Pix devolvido']);
  assert.equal(await entryStatus(db, e), 'partial');
  assert.equal(Number((await installments(db, e))[0].paid_cents), 10000);
  assert.match(await db.rejects(OWNER, 'SELECT public.fin_reverse_payment($1,$2,$3)', [SALON, r1.payment_id, 'De novo']), /already_reversed/);
  assert.match(await db.query('DELETE FROM public.fin_payments').then(() => 'apagou', (err) => err.message), /history_immutable/);
  assert.match(await db.query('UPDATE public.fin_events SET detail = $1', ['x']).then(() => 'alterou', (err) => err.message), /history_immutable/);
  const got = await one(db, OWNER, 'SELECT public.fin_entry_get($1,$2) r', [SALON, e]);
  assert.equal(got.payments.length, 4);
  assert.equal(got.payments.find((p) => p.id === r1.payment_id).reversed, true);
});

test('cancelamento: exige motivo e título sem baixas líquidas; cancelado não aceita baixa', async () => {
  const db = await setup();
  const e = await create(db, OWNER, 'payable', 8000, 1, { counterparty: 'Aluguel' });
  const [p] = await installments(db, e);
  const pay = await one(db, OWNER, 'SELECT public.fin_pay($1,$2,$3,$4) r', [SALON, p.id, 8000, 'transfer']);
  assert.match(await db.rejects(OWNER, 'SELECT public.fin_cancel_entry($1,$2,$3)', [SALON, e, 'Lançado errado']), /has_payments/);
  await one(db, OWNER, 'SELECT public.fin_reverse_payment($1,$2,$3) r', [SALON, pay.payment_id, 'Transferência voltou']);
  assert.ok(await one(db, OWNER, 'SELECT public.fin_cancel_entry($1,$2,$3) r', [SALON, e, 'Lançado errado']));
  assert.equal((await installments(db, e))[0].status, 'cancelled');
  assert.match(await db.rejects(OWNER, 'SELECT public.fin_pay($1,$2,$3,$4)', [SALON, p.id, 100, 'pix']), /entry_cancelled/);
});

test('caixa: dinheiro exige caixa aberto; sangria sem saldo recusada; fechamento com diferença exige motivo e trava', async () => {
  const db = await setup();
  const e = await create(db, OWNER, 'receivable', 20000, 1, { client: MARIA });
  const [p] = await installments(db, e);
  assert.match(await db.rejects(OWNER, 'SELECT public.fin_pay($1,$2,$3,$4)', [SALON, p.id, 5000, 'cash']), /cash_closed/);
  const s = await one(db, OWNER, 'SELECT public.fin_cash_open($1,$2) r', [SALON, 10000]);
  assert.match(await db.rejects(OWNER, 'SELECT public.fin_cash_open($1,$2)', [SALON, 0]), /cash_already_open/);
  await one(db, OWNER, 'SELECT public.fin_pay($1,$2,$3,$4) r', [SALON, p.id, 5000, 'cash']);
  await one(db, OWNER, 'SELECT public.fin_cash_move($1,$2,$3,$4) r', [SALON, 'withdrawal', 3000, 'Troco para o banco']);
  assert.match(await db.rejects(OWNER, 'SELECT public.fin_cash_move($1,$2,$3,$4)', [SALON, 'withdrawal', 50000, 'Retirada grande']), /insufficient_cash/);
  const st = await one(db, OWNER, 'SELECT public.fin_cash_status($1) r', [SALON]);
  assert.equal(Number(st.open.expected_cents), 10000 + 5000 - 3000);
  assert.match(await db.rejects(OWNER, 'SELECT public.fin_cash_close($1,$2)', [SALON, 11000]), /reason_required/);
  const c = await one(db, OWNER, 'SELECT public.fin_cash_close($1,$2,$3) r', [SALON, 11000, 'Faltou troco de R$ 10']);
  assert.equal(Number(c.difference_cents), -1000);
  assert.match(await db.query('UPDATE public.fin_cash_sessions SET counted_cents = 12000 WHERE id=$1', [s]).then(() => 'alterou', (err) => err.message), /history_immutable/);
  assert.match(await db.rejects(OWNER, 'SELECT public.fin_cash_move($1,$2,$3,$4)', [SALON, 'deposit', 100, 'Suprimento']), /cash_closed/);
});

test('comissão: gerada na baixa pela taxa do título, estornada junto, fechamento vira conta a pagar e cancelar devolve', async () => {
  const db = await setup();
  assert.match(await db.rejects(OWNER, 'SELECT public.fin_create_entry($1,$2,$3,$4,1,NULL,NULL,NULL,NULL,$5)', [SALON, 'receivable', 'Pro de fora', 1000, ANA_B]), /professional_not_found/);
  const e = await create(db, OWNER, 'receivable', 10000, 1, { client: MARIA, professional: ANA });
  const [p] = await installments(db, e);
  const a = await one(db, OWNER, 'SELECT public.fin_pay($1,$2,$3,$4) r', [SALON, p.id, 6000, 'pix']);
  await one(db, OWNER, 'SELECT public.fin_pay($1,$2,$3,$4) r', [SALON, p.id, 4000, 'pix']);
  let sum = await one(db, OWNER, 'SELECT public.fin_commissions_summary($1) r', [SALON]);
  assert.equal(Number(sum[0].pending_cents), 4000, '40% de 10.000');
  await one(db, OWNER, 'SELECT public.fin_reverse_payment($1,$2,$3) r', [SALON, a.payment_id, 'Cliente contestou']);
  sum = await one(db, OWNER, 'SELECT public.fin_commissions_summary($1) r', [SALON]);
  assert.equal(Number(sum[0].pending_cents), 1600, 'sobra comissão sobre 4.000');
  const settle = await one(db, OWNER, 'SELECT public.fin_commission_settle($1,$2) r', [SALON, ANA]);
  const st = (await db.query('SELECT kind, source, total_cents FROM public.fin_entries WHERE id=$1', [settle])).rows[0];
  assert.deepEqual([st.kind, st.source, Number(st.total_cents)], ['payable', 'commission', 1600]);
  assert.match(await db.rejects(OWNER, 'SELECT public.fin_commission_settle($1,$2)', [SALON, ANA]), /nothing_to_settle/);
  await one(db, OWNER, 'SELECT public.fin_cancel_entry($1,$2,$3) r', [SALON, settle, 'Valor revisto']);
  sum = await one(db, OWNER, 'SELECT public.fin_commissions_summary($1) r', [SALON]);
  assert.equal(Number(sum[0].pending_cents), 1600, 'cancelar o fechamento devolve as comissões');
  assert.match(await db.query('UPDATE public.fin_commissions SET amount_cents = 1').then(() => 'alterou', (err) => err.message), /history_immutable/);
});

test('ordem de serviço vira conta a receber uma vez; resumo do período; fusão move títulos', async () => {
  const db = await setup();
  const wo = await one(db, OWNER, 'SELECT public.wo_create($1,$2,$3,$4::jsonb) r', [SALON, MARIA, 'Revisão',
    JSON.stringify([{ kind: 'service', service_id: SVC, description: 'Revisão', quantity: 1, unit_cents: 30000 }])]);
  const list = await one(db, OWNER, 'SELECT public.fin_billable_work_orders($1) r', [SALON]);
  assert.deepEqual(list.map((w) => [w.id, Number(w.total_cents)]), [[wo, 30000]]);
  const e = await one(db, OWNER, 'SELECT public.fin_from_work_order($1,$2,2) r', [SALON, wo]);
  assert.match(await db.rejects(OWNER, 'SELECT public.fin_from_work_order($1,$2)', [SALON, wo]), /already_billed/);
  assert.equal((await one(db, OWNER, 'SELECT public.fin_billable_work_orders($1) r', [SALON])).length, 0);
  const [p] = await installments(db, e);
  await one(db, OWNER, 'SELECT public.fin_pay($1,$2,$3,$4) r', [SALON, p.id, 15000, 'pix']);
  await create(db, OWNER, 'payable', 4000, 1, { counterparty: 'Peças', due: '2020-01-01' });
  const s = await one(db, OWNER, 'SELECT public.fin_summary($1,$2,$3) r', [SALON, '2000-01-01', '2099-12-31']);
  assert.equal(Number(s.received_cents), 15000);
  assert.equal(Number(s.receivable_open_cents), 15000);
  assert.equal(Number(s.payable_overdue_cents), 4000);
  const dupEntry = await create(db, OWNER, 'receivable', 1000, 1, { client: DUP });
  assert.match(await db.query('UPDATE public.fin_entries SET client_id=$1 WHERE id=$2', [MARIA, dupEntry]).then(() => 'alterou', (err) => err.message), /client_locked/);
  const pv = await one(db, OWNER, 'SELECT public.crm_merge_preview($1,$2,$3) r', [SALON, MARIA, DUP]);
  await one(db, OWNER, 'SELECT public.crm_merge_clients($1,$2,$3,$4,$5,$6) r', [SALON, MARIA, DUP, pv.version, 'merge_finance_key_001', 'Mesmo telefone']);
  assert.equal((await db.query('SELECT client_id FROM public.fin_entries WHERE id=$1', [dupEntry])).rows[0].client_id, MARIA);
});
