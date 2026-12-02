// Remarcação pelo link (migration 20261202000500) sobre agenda vigente + multi-serviço. Rodar: node --test tests/db/reschedule.test.cjs
const test = require('node:test'), assert = require('node:assert/strict');
const { createDb } = require('./harness.cjs');

const OWNER = 'aaaaaaaa-0000-0000-0000-000000000001', SALON = 'a0000000-0000-0000-0000-00000000000a';
const PRO = 'c0000000-0000-0000-0000-000000000001';
const CORTE = 'd0000000-0000-0000-0000-000000000001', BARBA = 'd0000000-0000-0000-0000-000000000002';
const LEGACY = `
CREATE TYPE public.appointment_status AS ENUM ('pending','confirmed','completed','cancelled','no_show');
CREATE TABLE public.salons(id uuid PRIMARY KEY, owner_id uuid, name text, is_active boolean DEFAULT true, public_booking_enabled boolean DEFAULT true,
  timezone text DEFAULT 'America/Sao_Paulo', working_hours jsonb, working_days int[] DEFAULT ARRAY[0,1,2,3,4,5,6],
  opening_time time DEFAULT '09:00', closing_time time DEFAULT '18:00', lunch_break_config jsonb);
CREATE TABLE public.user_roles(id uuid DEFAULT gen_random_uuid(), user_id uuid, role text, salon_id uuid);
CREATE TABLE public.services(id uuid PRIMARY KEY, salon_id uuid, name text, description text, icon text, price numeric DEFAULT 0, duration_minutes int, is_active boolean DEFAULT true);
CREATE TABLE public.super_admins(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), email text NOT NULL, user_id uuid, created_at timestamptz DEFAULT now());
CREATE TABLE public.professionals(id uuid PRIMARY KEY, salon_id uuid, name text, is_active boolean DEFAULT true, working_days int[]);
CREATE TABLE public.professional_services(id uuid DEFAULT gen_random_uuid(), professional_id uuid, service_id uuid, custom_price numeric);
CREATE TABLE public.clients(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), salon_id uuid, phone_normalized text, created_at timestamptz DEFAULT now());
CREATE TABLE public.whatsapp_webhook_events(id uuid PRIMARY KEY, salon_id uuid, sender_phone text, status text);
CREATE TABLE public.notifications(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), salon_id uuid, appointment_id uuid, type text, channel text, title text, message text, status text);
CREATE TABLE public.appointments(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), salon_id uuid NOT NULL REFERENCES public.salons(id), service_id uuid,
  professional_id uuid, client_id uuid, client_name text, client_phone text, client_email text, date date, start_time time, end_time time,
  status public.appointment_status DEFAULT 'pending', price numeric, discount numeric DEFAULT 0, final_price numeric, notes text,
  can_be_modified boolean DEFAULT true, modified_at timestamptz, cancellation_token text DEFAULT md5(random()::text), updated_at timestamptz DEFAULT now());
GRANT SELECT, INSERT ON public.appointments TO anon, authenticated;
GRANT SELECT ON public.salons, public.services, public.professionals TO anon, authenticated;
INSERT INTO public.salons(id, owner_id, name) VALUES ('${SALON}', '${OWNER}', 'Barbearia');
INSERT INTO public.professionals(id, salon_id, name) VALUES ('${PRO}', '${SALON}', 'Ana');
INSERT INTO public.services(id, salon_id, name, price, duration_minutes) VALUES ('${CORTE}', '${SALON}', 'Corte', 40, 30), ('${BARBA}', '${SALON}', 'Barba', 30, 30);`;

const day = (n) => new Date(Date.now() + n * 86400000).toISOString().slice(0, 10);
async function setup() {
  const db = await createDb(LEGACY);
  await db.addUser(OWNER, 'a@a.com');
  for (const f of ['20261009000800_whatsapp_booking_domain.sql', '20261202000400_appointment_items.sql', '20261202000500_reschedule_preserves_duration.sql',
    '20261202000100_super_admin_by_table.sql', '20261202000200_multisegment_core.sql', '20261202000300_multisegment_seed.sql', '20261202000700_resources.sql', '20261202000800_resources_multi_service.sql', '20261202000900_schedule_blocks.sql']) await db.migrate(f);
  return db;
}
const bookMulti = async (db, date, start, key) => (await db.as(null, 'SELECT public.book_public_appointment($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) r',
  [SALON, PRO, [CORTE, BARBA], null, date, start, 'Maria Silva', '(11) 98888-0000', null, null, key])).rows[0].r;
const resched = async (db, token, date, time) => (await db.as(null, 'SELECT public.reschedule_appointment_by_token($1,$2,$3) r', [token, date, time])).rows[0].r;

test('remarcação de agendamento com 2 serviços preserva os 60 min', async () => {
  const db = await setup();
  const r = await bookMulti(db, day(5), '10:00', 'chave-remarcacao-0001');
  const out = await resched(db, r.cancellation_token, day(6), '14:00');
  assert.equal(out.success, true, JSON.stringify(out));
  const a = (await db.query('SELECT date::text d, start_time::text s, end_time::text e FROM public.appointments WHERE id=$1', [r.id])).rows[0];
  assert.deepEqual(a, { d: day(6), s: '14:00:00', e: '15:00:00' });
});

test('grade por token usa a duração somada e exclui o próprio horário', async () => {
  const db = await setup();
  const r = await bookMulti(db, day(5), '10:00', 'chave-remarcacao-0002');
  const slots = (await db.as(null, 'SELECT public.reschedule_slots_by_token($1,$2) s', [r.cancellation_token, day(5)])).rows[0].s;
  assert(slots.includes('10:00') && slots.includes('09:30'), 'o próprio horário não bloqueia');
  assert.equal(slots.at(-1), '17:00');
});

test('horário ocupado por outro cliente: recusa sem alterar o agendamento', async () => {
  const db = await setup();
  const mine = await bookMulti(db, day(5), '10:00', 'chave-remarcacao-0003');
  await bookMulti(db, day(5), '14:00', 'chave-remarcacao-0004');
  const out = await resched(db, mine.cancellation_token, day(5), '13:30');
  assert.equal(out.success, false);
  const a = (await db.query('SELECT start_time::text s FROM public.appointments WHERE id=$1', [mine.id])).rows[0];
  assert.equal(a.s, '10:00:00');
});

test('menos de 24 h ou token inválido: recusa', async () => {
  const db = await setup();
  const r = await bookMulti(db, day(5), '10:00', 'chave-remarcacao-0005');
  // Preparação: move o horário para daqui a ~2 h (dentro das 24 h). Trigger desligado só aqui: é fixture, não regra.
  await db.exec('ALTER TABLE public.appointments DISABLE TRIGGER whatsapp_validate_appointment');
  await db.query(`UPDATE public.appointments SET date = ((now() AT TIME ZONE 'America/Sao_Paulo') + interval '2 hours')::date,
    start_time = ((now() AT TIME ZONE 'America/Sao_Paulo') + interval '2 hours')::time(0),
    end_time = ((now() AT TIME ZONE 'America/Sao_Paulo') + interval '2 hours')::time(0) + interval '60 minutes' WHERE id=$1`, [r.id]);
  await db.exec('ALTER TABLE public.appointments ENABLE TRIGGER whatsapp_validate_appointment');
  assert.equal((await resched(db, r.cancellation_token, day(6), '14:00')).success, false);
  assert.equal((await resched(db, 'token-que-nao-existe', day(6), '14:00')).success, false);
  assert.deepEqual([...(await db.as(null, 'SELECT public.reschedule_slots_by_token($1,$2) s', ['curto', day(6)])).rows[0].s], []);
});

test('agendamento antigo (1 serviço, sem itens) continua remarcável pela grade de sempre', async () => {
  const db = await setup();
  const id = (await db.query(`INSERT INTO public.appointments(salon_id,service_id,professional_id,date,start_time,end_time,status,cancellation_token)
    VALUES ($1,$2,$3,$4,'09:00','09:30','confirmed','token-antigo-0000000001') RETURNING id`, [SALON, CORTE, PRO, day(5)])).rows[0].id;
  const out = await resched(db, 'token-antigo-0000000001', day(7), '11:30');
  assert.equal(out.success, true, JSON.stringify(out));
  const a = (await db.query('SELECT end_time::text e FROM public.appointments WHERE id=$1', [id])).rows[0];
  assert.equal(a.e, '12:00:00');
  assert.equal((await db.query(`SELECT count(*)::int n FROM public.notifications WHERE type='appointment_rescheduled'`)).rows[0].n, 1);
});
