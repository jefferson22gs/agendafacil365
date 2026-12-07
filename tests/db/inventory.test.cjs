// Estoque profissional (20261202002900). Rodar: node --test tests/db/inventory.test.cjs
const test = require('node:test'), assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path');
const { createDb, root } = require('./harness.cjs');

const OWNER = 'aaaaaaaa-0000-0000-0000-000000000001', OTHER = 'bbbbbbbb-0000-0000-0000-000000000002', PRO = 'cccccccc-0000-0000-0000-000000000003';
const SUPER = 'eeeeeeee-0000-0000-0000-000000000005';
const SALON = 'a0000000-0000-0000-0000-00000000000a', SALON_B = 'b0000000-0000-0000-0000-00000000000b', SALON_L = 'c0000000-0000-0000-0000-00000000000c';
const CLI = 'e0000000-0000-0000-0000-000000000001', COLOR = 'f1000000-0000-0000-0000-000000000001';
const APPT = 'f0000000-0000-0000-0000-000000000001', APPT_OPEN = 'f0000000-0000-0000-0000-000000000002';
const SHAMPOO = 'd1000000-0000-0000-0000-000000000001', TINTA = 'd1000000-0000-0000-0000-000000000002', PROD_B = 'd1000000-0000-0000-0000-00000000000b';

const PHONE_KEY = (() => { const s = fs.readFileSync(path.join(root, 'supabase/migrations/20261112000100_client_portal.sql'), 'utf8');
  const i = s.indexOf('CREATE OR REPLACE FUNCTION public.portal_phone_key'); return s.slice(i, s.indexOf('$$;', i) + 3); })();
const LEGACY = `
CREATE TYPE public.appointment_status AS ENUM ('pending','confirmed','completed','cancelled','no_show');
CREATE TABLE public.salons(id uuid PRIMARY KEY, owner_id uuid, name text, is_active boolean DEFAULT true, public_booking_enabled boolean DEFAULT true,
  timezone text DEFAULT 'America/Sao_Paulo', working_hours jsonb, working_days int[] DEFAULT ARRAY[0,1,2,3,4,5,6],
  opening_time time DEFAULT '09:00', closing_time time DEFAULT '18:00', lunch_break_config jsonb, created_at timestamptz DEFAULT now());
CREATE TABLE public.user_roles(id uuid DEFAULT gen_random_uuid(), user_id uuid, role text, salon_id uuid);
CREATE TABLE public.products(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), salon_id uuid NOT NULL, name text NOT NULL, price numeric NOT NULL DEFAULT 0,
  stock int DEFAULT 0, category text, is_active boolean DEFAULT true, created_at timestamptz DEFAULT now());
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
INSERT INTO public.salons(id, owner_id, name) VALUES ('${SALON}', '${OWNER}', 'Studio Bela'), ('${SALON_B}', '${OTHER}', 'Outro'), ('${SALON_L}', '${OTHER}', 'Legado');
INSERT INTO public.user_roles(user_id, role, salon_id) VALUES ('${PRO}', 'professional', '${SALON}');
INSERT INTO public.clients(id, salon_id, name) VALUES ('${CLI}', '${SALON}', 'Maria');
INSERT INTO public.services(id, salon_id, name, price, duration_minutes) VALUES ('${COLOR}', '${SALON}', 'Coloração', 200, 120);
INSERT INTO public.appointments(id, salon_id, client_id, service_id, date, start_time, end_time, status) VALUES
  ('${APPT}', '${SALON}', '${CLI}', '${COLOR}', '2026-12-01', '10:00', '12:00', 'completed'),
  ('${APPT_OPEN}', '${SALON}', '${CLI}', '${COLOR}', '2026-12-20', '10:00', '12:00', 'confirmed');
INSERT INTO public.products(id, salon_id, name, price, stock) VALUES ('${SHAMPOO}', '${SALON}', 'Shampoo', 59.9, 3), ('${TINTA}', '${SALON}', 'Tinta 7.0', 0, 0),
  ('${PROD_B}', '${SALON_B}', 'Produto B', 10, 5);`;

const CHAIN = fs.readdirSync(path.join(root, 'supabase/migrations')).filter((f) => f >= '20261202000100' && f < '20261202009999' && f.endsWith('.sql')).sort();
async function setup({ grant = true } = {}) {
  const db = await createDb(LEGACY + PHONE_KEY);
  for (const [id, e] of [[OWNER, 'a@a.com'], [OTHER, 'b@b.com'], [PRO, 'p@a.com'], [SUPER, 'root@af.com']]) await db.addUser(id, e);
  await db.query(`INSERT INTO public.super_admins(email, user_id) VALUES ('root@af.com', $1)`, [SUPER]);
  await db.migrate('20261009000800_whatsapp_booking_domain.sql');
  for (const f of CHAIN) await db.migrate(f);
  if (grant) await db.as(SUPER, 'SELECT public.sa_set_tenant_module($1,$2,true,$3)', [SALON, 'estoque', 'piloto de estoque autorizado']);
  return db;
}
const one = (db, uid, sql, args = []) => db.as(uid, sql, args).then((r) => r.rows[0].r);
const stock = (db, id) => db.query('SELECT stock FROM public.products WHERE id=$1', [id]).then((r) => r.rows[0].stock);
const supplier = (db) => one(db, OWNER, 'SELECT public.inv_add_supplier($1,$2) r', [SALON, 'Distribuidora Bela']);
const po = (db, sup, items) => one(db, OWNER, 'SELECT public.inv_create_po($1,$2,$3::jsonb) r', [SALON, sup, JSON.stringify(items)]);
const poItems = (db, id) => db.query('SELECT id, product_id, quantity, received FROM public.inv_po_items WHERE po_id=$1 ORDER BY quantity', [id]).then((r) => r.rows);
const receive = (db, id, lines, key) => one(db, OWNER, 'SELECT public.inv_receive($1,$2,$3::jsonb,$4) r', [SALON, id, JSON.stringify(lines), key]);

test('opt-in: migration não liga estoque em ninguém; dono não liga sozinho; só a plataforma libera', async () => {
  const db = await setup({ grant: false });
  const mods = async (s) => (await db.query('SELECT public.tenant_active_modules($1) m', [s])).rows[0].m;
  assert.ok(!(await mods(SALON_L)).includes('estoque'), 'legado não ganha estoque');
  await one(db, OWNER, `SELECT public.provision_tenant($1,'salao_beleza','{}','{}','[]',false,'req-inv-00001') r`, [SALON]);
  assert.ok(!(await mods(SALON)).includes('estoque'), 'segmento sugere, mas não liga');
  assert.match(await db.rejects(OWNER, `SELECT public.set_tenant_module($1,'estoque',true)`, [SALON]), /module_requires_platform/);
  assert.match(await db.rejects(OWNER, 'SELECT public.inv_add_supplier($1,$2)', [SALON, 'X Ltda']), /module_disabled/);
  await db.as(SUPER, 'SELECT public.sa_set_tenant_module($1,$2,true,$3)', [SALON, 'estoque', 'piloto de estoque autorizado']);
  assert.ok((await mods(SALON)).includes('estoque'));
  const p = await one(db, OWNER, 'SELECT public.get_tenant_profile($1) r', [SALON]);
  assert.deepEqual(p.module_overrides.find((o) => o.key === 'estoque'), { key: 'estoque', enabled: true, grantedByPlatform: true });
});

test('pedido com vários itens: recebimento parcial e depois integral, lote e validade; repetição não duplica', async () => {
  const db = await setup();
  const sup = await supplier(db);
  const id = await po(db, sup, [{ product_id: SHAMPOO, quantity: 10, unit_cost_cents: 2500 }, { product_id: TINTA, quantity: 6, unit_cost_cents: 1800 }]);
  const [tinta, sh] = await poItems(db, id);
  const r1 = await receive(db, id, [{ item_id: sh.id, quantity: 4, lot: 'SH-01', expires_on: '2099-01-31' }], 'rcv-key-0001');
  assert.deepEqual([r1.status, Number(r1.remaining)], ['partial', 12]);
  assert.deepEqual(await receive(db, id, [{ item_id: sh.id, quantity: 4, lot: 'SH-01', expires_on: '2099-01-31' }], 'rcv-key-0001'), r1, 'mesma chave = mesmo resultado');
  assert.equal(await stock(db, SHAMPOO), 7, '3 + 4, uma vez só');
  assert.match(await db.rejects(OWNER, 'SELECT public.inv_receive($1,$2,$3::jsonb,$4)', [SALON, id, JSON.stringify([{ item_id: sh.id, quantity: 7 }]), 'rcv-key-0002']), /exceeds_ordered/);
  assert.match(await db.rejects(OWNER, 'SELECT public.inv_receive($1,$2,$3::jsonb,$4)', [SALON, id, JSON.stringify([{ item_id: tinta.id, quantity: 1, lot: 'T1', expires_on: '2000-01-01' }]), 'rcv-key-0003']), /lot_expired/);
  const r2 = await receive(db, id, [{ item_id: sh.id, quantity: 6, lot: 'SH-01', expires_on: '2099-01-31' }, { item_id: tinta.id, quantity: 6, lot: 'T-77', expires_on: '2099-06-30' }], 'rcv-key-0004');
  assert.equal(r2.status, 'received');
  assert.deepEqual([await stock(db, SHAMPOO), await stock(db, TINTA)], [13, 6]);
  const lot = (await db.query(`SELECT quantity FROM public.inv_lots WHERE code='SH-01'`)).rows[0];
  assert.equal(lot.quantity, 10);
  assert.equal(Number((await db.query('SELECT cost_cents FROM public.products WHERE id=$1', [TINTA])).rows[0].cost_cents), 1800);
  assert.match(await db.rejects(OWNER, 'SELECT public.inv_receive($1,$2,$3::jsonb,$4)', [SALON, id, JSON.stringify([{ item_id: sh.id, quantity: 1 }]), 'rcv-key-0005']), /po_locked/);
  assert.match(await db.rejects(OWNER, 'SELECT public.inv_adjust($1,$2,1,$3,NULL,$4)', [SALON, SHAMPOO, 'teste', 'rcv-key-0001']), /request_key_conflict/);
});

test('encerrar pedido: sem recebimento cancela; parcial encerra; exige motivo', async () => {
  const db = await setup();
  const sup = await supplier(db);
  const a = await po(db, sup, [{ product_id: SHAMPOO, quantity: 2, unit_cost_cents: 100 }]);
  assert.match(await db.rejects(OWNER, 'SELECT public.inv_close_po($1,$2,$3)', [SALON, a, 'x']), /reason_required/);
  assert.equal(await one(db, OWNER, 'SELECT public.inv_close_po($1,$2,$3) r', [SALON, a, 'Fornecedor sem estoque']), 'cancelled');
  const b = await po(db, sup, [{ product_id: SHAMPOO, quantity: 5, unit_cost_cents: 100 }]);
  const [it] = await poItems(db, b);
  await receive(db, b, [{ item_id: it.id, quantity: 2 }], 'rcv-close-001');
  assert.equal(await one(db, OWNER, 'SELECT public.inv_close_po($1,$2,$3) r', [SALON, b, 'Restante não virá']), 'closed');
  assert.equal(await stock(db, SHAMPOO), 5);
});

test('saídas: ajuste exige motivo e não deixa negativo; FEFO consome lote que vence antes; devolução rastreável', async () => {
  const db = await setup();
  const sup = await supplier(db);
  const id = await po(db, sup, [{ product_id: TINTA, quantity: 5, unit_cost_cents: 100 }, { product_id: TINTA, quantity: 4, unit_cost_cents: 100 }]);
  const [b4, a5] = await poItems(db, id);
  await receive(db, id, [{ item_id: a5.id, quantity: 5, lot: 'TARDE', expires_on: '2099-12-31' }, { item_id: b4.id, quantity: 4, lot: 'CEDO', expires_on: '2099-01-01' }], 'rcv-fefo-0001');
  assert.match(await db.rejects(OWNER, 'SELECT public.inv_adjust($1,$2,-1,$3,NULL,$4)', [SALON, TINTA, '', 'adj-key-0001']), /reason_required/);
  assert.match(await db.rejects(OWNER, 'SELECT public.inv_adjust($1,$2,-100,$3,NULL,$4)', [SALON, TINTA, 'Quebra', 'adj-key-0002']), /insufficient_stock/);
  const r = await one(db, OWNER, 'SELECT public.inv_adjust($1,$2,-6,$3,NULL,$4) r', [SALON, TINTA, 'Frascos danificados', 'adj-key-0003']);
  assert.equal(r.stock, 3);
  const lots = Object.fromEntries((await db.query('SELECT code, quantity FROM public.inv_lots WHERE product_id=$1', [TINTA])).rows.map((x) => [x.code, x.quantity]));
  assert.deepEqual(lots, { CEDO: 0, TARDE: 3 }, 'FEFO: o que vence antes sai primeiro');
  const again = await one(db, OWNER, 'SELECT public.inv_adjust($1,$2,-6,$3,NULL,$4) r', [SALON, TINTA, 'Frascos danificados', 'adj-key-0003']);
  assert.equal(again.stock, 3, 'repetição não baixa de novo');
  await one(db, OWNER, 'SELECT public.inv_return($1,$2,$3,1,$4,NULL,$5) r', [SALON, TINTA, 'to_supplier', 'Lote com defeito', 'ret-key-0001']);
  await one(db, OWNER, 'SELECT public.inv_return($1,$2,$3,2,$4,NULL,$5) r', [SALON, SHAMPOO, 'from_customer', 'Cliente devolveu lacrado', 'ret-key-0002']);
  assert.deepEqual([await stock(db, TINTA), await stock(db, SHAMPOO)], [2, 5]);
  const kinds = (await db.query('SELECT kind, reason, actor FROM public.inv_movements ORDER BY created_at')).rows;
  assert.ok(kinds.some((k) => k.kind === 'return_supplier' && k.reason === 'Lote com defeito' && k.actor === OWNER));
  assert.match(await db.query('DELETE FROM public.inv_movements').then(() => 'apagou', (e) => e.message), /history_immutable/);
});

test('inventário: contagem gera diferença com motivo; item novo de insumo não vai para a loja', async () => {
  const db = await setup();
  const luva = await one(db, OWNER, 'SELECT public.inv_upsert_item($1,NULL,$2,$3,$4,$5,$6) r', [SALON, 'Luva nitrílica', 'supply', 'par', 20, 90]);
  const row = (await db.query('SELECT is_active, stock, item_kind, unit, min_stock FROM public.products WHERE id=$1', [luva])).rows[0];
  assert.deepEqual([row.is_active, row.stock, row.item_kind, row.unit, row.min_stock], [false, 0, 'supply', 'par', 20]);
  assert.match(await db.rejects(OWNER, 'SELECT public.inv_upsert_item($1,NULL,$2,$3,$4,0)', [SALON, 'X', 'supply', 'litro']), /invalid_item/);
  const r = await one(db, OWNER, 'SELECT public.inv_count($1,$2::jsonb,$3,$4) r', [SALON, JSON.stringify([{ product_id: SHAMPOO, counted: 1 }, { product_id: luva, counted: 40 }]), 'Inventário de dezembro', 'cnt-key-0001']);
  assert.equal(r.changed, 2);
  assert.deepEqual([await stock(db, SHAMPOO), await stock(db, luva)], [1, 40]);
});

test('isolamento e papéis: outro salão, profissional e anônimo não usam; produto de outro salão recusado', async () => {
  const db = await setup();
  const sup = await supplier(db);
  assert.match(await db.rejects(OTHER, 'SELECT public.inv_add_supplier($1,$2)', [SALON, 'Invasor']), /forbidden/);
  assert.match(await db.rejects(PRO, 'SELECT public.inv_adjust($1,$2,1,$3,NULL,$4)', [SALON, SHAMPOO, 'Teste', 'pro-key-0001']), /forbidden/);
  assert.match(await db.rejects(null, 'SELECT public.inv_add_supplier($1,$2)', [SALON, 'Anon']), /permission denied/);
  assert.match(await db.rejects(OWNER, 'SELECT public.inv_create_po($1,$2,$3::jsonb)', [SALON, sup, JSON.stringify([{ product_id: PROD_B, quantity: 1, unit_cost_cents: 1 }])]), /product_not_found/);
  assert.equal((await db.as(OTHER, 'SELECT count(*)::int n FROM public.inv_suppliers')).rows[0].n, 0);
  assert.equal((await db.as(PRO, 'SELECT count(*)::int n FROM public.inv_suppliers')).rows[0].n, 0);
  assert.match(await db.rejects(OWNER, `INSERT INTO public.inv_movements(salon_id, product_id, kind, quantity, stock_after) VALUES ($1,$2,'adjustment',1,1)`, [SALON, SHAMPOO]), /permission denied/);
});

test('concorrência: duas baixas simultâneas do último item — uma passa, outra recusa, saldo nunca negativo', async () => {
  const db = await setup();
  await one(db, OWNER, 'SELECT public.inv_adjust($1,$2,-2,$3,NULL,$4) r', [SALON, SHAMPOO, 'Deixa 1 unidade', 'cc-key-00001']);
  const results = await Promise.allSettled([
    one(db, OWNER, 'SELECT public.inv_adjust($1,$2,-1,$3,NULL,$4) r', [SALON, SHAMPOO, 'Venda balcão', 'cc-key-00002']),
    one(db, OWNER, 'SELECT public.inv_adjust($1,$2,-1,$3,NULL,$4) r', [SALON, SHAMPOO, 'Venda balcão', 'cc-key-00003']),
  ]);
  assert.equal(results.filter((x) => x.status === 'fulfilled').length, 1);
  assert.match(results.find((x) => x.status === 'rejected').reason.message, /insufficient_stock/);
  assert.equal(await stock(db, SHAMPOO), 0);
});

test('ficha técnica e consumo: atendimento concluído baixa uma vez; não concluído recusa; reabrir não devolve', async () => {
  const db = await setup();
  await one(db, OWNER, 'SELECT public.inv_adjust($1,$2,10,$3,NULL,$4) r', [SALON, TINTA, 'Carga inicial', 'rec-key-0001']);
  assert.match(await db.rejects(OWNER, 'SELECT public.inv_consume($1,$2,$3)', [SALON, 'appointment', APPT]), /no_recipe/);
  assert.equal(await one(db, OWNER, 'SELECT public.inv_set_recipe($1,$2,$3::jsonb) r', [SALON, COLOR, JSON.stringify([{ product_id: TINTA, quantity: 2 }])]), 1);
  assert.match(await db.rejects(OWNER, 'SELECT public.inv_consume($1,$2,$3)', [SALON, 'appointment', APPT_OPEN]), /appointment_not_completed/);
  const r = await one(db, PRO, 'SELECT public.inv_consume($1,$2,$3) r', [SALON, 'appointment', APPT]);
  assert.equal(r.status, 'consumed');
  const again = await one(db, OWNER, 'SELECT public.inv_consume($1,$2,$3) r', [SALON, 'appointment', APPT]);
  assert.equal(again.status, 'already_consumed');
  assert.equal(await stock(db, TINTA), 8, 'baixou 2 uma vez só');
  await db.query(`UPDATE public.appointments SET status='confirmed' WHERE id=$1`, [APPT]);
  await db.query(`UPDATE public.appointments SET status='completed' WHERE id=$1`, [APPT]);
  assert.equal((await one(db, OWNER, 'SELECT public.inv_consume($1,$2,$3) r', [SALON, 'appointment', APPT])).status, 'already_consumed');
  assert.equal(await stock(db, TINTA), 8, 'reabrir e concluir de novo não baixa nem devolve');
  const rep = await one(db, OWNER, 'SELECT public.inv_usage_report($1,$2,$3) r', [SALON, '2000-01-01', '2099-12-31']);
  assert.equal(rep.rows.find((x) => x.product_id === TINTA).consumption, 2);
  assert.match(await db.rejects(OTHER, 'SELECT public.inv_consume($1,$2,$3)', [SALON, 'appointment', APPT]), /forbidden/);
});

test('ordem de serviço: produto e materiais da ficha baixam uma vez', async () => {
  const db = await setup();
  await one(db, OWNER, 'SELECT public.inv_adjust($1,$2,10,$3,NULL,$4) r', [SALON, TINTA, 'Carga', 'wo-key-00001']);
  await one(db, OWNER, 'SELECT public.inv_set_recipe($1,$2,$3::jsonb) r', [SALON, COLOR, JSON.stringify([{ product_id: TINTA, quantity: 3 }])]);
  const wo = await one(db, OWNER, 'SELECT public.wo_create($1,$2,$3,$4::jsonb) r', [SALON, CLI, 'Coloração com produto', JSON.stringify([
    { kind: 'service', service_id: COLOR, description: 'Coloração', quantity: 1, unit_cents: 20000 },
    { kind: 'product', product_id: SHAMPOO, description: 'Shampoo', quantity: 2, unit_cents: 5990 }])]);
  await one(db, OWNER, 'SELECT public.inv_consume($1,$2,$3) r', [SALON, 'work_order', wo]);
  await one(db, OWNER, 'SELECT public.inv_consume($1,$2,$3) r', [SALON, 'work_order', wo]);
  assert.deepEqual([await stock(db, TINTA), await stock(db, SHAMPOO)], [7, 1]);
});

test('compra → contas a pagar: valor do recebido, uma conta por pedido; cancelar libera', async () => {
  const db = await setup();
  await db.as(SUPER, 'SELECT public.sa_set_tenant_module($1,$2,true,$3)', [SALON, 'financeiro_completo', 'financeiro do piloto']);
  const sup = await supplier(db);
  const id = await po(db, sup, [{ product_id: SHAMPOO, quantity: 10, unit_cost_cents: 2500 }]);
  assert.match(await db.rejects(OWNER, 'SELECT public.inv_bill_po($1,$2)', [SALON, id]), /nothing_received/);
  const [it] = await poItems(db, id);
  await receive(db, id, [{ item_id: it.id, quantity: 4 }], 'bill-key-0001');
  const entry = await one(db, OWNER, 'SELECT public.inv_bill_po($1,$2,2) r', [SALON, id]);
  const e = (await db.query('SELECT kind, source, total_cents FROM public.fin_entries WHERE id=$1', [entry])).rows[0];
  assert.deepEqual([e.kind, e.source, Number(e.total_cents)], ['payable', 'purchase', 10000]);
  assert.match(await db.rejects(OWNER, 'SELECT public.inv_bill_po($1,$2)', [SALON, id]), /already_billed/);
  await one(db, OWNER, 'SELECT public.fin_cancel_entry($1,$2,$3) r', [SALON, entry, 'Nota errada']);
  assert.ok(await one(db, OWNER, 'SELECT public.inv_bill_po($1,$2) r', [SALON, id]));
  const ov = await one(db, OWNER, 'SELECT public.inv_overview($1) r', [SALON]);
  assert.equal(ov.orders[0].billed, true);
  assert.equal(ov.items.find((x) => x.id === SHAMPOO).stock, 7);
});
