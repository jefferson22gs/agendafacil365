// Agenda com vários serviços (migration 20261202000400) sobre a RPC/trigger vigentes (20261009000800), em Postgres real.
// Rodar: node --test tests/db/appointment-items.test.cjs
const test = require('node:test'), assert = require('node:assert/strict');
const { createDb } = require('./harness.cjs');

const OWNER = 'aaaaaaaa-0000-0000-0000-000000000001', OTHER = 'bbbbbbbb-0000-0000-0000-000000000002';
const SALON = 'a0000000-0000-0000-0000-00000000000a', SALON_B = 'b0000000-0000-0000-0000-00000000000b';
const PRO = 'c0000000-0000-0000-0000-000000000001', PRO2 = 'c0000000-0000-0000-0000-000000000002', PRO_B = 'c0000000-0000-0000-0000-00000000000b';
const CORTE = 'd0000000-0000-0000-0000-000000000001', BARBA = 'd0000000-0000-0000-0000-000000000002', OUTRO = 'd0000000-0000-0000-0000-00000000000b';

// Tabelas legadas mínimas com as colunas usadas pelas funções e pelo trigger vigente.
const LEGACY = `
CREATE TYPE public.appointment_status AS ENUM ('pending','confirmed','completed','cancelled','no_show');
CREATE TABLE public.salons(id uuid PRIMARY KEY, owner_id uuid, name text, is_active boolean DEFAULT true, public_booking_enabled boolean DEFAULT true,
  timezone text DEFAULT 'America/Sao_Paulo', working_hours jsonb, working_days int[] DEFAULT ARRAY[0,1,2,3,4,5,6],
  opening_time time DEFAULT '09:00', closing_time time DEFAULT '18:00', lunch_break_config jsonb);
CREATE TABLE public.user_roles(id uuid DEFAULT gen_random_uuid(), user_id uuid, role text, salon_id uuid);
CREATE TABLE public.services(id uuid PRIMARY KEY, salon_id uuid REFERENCES public.salons(id), name text, description text, icon text, price numeric DEFAULT 0, duration_minutes int, is_active boolean DEFAULT true);
CREATE TABLE public.super_admins(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), email text NOT NULL, user_id uuid, created_at timestamptz DEFAULT now());
CREATE TABLE public.professionals(id uuid PRIMARY KEY, salon_id uuid REFERENCES public.salons(id), name text, is_active boolean DEFAULT true, working_days int[]);
CREATE TABLE public.professional_services(id uuid DEFAULT gen_random_uuid(), professional_id uuid, service_id uuid, custom_price numeric, custom_duration int);
CREATE TABLE public.clients(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), salon_id uuid, phone_normalized text, created_at timestamptz DEFAULT now());
CREATE TABLE public.whatsapp_webhook_events(id uuid PRIMARY KEY, salon_id uuid, sender_phone text, status text);
CREATE TABLE public.appointments(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), salon_id uuid NOT NULL REFERENCES public.salons(id), service_id uuid,
  professional_id uuid, client_id uuid, client_name text, client_phone text, client_email text, date date, start_time time, end_time time,
  status public.appointment_status DEFAULT 'pending', price numeric, discount numeric DEFAULT 0, final_price numeric, notes text,
  cancellation_token text DEFAULT md5(random()::text), updated_at timestamptz DEFAULT now());
GRANT SELECT, INSERT ON public.appointments TO anon, authenticated;
GRANT SELECT ON public.salons, public.services, public.professionals TO anon, authenticated;
INSERT INTO public.salons(id, owner_id, name) VALUES ('${SALON}', '${OWNER}', 'Barbearia A'), ('${SALON_B}', '${OTHER}', 'Salão B');
INSERT INTO public.professionals(id, salon_id, name) VALUES ('${PRO}', '${SALON}', 'Ana'), ('${PRO2}', '${SALON}', 'Bruno'), ('${PRO_B}', '${SALON_B}', 'Carla');
INSERT INTO public.services(id, salon_id, name, price, duration_minutes) VALUES
  ('${CORTE}', '${SALON}', 'Corte', 40, 30), ('${BARBA}', '${SALON}', 'Barba', 30, 30), ('${OUTRO}', '${SALON_B}', 'Escova', 50, 45);
INSERT INTO public.professional_services(professional_id, service_id, custom_price) VALUES ('${PRO2}', '${CORTE}', 55);`;

const DAY = new Date(Date.now() + 3 * 86400000).toISOString().slice(0, 10);
async function setup() {
  const db = await createDb(LEGACY);
  await db.addUser(OWNER, 'a@a.com'); await db.addUser(OTHER, 'b@b.com');
  await db.migrate('20261009000800_whatsapp_booking_domain.sql');
  await db.migrate('20261202000400_appointment_items.sql');
  // ordem real de produção: recursos depois dos itens (o envelope da grade multi não pode mudar o comportamento sem recursos)
  for (const m of ['20261202000100_super_admin_by_table.sql','20261202000200_multisegment_core.sql','20261202000300_multisegment_seed.sql','20261202000700_resources.sql','20261202000800_resources_multi_service.sql', '20261202000900_schedule_blocks.sql']) await db.migrate(m);
  return db;
}
const slotsMulti = async (db, uid, prof, services, qty = null) =>
  (await db.as(uid, 'SELECT public.get_available_slots_multi($1,$2,$3,$4,$5) s', [SALON, prof, services, qty, DAY])).rows[0].s;
const book = (db, uid, { prof = PRO, services = [CORTE, BARBA], qty = null, start = '10:00', key = 'chave-de-pedido-0001' } = {}) =>
  db.as(uid, 'SELECT public.book_public_appointment($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) r',
    [SALON, prof, services, qty, DAY, start, 'Maria Silva', '(11) 98888-0000', null, null, key]).then(r => r.rows[0].r);

test('grade multi: duração somada (60 min) e passo de 30 min', async () => {
  const db = await setup();
  const multi = await slotsMulti(db, null, PRO, [CORTE, BARBA]);
  assert.equal(multi[0], '09:00');
  assert.equal(multi.at(-1), '17:00', 'último início cabe 60 min antes das 18:00');
  assert(multi.includes('09:30'));
  const single = (await db.as(null, 'SELECT public.get_available_time_slots($1,$2,$3,$4) s', [SALON, PRO, CORTE, DAY])).rows[0].s;
  assert.equal(single.at(-1), '17:30', 'grade de um serviço inalterada');
});

test('grade multi: serviço de outro salão, inativo ou quantidade inválida = sem horários', async () => {
  const db = await setup();
  assert.deepEqual(await slotsMulti(db, null, PRO, [CORTE, OUTRO]), []);
  assert.deepEqual(await slotsMulti(db, null, PRO, [CORTE], [11]), []);
  await db.query(`UPDATE public.services SET is_active=false WHERE id=$1`, [BARBA]);
  assert.deepEqual(await slotsMulti(db, null, PRO, [CORTE, BARBA]), []);
});

test('reserva pública multi: grava agendamento com fim somado, preço do servidor e itens', async () => {
  const db = await setup();
  const r = await book(db, null);
  assert.equal(r.duration, 60);
  assert.equal(Number(r.price), 70);
  const a = (await db.query('SELECT start_time::text s, end_time::text e, service_id, final_price::float p FROM public.appointments WHERE id=$1', [r.id])).rows[0];
  assert.deepEqual({ s: a.s, e: a.e, p: a.p }, { s: '10:00:00', e: '11:00:00', p: 70 });
  assert.equal(a.service_id, CORTE);
  const items = (await db.query('SELECT position, service_id, duration_minutes FROM public.appointment_items WHERE appointment_id=$1 ORDER BY position', [r.id])).rows;
  assert.deepEqual(items.map(i => i.service_id), [CORTE, BARBA]);
  // horário ocupado sai da grade dos dois serviços
  assert(!(await slotsMulti(db, null, PRO, [CORTE, BARBA])).includes('10:00'));
  assert(!(await slotsMulti(db, null, PRO, [CORTE, BARBA])).includes('10:30'));
});

test('reserva pública: preço personalizado do profissional; "qualquer profissional" escolhe um livre', async () => {
  const db = await setup();
  await book(db, null, { key: 'chave-de-pedido-0002' });
  const r = await book(db, null, { prof: null, key: 'chave-de-pedido-0003' });
  assert.equal(r.professional_id, PRO2, 'Ana ocupada às 10:00; Bruno livre');
  assert.equal(Number(r.price), 85, 'corte com preço do Bruno (55) + barba (30)');
});

test('idempotente: mesma chave devolve o mesmo agendamento, sem duplicar', async () => {
  const db = await setup();
  const a = await book(db, null, { key: 'chave-repetida-00001' });
  const b = await book(db, null, { key: 'chave-repetida-00001' });
  assert.equal(b.id, a.id); assert.equal(b.duplicate, true);
  assert.equal((await db.query('SELECT count(*)::int n FROM public.appointments')).rows[0].n, 1);
});

test('conflito: segundo cliente no mesmo horário/profissional é recusado; nada parcial fica gravado', async () => {
  const db = await setup();
  await book(db, null, { key: 'chave-de-pedido-0004' });
  assert.match(await db.rejects(null, 'SELECT public.book_public_appointment($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)',
    [SALON, PRO, [BARBA], null, DAY, '10:30', 'João', '(11) 97777-0000', null, null, 'chave-de-pedido-0005']), /slot_unavailable/);
  assert.equal((await db.query('SELECT count(*)::int n FROM public.appointment_items')).rows[0].n, 2);
});

test('segurança: anônimo não insere fim arbitrário direto na tabela; itens invisíveis a outro salão', async () => {
  const db = await setup();
  // inserção direta com duração somada continua barrada para anônimo (só a RPC libera)
  assert.match(await db.rejects(null, `INSERT INTO public.appointments(salon_id,service_id,professional_id,date,start_time,end_time,status) VALUES ($1,$2,$3,$4,'10:00','11:00','pending')`,
    [SALON, CORTE, PRO, DAY]), /invalid_duration/);
  const r = await book(db, null, { key: 'chave-de-pedido-0006' });
  assert.equal((await db.as(OWNER, 'SELECT count(*)::int n FROM public.appointment_items WHERE appointment_id=$1', [r.id])).rows[0].n, 2);
  assert.equal((await db.as(OTHER, 'SELECT count(*)::int n FROM public.appointment_items')).rows[0].n, 0);
  assert.match(await db.rejects(null, 'SELECT * FROM public.appointment_items'), /permission denied/);
});

test('validação de entrada: chave, nome, telefone e agendamento desativado', async () => {
  const db = await setup();
  const call = (args) => db.rejects(null, 'SELECT public.book_public_appointment($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)', args);
  const base = [SALON, PRO, [CORTE], null, DAY, '09:00', 'Maria', '(11) 98888-0000', null, null, 'chave-de-pedido-0007'];
  assert.match(await call(base.map((v, i) => (i === 10 ? 'curta' : v))), /invalid_request_key/);
  assert.match(await call(base.map((v, i) => (i === 6 ? 'M' : v))), /invalid_client_name/);
  assert.match(await call(base.map((v, i) => (i === 7 ? 'abc' : v))), /invalid_client_phone/);
  await db.query('UPDATE public.salons SET public_booking_enabled=false WHERE id=$1', [SALON]);
  assert.match(await call(base), /booking_disabled/);
});

test('trigger: flag de reserva múltipla não vaza para a próxima inserção da transação', async () => {
  const db = await setup();
  await book(db, null, { key: 'chave-de-pedido-0008' });
  assert.equal((await db.query(`SELECT current_setting('agenda.multi_booking', true) v`)).rows[0].v || 'off', 'off');
});
