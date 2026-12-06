// Orçamentos e ordens de serviço (20261202002700). Rodar: node --test tests/db/quotes-work-orders.test.cjs
const test = require('node:test'), assert = require('node:assert/strict'), crypto = require('node:crypto');
const fs = require('node:fs'), path = require('node:path');
const { createDb, root } = require('./harness.cjs');

const OWNER = 'aaaaaaaa-0000-0000-0000-000000000001', OTHER = 'bbbbbbbb-0000-0000-0000-000000000002', PRO = 'cccccccc-0000-0000-0000-000000000003';
const SALON = 'a0000000-0000-0000-0000-00000000000a', SALON_B = 'b0000000-0000-0000-0000-00000000000b';
const MARIA = 'e0000000-0000-0000-0000-000000000001', DUP = 'e0000000-0000-0000-0000-000000000002', JOAO_B = 'e0000000-0000-0000-0000-00000000000b';
const SVC = 'd0000000-0000-0000-0000-000000000001', SVC_B = 'd0000000-0000-0000-0000-00000000000b', PROD = 'd1000000-0000-0000-0000-000000000001';
const APPT = 'f0000000-0000-0000-0000-000000000001', APPT_OTHER = 'f0000000-0000-0000-0000-000000000002';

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
CREATE TABLE public.professionals(id uuid PRIMARY KEY, salon_id uuid, name text, is_active boolean DEFAULT true, working_days int[]);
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
INSERT INTO public.salons(id, owner_id, name) VALUES ('${SALON}', '${OWNER}', 'Pet Feliz'), ('${SALON_B}', '${OTHER}', 'Outro');
INSERT INTO public.user_roles(user_id, role, salon_id) VALUES ('${PRO}', 'professional', '${SALON}');
INSERT INTO public.clients(id, salon_id, name, phone) VALUES ('${MARIA}', '${SALON}', 'Maria  da Silva', '(11) 98888-0000'),
  ('${DUP}', '${SALON}', 'Maria S.', '+55 11 98888-0000'), ('${JOAO_B}', '${SALON_B}', 'João', NULL);
INSERT INTO public.services(id, salon_id, name, price, duration_minutes) VALUES ('${SVC}', '${SALON}', 'Polimento', 300, 120), ('${SVC_B}', '${SALON_B}', 'Outro', 10, 30);
INSERT INTO public.products(id, salon_id, name, price, stock) VALUES ('${PROD}', '${SALON}', 'Cera', 80, 10);
INSERT INTO public.appointments(id, salon_id, client_id, date, start_time, end_time, status) VALUES
  ('${APPT}', '${SALON}', '${MARIA}', '2026-12-20', '10:00', '11:00', 'confirmed'),
  ('${APPT_OTHER}', '${SALON_B}', '${JOAO_B}', '2026-12-20', '10:00', '11:00', 'confirmed');`;

const CHAIN = fs.readdirSync(path.join(root, 'supabase/migrations')).filter((f) => f >= '20261202000100' && f < '20261202009999' && f.endsWith('.sql')).sort();
async function setup() {
  const db = await createDb(LEGACY + PHONE_KEY);
  for (const [id, e] of [[OWNER, 'a@a.com'], [OTHER, 'b@b.com'], [PRO, 'p@a.com']]) await db.addUser(id, e);
  await db.migrate('20261009000800_whatsapp_booking_domain.sql');
  for (const f of CHAIN) await db.migrate(f);
  return db;
}
const one = (db, uid, sql, args = []) => db.as(uid, sql, args).then((r) => r.rows[0].r);
// Polimento 2 x R$ 300,00 = 60.000; cera (produto) 1 x R$ 80,00 = 8.000; vitrificação opcional R$ 500,00 = 50.000.
const ITEMS = () => JSON.stringify([
  { kind: 'service', service_id: SVC, description: 'Polimento técnico', quantity: 2, unit_cents: 30000 },
  { kind: 'product', product_id: PROD, description: 'Cera de carnaúba', quantity: 1, unit_cents: 8000 },
  { kind: 'custom', description: 'Vitrificação de pintura', quantity: 1, unit_cents: 50000, optional: true },
]);
const newQuote = (db, uid = OWNER, discount = 5000) =>
  one(db, uid, 'SELECT public.quote_save($1,NULL,$2,$3,$4::jsonb,$5) r', [SALON, MARIA, 'Polimento completo', ITEMS(), discount]);
const sendQuote = async (db, q) => {
  const s = await one(db, OWNER, 'SELECT public.quote_send($1,$2,7) r', [SALON, q]);
  const pub = await one(db, null, 'SELECT public.quote_public_get($1) r', [s.token]);
  return { token: s.token, pub, ids: pub.items.map((i) => i.id) };
};

test('catálogo: orçamentos e ordens de serviço disponíveis; numeração sequencial por salão', async () => {
  const db = await setup();
  const m = (await db.query(`SELECT key, status FROM public.business_modules WHERE key IN ('orcamentos','ordens_servico') ORDER BY key`)).rows;
  assert.deepEqual(m.map((r) => r.status), ['available', 'available']);
  const a = await newQuote(db), b = await newQuote(db);
  const nums = (await db.query('SELECT number FROM public.quotes WHERE id = ANY($1) ORDER BY number', [[a, b]])).rows.map((r) => r.number);
  assert.deepEqual(nums, [1, 2]);
});

test('envio congela versão com totais em centavos; opcional fica fora do total; link mostra a versão', async () => {
  const db = await setup();
  const q = await newQuote(db);
  const { pub } = await sendQuote(db, q);
  assert.equal(Number(pub.subtotal_cents), 68000, 'polimento + cera; vitrificação opcional não entra');
  assert.equal(Number(pub.discount_cents), 5000);
  assert.equal(Number(pub.total_cents), 63000);
  assert.equal(pub.items.length, 3);
  assert.equal(pub.salon, 'Pet Feliz');
  assert.match(await db.rejects(OWNER, 'SELECT public.quote_save($1,$2,$3,$4,$5::jsonb,0)', [SALON, q, MARIA, 'Outro', ITEMS()]), /quote_locked/);
});

test('aprovação total: todos os obrigatórios (com opcional junto) aplica desconto geral; link vira uso único', async () => {
  const db = await setup();
  const q = await newQuote(db);
  const { token, pub, ids } = await sendQuote(db, q);
  const r = await one(db, null, 'SELECT public.quote_public_decide($1,$2,$3,$4) r', [token, pub.content_hash, ids, 'Maria da Silva']);
  assert.equal(r.status, 'approved');
  assert.equal(Number(r.approved_total_cents), 68000 + 50000 - 5000);
  assert.match(await db.rejects(null, 'SELECT public.quote_public_get($1)', [token]), /invalid_link/);
});

test('aprovação parcial: só parte dos itens, sem o desconto geral; recusa = nenhum item', async () => {
  const db = await setup();
  const q = await newQuote(db);
  const { token, pub, ids } = await sendQuote(db, q);
  const r = await one(db, null, 'SELECT public.quote_public_decide($1,$2,$3,$4) r', [token, pub.content_hash, [ids[0]], 'maria  DA silva']);
  assert.deepEqual([r.status, Number(r.approved_total_cents)], ['partially_approved', 60000]);
  const q2 = await newQuote(db);
  const s2 = await sendQuote(db, q2);
  const r2 = await one(db, null, 'SELECT public.quote_public_decide($1,$2,$3,$4,$5) r', [s2.token, s2.pub.content_hash, [], 'Maria da Silva', 'Achei caro']);
  assert.deepEqual([r2.status, Number(r2.approved_total_cents)], ['rejected', 0]);
});

test('link: hash errado, nome diferente, item de fora e prazo vencido são recusados; reenvio gera versão nova', async () => {
  const db = await setup();
  const q = await newQuote(db);
  const { token, pub, ids } = await sendQuote(db, q);
  assert.match(await db.rejects(null, 'SELECT public.quote_public_decide($1,$2,$3,$4)', [token, 'f'.repeat(64), ids, 'Maria da Silva']), /stale_version/);
  assert.match(await db.rejects(null, 'SELECT public.quote_public_decide($1,$2,$3,$4)', [token, pub.content_hash, ids, 'Outra Pessoa']), /name_mismatch/);
  assert.match(await db.rejects(null, 'SELECT public.quote_public_decide($1,$2,$3,$4)', [token, pub.content_hash, [APPT], 'Maria da Silva']), /invalid_items/);
  await db.query(`UPDATE public.quotes SET token_expires_at = now() - interval '1 minute' WHERE id=$1`, [q]);
  assert.match(await db.rejects(null, 'SELECT public.quote_public_get($1)', [token]), /link_expired/);
  assert.ok(await one(db, OWNER, 'SELECT public.quote_reopen($1,$2) r', [SALON, q]));
  const s2 = await one(db, OWNER, 'SELECT public.quote_send($1,$2,7) r', [SALON, q]);
  assert.equal(s2.version, 2);
});

test('versão congelada é imutável; decisão só uma vez; equipe registra decisão com motivo e autor', async () => {
  const db = await setup();
  const q = await newQuote(db);
  await one(db, OWNER, 'SELECT public.quote_send($1,$2,7) r', [SALON, q]);
  await assert.rejects(db.query('UPDATE public.quote_versions SET total_cents = 1 WHERE quote_id=$1', [q]), /history_immutable/);
  const ids = (await db.query(`SELECT jsonb_path_query_array(items, '$[*].id') i FROM public.quote_versions WHERE quote_id=$1`, [q])).rows[0].i;
  assert.match(await db.rejects(PRO, 'SELECT public.quote_record_decision($1,$2,$3,$4)', [SALON, q, ids, '']), /reason_required/);
  const r = await one(db, PRO, 'SELECT public.quote_record_decision($1,$2,$3,$4) r', [SALON, q, ids.slice(0, 2), 'Cliente aprovou no balcão']);
  assert.equal(r.status, 'approved', 'obrigatórios aprovados, opcional não');
  assert.equal(Number(r.approved_total_cents), 63000);
  const ev = (await db.query(`SELECT actor, detail FROM public.quote_events WHERE quote_id=$1 AND action='approved'`, [q])).rows[0];
  assert.equal(ev.actor, PRO);
  assert.match(ev.detail, /Registrado pela equipe: Cliente aprovou no balcão/);
  assert.match(await db.rejects(PRO, 'SELECT public.quote_record_decision($1,$2,$3,$4)', [SALON, q, ids, 'De novo']), /already_answered/);
  await assert.rejects(db.query('UPDATE public.quote_versions SET approved_total_cents = 1 WHERE quote_id=$1', [q]), /history_immutable/);
});

test('OS do orçamento: só itens aprovados, total aprovado, uma OS ativa por orçamento; etapas', async () => {
  const db = await setup();
  const q = await newQuote(db);
  const { token, pub, ids } = await sendQuote(db, q);
  await one(db, null, 'SELECT public.quote_public_decide($1,$2,$3,$4) r', [token, pub.content_hash, [ids[0], ids[2]], 'Maria da Silva']);
  const wo = await one(db, OWNER, `SELECT public.wo_from_quote($1,$2,ARRAY['Recepção do veículo','Polimento','Vitrificação','Conferência']) r`, [SALON, q]);
  const w = await one(db, PRO, 'SELECT public.wo_get($1,$2) r', [SALON, wo]);
  assert.equal(Number(w.total_cents), 110000, 'polimento + vitrificação, sem desconto geral (parcial)');
  assert.deepEqual(w.items.map((i) => i.description), ['Polimento técnico', 'Vitrificação de pintura']);
  assert.equal(w.steps.length, 4);
  assert.match(await db.rejects(OWNER, 'SELECT public.wo_from_quote($1,$2)', [SALON, q]), /already_converted/);
  const q2 = await newQuote(db);
  assert.match(await db.rejects(OWNER, 'SELECT public.wo_from_quote($1,$2)', [SALON, q2]), /quote_not_approved/);
});

test('OS: fluxo de etapas até a entrega; entrega exige pronta + quem retirou; entregue trava', async () => {
  const db = await setup();
  const wo = await one(db, PRO, `SELECT public.wo_create($1,$2,$3,$4::jsonb,ARRAY['Banho','Tosa','Secagem']) r`,
    [SALON, MARIA, 'Banho e tosa do Thor', JSON.stringify([{ kind: 'service', service_id: SVC, description: 'Banho', quantity: 1, unit_cents: 6000 }])]);
  const w0 = await one(db, PRO, 'SELECT public.wo_get($1,$2) r', [SALON, wo]);
  assert.equal(Number(w0.total_cents), 6000);
  assert.equal(await one(db, PRO, 'SELECT public.wo_toggle_step($1,$2,true) r', [SALON, w0.steps[0].id]), true);
  await one(db, PRO, `SELECT public.wo_set_status($1,$2,'in_progress') r`, [SALON, wo]);
  assert.match(await db.rejects(PRO, `SELECT public.wo_set_status($1,$2,'delivered',NULL,'Maria')`, [SALON, wo]), /delivery_requires_ready_and_name/);
  await one(db, PRO, `SELECT public.wo_set_status($1,$2,'ready') r`, [SALON, wo]);
  assert.match(await db.rejects(PRO, `SELECT public.wo_set_status($1,$2,'delivered')`, [SALON, wo]), /delivery_requires_ready_and_name/);
  await one(db, PRO, `SELECT public.wo_set_status($1,$2,'delivered','Conferido com a tutora','Maria da Silva') r`, [SALON, wo]);
  const w = await one(db, PRO, 'SELECT public.wo_get($1,$2) r', [SALON, wo]);
  assert.equal(w.status, 'delivered');
  assert.equal(w.delivered_to, 'Maria da Silva');
  assert.ok(w.started_at && w.ready_at && w.delivered_at);
  assert.match(await db.rejects(PRO, `SELECT public.wo_set_status($1,$2,'open')`, [SALON, wo]), /work_order_locked/);
  assert.match(await db.rejects(PRO, 'SELECT public.wo_toggle_step($1,$2,false)', [SALON, w.steps[1].id]), /work_order_locked/);
  assert.deepEqual(w.events.map((e) => e.action), ['created', 'step_done', 'in_progress', 'ready', 'delivered']);
  await assert.rejects(db.query('DELETE FROM public.work_order_events WHERE work_order_id=$1', [wo]), /history_immutable/);
});

test('isolamento: serviço, cliente e agendamento de outro salão recusados; outro dono não vê; módulo desligado', async () => {
  const db = await setup();
  const bad = (kind, extra) => JSON.stringify([{ kind, description: 'x', quantity: 1, unit_cents: 100, ...extra }]);
  assert.match(await db.rejects(OWNER, 'SELECT public.quote_save($1,NULL,$2,$3,$4::jsonb,0)', [SALON, MARIA, 'Teste', bad('service', { service_id: SVC_B })]), /cross_tenant_crm/);
  assert.match(await db.rejects(OWNER, 'SELECT public.quote_save($1,NULL,$2,$3,$4::jsonb,0)', [SALON, JOAO_B, 'Teste', ITEMS()]), /client_not_found/);
  assert.match(await db.rejects(OWNER, `SELECT public.wo_create($1,$2,$3,'[]'::jsonb,NULL,NULL,$4)`, [SALON, MARIA, 'Teste', APPT_OTHER]), /cross_tenant_crm/);
  assert.match(await db.rejects(OWNER, 'SELECT public.quote_save($1,NULL,$2,$3,$4::jsonb,0)', [SALON, MARIA, 'Teste', bad('custom', { unit_cents: -1 })]), /invalid_items/);
  await newQuote(db);
  assert.match(await db.rejects(OTHER, 'SELECT public.quote_list($1)', [SALON]), /forbidden/);
  assert.equal((await db.as(OTHER, 'SELECT count(*)::int n FROM public.quotes')).rows[0].n, 0);
  assert.match(await db.rejects(OWNER, 'SELECT token_hash FROM public.quotes'), /permission denied/);
  assert.match(await db.rejects(OWNER, `UPDATE public.quotes SET title='x'`), /permission denied/);
  await db.query(`INSERT INTO public.tenant_modules(salon_id, module_key, enabled) VALUES ($1,'orcamentos',false)`, [SALON]);
  assert.match(await db.rejects(OWNER, 'SELECT public.quote_list($1)', [SALON]), /module_disabled/);
  assert.match(await db.rejects(OWNER, 'SELECT public.wo_list($1)', [SALON]), /module_disabled/, 'OS depende de orçamentos');
});

test('fusão de cadastros leva orçamentos e OS ao principal; cliente não muda fora da fusão', async () => {
  const db = await setup();
  const q = await one(db, OWNER, 'SELECT public.quote_save($1,NULL,$2,$3,$4::jsonb,0) r', [SALON, DUP, 'Orçamento do duplicado', ITEMS()]);
  const wo = await one(db, OWNER, `SELECT public.wo_create($1,$2,$3,'[]'::jsonb) r`, [SALON, DUP, 'OS do duplicado']);
  const p = await one(db, OWNER, 'SELECT public.crm_merge_preview($1,$2,$3) r', [SALON, MARIA, DUP]);
  assert.equal(p.blocked, false, JSON.stringify(p.conflicts));
  assert.equal(p.references['quotes.client_id'], 1);
  await one(db, OWNER, 'SELECT public.crm_merge_clients($1,$2,$3,$4,$5,$6) r', [SALON, MARIA, DUP, p.version, 'merge_quotes_key_0001', 'duplicado']);
  assert.equal((await db.query('SELECT client_id FROM public.quotes WHERE id=$1', [q])).rows[0].client_id, MARIA);
  assert.equal((await db.query('SELECT client_id FROM public.work_orders WHERE id=$1', [wo])).rows[0].client_id, MARIA);
  await assert.rejects(db.query('UPDATE public.quotes SET client_id=$2 WHERE id=$1', [q, DUP]), /client_locked/);
});
