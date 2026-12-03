// Recepção e check-in (20261202001100). Rodar: node --test tests/db/reception.test.cjs
const test = require('node:test'), assert = require('node:assert/strict');
const { createDb } = require('./harness.cjs');

const OWNER = 'aaaaaaaa-0000-0000-0000-000000000001', OTHER = 'bbbbbbbb-0000-0000-0000-000000000002', PRO_USER = 'cccccccc-0000-0000-0000-000000000003';
const CLIENT_USER = 'dddddddd-0000-0000-0000-000000000004';
const SALON = 'a0000000-0000-0000-0000-00000000000a', SALON_B = 'b0000000-0000-0000-0000-00000000000b';
const ANA = 'c0000000-0000-0000-0000-000000000001', SERV = 'd0000000-0000-0000-0000-000000000001';

const LEGACY = `
CREATE TYPE public.appointment_status AS ENUM ('pending','confirmed','completed','cancelled','no_show');
CREATE TABLE public.salons(id uuid PRIMARY KEY, owner_id uuid, name text, is_active boolean DEFAULT true, public_booking_enabled boolean DEFAULT true,
  timezone text DEFAULT 'America/Sao_Paulo', working_hours jsonb, working_days int[] DEFAULT ARRAY[0,1,2,3,4,5,6],
  opening_time time DEFAULT '00:00', closing_time time DEFAULT '23:59', lunch_break_config jsonb);
CREATE TABLE public.user_roles(id uuid DEFAULT gen_random_uuid(), user_id uuid, role text, salon_id uuid);
CREATE TABLE public.services(id uuid PRIMARY KEY, salon_id uuid, name text, description text, icon text, price numeric DEFAULT 0, duration_minutes int, is_active boolean DEFAULT true);
CREATE TABLE public.professionals(id uuid PRIMARY KEY, salon_id uuid, name text, is_active boolean DEFAULT true, working_days int[]);
CREATE TABLE public.professional_services(id uuid DEFAULT gen_random_uuid(), professional_id uuid, service_id uuid, custom_price numeric);
CREATE TABLE public.clients(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), salon_id uuid, name text, phone_normalized text, created_at timestamptz DEFAULT now());
CREATE TABLE public.whatsapp_webhook_events(id uuid PRIMARY KEY, salon_id uuid, sender_phone text, status text);
CREATE TABLE public.super_admins(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), email text NOT NULL, user_id uuid, created_at timestamptz DEFAULT now());
CREATE TABLE public.appointments(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), salon_id uuid NOT NULL REFERENCES public.salons(id), service_id uuid,
  professional_id uuid, client_id uuid, client_name text, client_phone text, client_email text, date date, start_time time, end_time time,
  status public.appointment_status DEFAULT 'pending', price numeric, discount numeric DEFAULT 0, final_price numeric, notes text,
  cancellation_token text DEFAULT md5(random()::text), updated_at timestamptz DEFAULT now());
GRANT SELECT, INSERT, UPDATE ON public.appointments TO anon, authenticated;
GRANT SELECT ON public.salons, public.services, public.professionals, public.clients TO authenticated;
INSERT INTO public.salons(id, owner_id, name) VALUES ('${SALON}', '${OWNER}', 'Clínica'), ('${SALON_B}', '${OTHER}', 'Outro');
INSERT INTO public.user_roles(user_id, role, salon_id) VALUES ('${PRO_USER}', 'professional', '${SALON}'), ('${CLIENT_USER}', 'client', '${SALON}');
INSERT INTO public.professionals(id, salon_id, name) VALUES ('${ANA}', '${SALON}', 'Ana');
INSERT INTO public.services(id, salon_id, name, duration_minutes) VALUES ('${SERV}', '${SALON}', 'Consulta', 30);`;

async function setup() {
  const db = await createDb(LEGACY);
  for (const [id, e] of [[OWNER, 'a@a.com'], [OTHER, 'b@b.com'], [PRO_USER, 'p@a.com'], [CLIENT_USER, 'c@a.com']]) await db.addUser(id, e);
  for (const f of ['20261009000800_whatsapp_booking_domain.sql', '20261202000100_super_admin_by_table.sql', '20261202000200_multisegment_core.sql',
    '20261202000300_multisegment_seed.sql', '20261202000400_appointment_items.sql', '20261202000500_reschedule_preserves_duration.sql',
    '20261202000600_module_write_guard.sql', '20261202000700_resources.sql', '20261202000800_resources_multi_service.sql',
    '20261202000900_schedule_blocks.sql', '20261202001000_group_sessions.sql', '20261202001100_reception.sql']) await db.migrate(f);
  return db;
}
// Agendamento de HOJE no fuso do salão (equipe pode encaixar fora da grade).
async function todayAppt(db, name = 'Maria Aparecida Souza', start = '10:00', status = 'confirmed') {
  return (await db.as(OWNER, `INSERT INTO public.appointments(salon_id, service_id, professional_id, client_name, date, start_time, end_time, status)
    VALUES ($1,$2,$3,$4,(now() AT TIME ZONE 'America/Sao_Paulo')::date,$5,$5::time + interval '30 minutes',$6) RETURNING id`,
    [SALON, SERV, ANA, name, start, status])).rows[0].id;
}
const advance = (db, uid, appt, stage) => db.as(uid, 'SELECT public.advance_reception($1,$2,$3) r', [SALON, appt, stage]).then(r => r.rows[0].r);
const status = async (db, appt) => (await db.query('SELECT status::text s FROM public.appointments WHERE id=$1', [appt])).rows[0].s;

test('fluxo completo: chegou → aguardando → em atendimento → aguardando pagamento → finalizado (status legado = completed)', async () => {
  const db = await setup();
  const a = await todayAppt(db);
  for (const s of ['arrived', 'waiting', 'in_service', 'awaiting_payment', 'done']) assert.equal(await advance(db, OWNER, a, s), s);
  assert.equal(await status(db, a), 'completed');
  const c = (await db.query('SELECT arrived_at IS NOT NULL a, service_started_at IS NOT NULL s, finished_at IS NOT NULL f FROM public.appointment_checkins WHERE appointment_id=$1', [a])).rows[0];
  assert.deepEqual(c, { a: true, s: true, f: true });
  assert.equal((await db.query('SELECT count(*)::int n FROM public.appointment_checkin_events WHERE appointment_id=$1', [a])).rows[0].n, 5);
});

test('check-in de pendente confirma; falta marca no_show; clique duplo é idempotente', async () => {
  const db = await setup();
  const a = await todayAppt(db, 'João', '11:00', 'pending');
  await advance(db, OWNER, a, 'arrived');
  await advance(db, OWNER, a, 'arrived');
  assert.equal(await status(db, a), 'confirmed');
  assert.equal((await db.query('SELECT count(*)::int n FROM public.appointment_checkin_events WHERE appointment_id=$1', [a])).rows[0].n, 1);
  const b = await todayAppt(db, 'Pedro', '12:00');
  await advance(db, OWNER, b, 'no_show');
  assert.equal(await status(db, b), 'no_show');
});

test('transições inválidas e agendamento de outro dia/cancelado são recusados', async () => {
  const db = await setup();
  const a = await todayAppt(db);
  assert.match(await db.rejects(OWNER, 'SELECT public.advance_reception($1,$2,$3)', [SALON, a, 'done']), /invalid_transition/);
  assert.match(await db.rejects(OWNER, 'SELECT public.advance_reception($1,$2,$3)', [SALON, a, 'qualquer']), /invalid_transition/);
  const futuro = (await db.as(OWNER, `INSERT INTO public.appointments(salon_id, service_id, professional_id, client_name, date, start_time, end_time, status)
    VALUES ($1,$2,$3,'X',(now() AT TIME ZONE 'America/Sao_Paulo')::date + 3,'10:00','10:30','confirmed') RETURNING id`, [SALON, SERV, ANA])).rows[0].id;
  assert.match(await db.rejects(OWNER, 'SELECT public.advance_reception($1,$2,$3)', [SALON, futuro, 'arrived']), /not_today/);
  const c = await todayAppt(db, 'Cancelada', '13:00', 'cancelled');
  assert.match(await db.rejects(OWNER, 'SELECT public.advance_reception($1,$2,$3)', [SALON, c, 'arrived']), /appointment_not_active/);
});

test('fila do dia: ordem por etapa e tempo de espera; painel de chamada só com iniciais', async () => {
  const db = await setup();
  const a = await todayAppt(db, 'Maria Aparecida Souza', '09:00');
  const b = await todayAppt(db, 'Bruno Lima', '09:30');
  await todayAppt(db, 'Carla Dias', '10:00');
  await advance(db, OWNER, b, 'arrived');
  await advance(db, OWNER, a, 'arrived'); await advance(db, OWNER, a, 'in_service');
  const q = (await db.as(OWNER, 'SELECT * FROM public.reception_queue($1)', [SALON])).rows;
  assert.deepEqual(q.map(r => r.client_name), ['Maria Aparecida Souza', 'Bruno Lima', 'Carla Dias']);
  assert.equal(q[1].wait_minutes, 0);
  const board = (await db.as(OWNER, 'SELECT * FROM public.reception_call_board($1)', [SALON])).rows;
  assert.deepEqual(board.map(r => r.label).sort(), ['B. L.', 'M. A.']);
  assert(!JSON.stringify(board).includes('Souza') && !JSON.stringify(board).includes('Consulta'), 'sem nome completo nem serviço no painel público');
});

test('permissões: profissional opera; cliente, outro dono e anônimo não; ninguém grava direto na tabela', async () => {
  const db = await setup();
  const a = await todayAppt(db);
  assert.equal(await advance(db, PRO_USER, a, 'arrived'), 'arrived');
  for (const u of [CLIENT_USER, OTHER]) assert.match(await db.rejects(u, 'SELECT public.advance_reception($1,$2,$3)', [SALON, a, 'waiting']), /forbidden/);
  assert.match(await db.rejects(null, 'SELECT public.advance_reception($1,$2,$3)', [SALON, a, 'waiting']), /permission denied/);
  assert.match(await db.rejects(OTHER, 'SELECT * FROM public.reception_queue($1)', [SALON]), /forbidden/);
  assert.equal((await db.as(OTHER, 'SELECT count(*)::int n FROM public.appointment_checkins')).rows[0].n, 0);
  assert.match(await db.rejects(OWNER, `INSERT INTO public.appointment_checkins(appointment_id, salon_id, stage) VALUES ($1,$2,'done')`, [a, SALON]), /permission denied/);
});

test('módulo recepção desligado: operação recusada no servidor', async () => {
  const db = await setup();
  const a = await todayAppt(db);
  await db.as(OWNER, 'SELECT public.provision_tenant($1,$2,$3,$4,$5,$6,$7)', [SALON, 'clinica_medica', [], {}, '[{"key":"recepcao","enabled":false}]', false, 'req-sem-recepcao']);
  assert.match(await db.rejects(OWNER, 'SELECT public.advance_reception($1,$2,$3)', [SALON, a, 'arrived']), /module_disabled/);
});
