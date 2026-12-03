// Reserva temporária de horário (20261202001300). Rodar: node --test tests/db/slot-holds.test.cjs
const test = require('node:test'), assert = require('node:assert/strict');
const { createDb } = require('./harness.cjs');

const OWNER = 'aaaaaaaa-0000-0000-0000-000000000001', OTHER = 'bbbbbbbb-0000-0000-0000-000000000002', PRO_USER = 'cccccccc-0000-0000-0000-000000000003';
const SALON = 'a0000000-0000-0000-0000-00000000000a', SALON_B = 'b0000000-0000-0000-0000-00000000000b';
const ANA = 'c0000000-0000-0000-0000-000000000001', BIA = 'c0000000-0000-0000-0000-000000000002';
const CORTE = 'd0000000-0000-0000-0000-000000000001', BARBA = 'd0000000-0000-0000-0000-000000000002';

const LEGACY = `
CREATE TYPE public.appointment_status AS ENUM ('pending','confirmed','completed','cancelled','no_show');
CREATE TABLE public.salons(id uuid PRIMARY KEY, owner_id uuid, name text, is_active boolean DEFAULT true, public_booking_enabled boolean DEFAULT true,
  timezone text DEFAULT 'America/Sao_Paulo', working_hours jsonb, working_days int[] DEFAULT ARRAY[0,1,2,3,4,5,6],
  opening_time time DEFAULT '09:00', closing_time time DEFAULT '18:00', lunch_break_config jsonb);
CREATE TABLE public.user_roles(id uuid DEFAULT gen_random_uuid(), user_id uuid, role text, salon_id uuid);
CREATE TABLE public.services(id uuid PRIMARY KEY, salon_id uuid, name text, description text, icon text, price numeric DEFAULT 0, duration_minutes int, is_active boolean DEFAULT true);
CREATE TABLE public.professionals(id uuid PRIMARY KEY, salon_id uuid, name text, is_active boolean DEFAULT true, working_days int[]);
CREATE TABLE public.professional_services(id uuid DEFAULT gen_random_uuid(), professional_id uuid, service_id uuid, custom_price numeric);
CREATE TABLE public.clients(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), salon_id uuid, name text, phone text, phone_normalized text, created_at timestamptz DEFAULT now());
CREATE TABLE public.whatsapp_webhook_events(id uuid PRIMARY KEY, salon_id uuid, sender_phone text, status text);
CREATE TABLE public.super_admins(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), email text NOT NULL, user_id uuid, created_at timestamptz DEFAULT now());
CREATE TABLE public.appointments(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), salon_id uuid NOT NULL REFERENCES public.salons(id), service_id uuid,
  professional_id uuid, client_id uuid, client_name text, client_phone text, client_email text, date date, start_time time, end_time time,
  status public.appointment_status DEFAULT 'pending', price numeric, discount numeric DEFAULT 0, final_price numeric, notes text,
  cancellation_token text DEFAULT md5(random()::text), updated_at timestamptz DEFAULT now());
CREATE TABLE public.waitlist(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), salon_id uuid NOT NULL, client_id uuid, client_name varchar(200), client_phone varchar(20),
  service_id uuid, professional_id uuid, preferred_date date, preferred_time_start time, preferred_time_end time, notes text,
  status varchar(50) DEFAULT 'waiting', priority int DEFAULT 0, notified_at timestamptz, scheduled_at timestamptz, created_at timestamptz DEFAULT now(), updated_at timestamptz DEFAULT now());
GRANT SELECT, INSERT, UPDATE ON public.appointments TO anon, authenticated;
GRANT SELECT ON public.salons, public.services, public.professionals TO anon, authenticated;
INSERT INTO public.salons(id, owner_id, name) VALUES ('${SALON}', '${OWNER}', 'Salão'), ('${SALON_B}', '${OTHER}', 'Outro');
INSERT INTO public.user_roles(user_id, role, salon_id) VALUES ('${PRO_USER}', 'professional', '${SALON}');
INSERT INTO public.professionals(id, salon_id, name) VALUES ('${ANA}', '${SALON}', 'Ana'), ('${BIA}', '${SALON}', 'Bia');
INSERT INTO public.services(id, salon_id, name, price, duration_minutes) VALUES ('${CORTE}', '${SALON}', 'Corte', 40, 30), ('${BARBA}', '${SALON}', 'Barba', 30, 30);`;

const DAY = new Date(Date.now() + 3 * 86400000).toISOString().slice(0, 10);
const KEY_A = 'web_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa', KEY_B = 'web_bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb';

async function setup({ enabled = true } = {}) {
  const db = await createDb(LEGACY);
  for (const [id, e] of [[OWNER, 'a@a.com'], [OTHER, 'b@b.com'], [PRO_USER, 'p@a.com']]) await db.addUser(id, e);
  for (const f of ['20261009000800_whatsapp_booking_domain.sql', '20261202000100_super_admin_by_table.sql', '20261202000200_multisegment_core.sql',
    '20261202000300_multisegment_seed.sql', '20261202000400_appointment_items.sql', '20261202000500_reschedule_preserves_duration.sql',
    '20261202000600_module_write_guard.sql', '20261202000700_resources.sql', '20261202000800_resources_multi_service.sql',
    '20261202000900_schedule_blocks.sql', '20261202001000_group_sessions.sql', '20261202001100_reception.sql',
    '20261202001200_waitlist_offers.sql', '20261202001300_slot_holds.sql']) await db.migrate(f);
  if (enabled) await db.as(OWNER, 'SELECT public.set_slot_hold($1,true)', [SALON]);
  return db;
}
const one = async (db, prof = ANA, svc = CORTE) => (await db.as(null, 'SELECT public.get_available_time_slots($1,$2,$3,$4) s', [SALON, prof, svc, DAY])).rows[0].s;
const multi = async (db, prof = ANA) => (await db.as(null, 'SELECT public.get_available_slots_multi($1,$2,$3,$4,$5) s', [SALON, prof, [CORTE, BARBA], null, DAY])).rows[0].s;
const hold = (db, key, { prof = ANA, services = [CORTE], start = '10:00' } = {}) =>
  db.as(null, 'SELECT public.hold_public_slot($1,$2,$3,$4,$5,$6,$7) r', [SALON, prof, services, null, DAY, start, key]).then((r) => r.rows[0].r);
const book = (db, key, { prof = ANA, services = [CORTE, BARBA], start = '10:00' } = {}) =>
  db.as(null, 'SELECT public.book_public_appointment($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) r',
    [SALON, prof, services, null, DAY, start, 'Maria Silva', '(11) 98888-0000', null, null, key]).then((r) => r.rows[0].r);
const holds = async (db) => (await db.query('SELECT count(*)::int n FROM public.slot_holds')).rows[0].n;

test('desligado (padrão): nada é segurado e a grade não muda', async () => {
  const db = await setup({ enabled: false });
  const before = await one(db);
  assert.deepEqual(await hold(db, KEY_A), { held: false, reason: 'disabled' });
  assert.deepEqual(await one(db), before);
  assert.equal(await holds(db), 0);
});

test('horário segurado some da grade dos outros (1 e vários serviços, profissional e "qualquer")', async () => {
  const db = await setup();
  const r = await hold(db, KEY_A, { services: [CORTE, BARBA] }); // 10:00–11:00
  assert.equal(r.held, true);
  assert.equal(r.professional_id, ANA);
  const s = await one(db);
  assert(!s.includes('10:00') && !s.includes('10:30'), 'faixa segurada fora');
  assert(s.includes('09:30') && s.includes('11:00'));
  assert(!(await multi(db)).includes('09:30'), '09:30–10:30 encosta na reserva');
  assert((await one(db, BIA)).includes('10:00'), 'outra profissional livre');
  const any = (await db.as(null, 'SELECT public.get_available_time_slots($1,NULL,$2,$3) s', [SALON, CORTE, DAY])).rows[0].s;
  assert(!any.includes('10:00'), 'grade "qualquer profissional" segue a regra legada (conflito com qualquer um)');
});

test('outra chave não consegue segurar nem reservar o horário; a mesma chave troca de horário', async () => {
  const db = await setup();
  await hold(db, KEY_A);
  assert.match(await db.rejects(null, 'SELECT public.hold_public_slot($1,$2,$3,$4,$5,$6,$7)', [SALON, ANA, [CORTE], null, DAY, '10:00', KEY_B]), /slot_unavailable/);
  assert.match(await db.rejects(null, 'SELECT public.book_public_appointment($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)',
    [SALON, ANA, [CORTE, BARBA], null, DAY, '09:30', 'Outro', '(11) 97777-0000', null, null, KEY_B]), /slot_unavailable/);
  await hold(db, KEY_A, { start: '14:00' });
  assert.equal(await holds(db), 1, 'uma reserva por chave');
  assert((await one(db)).includes('10:00'), '10:00 liberado ao trocar');
  assert(!(await one(db)).includes('14:00'));
});

test('reserva pública consome a própria reserva e grava; reenvio idempotente', async () => {
  const db = await setup();
  await hold(db, KEY_A, { services: [CORTE, BARBA] });
  const r = await book(db, KEY_A);
  assert.equal(r.duration, 60);
  assert.equal(await holds(db), 0);
  assert.equal((await book(db, KEY_A)).duplicate, true);
});

test('caminho antigo (insert anônimo de 1 serviço): precisa liberar antes; liberar é só da própria chave', async () => {
  const db = await setup();
  await hold(db, KEY_A);
  const insert = () => db.as(null, `INSERT INTO public.appointments(salon_id, service_id, professional_id, client_name, date, start_time, end_time, status)
    VALUES ($1,$2,$3,'Maria',$4,'10:00','10:30','pending')`, [SALON, CORTE, ANA, DAY]);
  await assert.rejects(insert(), /slot_unavailable/);
  assert.equal((await db.as(null, 'SELECT public.release_public_slot($1,$2) r', [SALON, KEY_B])).rows[0].r, false);
  assert.equal((await db.as(null, 'SELECT public.release_public_slot($1,$2) r', [SALON_B, KEY_A])).rows[0].r, false, 'outro salão não libera');
  assert.equal((await db.as(null, 'SELECT public.release_public_slot($1,$2) r', [SALON, KEY_A])).rows[0].r, true);
  await insert();
});

test('expiração: reserva vencida não bloqueia e é limpa na próxima reserva', async () => {
  const db = await setup();
  await hold(db, KEY_A);
  await db.query(`UPDATE public.slot_holds SET expires_at = now() - interval '1 second'`);
  assert((await one(db)).includes('10:00'));
  assert.equal((await hold(db, KEY_B)).held, true);
  assert.equal(await holds(db), 1);
});

test('equipe não é bloqueada pela reserva de cliente; anônimo não lê a tabela', async () => {
  const db = await setup();
  await hold(db, KEY_A);
  await db.as(OWNER, `INSERT INTO public.appointments(salon_id, service_id, professional_id, client_name, date, start_time, end_time, status)
    VALUES ($1,$2,$3,'Encaixe',$4,'10:00','10:30','confirmed')`, [SALON, CORTE, ANA, DAY]);
  for (const uid of [null, OWNER]) assert.match(await db.rejects(uid, 'SELECT * FROM public.slot_holds'), /permission denied/);
  assert.match(await db.rejects(null, 'SELECT public.book_public_appointment_base($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)',
    [SALON, ANA, [CORTE], null, DAY, '15:00', 'X', '(11) 90000-0000', null, null, KEY_B]), /permission denied/);
});

test('limite de 20 reservas ativas por salão, chave inválida e salão sem agendamento online', async () => {
  const db = await setup();
  for (let i = 0; i < 20; i++) {
    const t = 9 * 60 + 30 * Math.floor(i / 2); // 09:00 a 13:30, Ana e Bia no mesmo horário
    const start = `${String(Math.floor(t / 60)).padStart(2, '0')}:${String(t % 60).padStart(2, '0')}`;
    assert.equal((await hold(db, `web_${String(i).padStart(32, '0')}`, { prof: i % 2 ? BIA : ANA, start })).held, true);
  }
  assert.deepEqual(await hold(db, KEY_A, { start: '17:30', prof: BIA }), { held: false, reason: 'limit' });
  assert.match(await db.rejects(null, 'SELECT public.hold_public_slot($1,$2,$3,$4,$5,$6,$7)', [SALON, ANA, [CORTE], null, DAY, '10:00', 'curta']), /invalid_request_key/);
  await db.query('UPDATE public.salons SET public_booking_enabled=false WHERE id=$1', [SALON]);
  assert.match(await db.rejects(null, 'SELECT public.hold_public_slot($1,$2,$3,$4,$5,$6,$7)', [SALON, ANA, [CORTE], null, DAY, '10:00', KEY_B]), /booking_disabled/);
});

test('configuração: só o dono liga/desliga; desligar apaga as reservas', async () => {
  const db = await setup();
  await hold(db, KEY_A);
  for (const uid of [PRO_USER, OTHER, null]) assert.match(await db.rejects(uid, 'SELECT public.set_slot_hold($1,false)', [SALON]), /forbidden|permission denied/);
  assert.equal((await db.as(OWNER, 'SELECT public.set_slot_hold($1) r', [SALON])).rows[0].r, true);
  await db.as(OWNER, 'SELECT public.set_slot_hold($1,false)', [SALON]);
  assert.equal(await holds(db), 0);
});
