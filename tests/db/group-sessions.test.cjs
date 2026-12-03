// Turmas com vagas e recorrência semanal (20261202001000). Rodar: node --test tests/db/group-sessions.test.cjs
const test = require('node:test'), assert = require('node:assert/strict');
const { createDb } = require('./harness.cjs');

const OWNER = 'aaaaaaaa-0000-0000-0000-000000000001', OTHER = 'bbbbbbbb-0000-0000-0000-000000000002';
const SALON = 'a0000000-0000-0000-0000-00000000000a', SALON_B = 'b0000000-0000-0000-0000-00000000000b';
const ANA = 'c0000000-0000-0000-0000-000000000001', BIA = 'c0000000-0000-0000-0000-000000000002';
const AULA = 'd0000000-0000-0000-0000-000000000001', MAQUINA = 'd0000000-0000-0000-0000-000000000002';
const C1 = 'e0000000-0000-0000-0000-000000000001', C2 = 'e0000000-0000-0000-0000-000000000002', C3 = 'e0000000-0000-0000-0000-000000000003';
const CB = 'e0000000-0000-0000-0000-00000000000b';
const KEY = '11111111-2222-3333-4444-555555555555';

const LEGACY = `
CREATE TYPE public.appointment_status AS ENUM ('pending','confirmed','completed','cancelled','no_show');
CREATE TABLE public.salons(id uuid PRIMARY KEY, owner_id uuid, name text, is_active boolean DEFAULT true, public_booking_enabled boolean DEFAULT true,
  timezone text DEFAULT 'America/Sao_Paulo', working_hours jsonb, working_days int[] DEFAULT ARRAY[0,1,2,3,4,5,6],
  opening_time time DEFAULT '07:00', closing_time time DEFAULT '21:00', lunch_break_config jsonb);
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
GRANT SELECT ON public.salons, public.services, public.professionals TO anon;
INSERT INTO public.salons(id, owner_id, name) VALUES ('${SALON}', '${OWNER}', 'Studio Pilates'), ('${SALON_B}', '${OTHER}', 'Outro');
INSERT INTO public.professionals(id, salon_id, name) VALUES ('${ANA}', '${SALON}', 'Ana'), ('${BIA}', '${SALON}', 'Bia'), ('c0000000-0000-0000-0000-00000000000b', '${SALON_B}', 'Caio');
INSERT INTO public.services(id, salon_id, name, duration_minutes) VALUES ('${AULA}', '${SALON}', 'Pilates em grupo', 50), ('${MAQUINA}', '${SALON}', 'Reformer', 50);
INSERT INTO public.clients(id, salon_id, name) VALUES ('${C1}', '${SALON}', 'Aluna 1'), ('${C2}', '${SALON}', 'Aluna 2'), ('${C3}', '${SALON}', 'Aluna 3'), ('${CB}', '${SALON_B}', 'De outro salão');`;

const ymd = (d) => d.toISOString().slice(0, 10);
const FIRST = ymd(new Date(Date.now() + 2 * 86400000));
const plus = (n) => ymd(new Date(new Date(FIRST + 'T12:00:00Z').getTime() + n * 86400000));

async function setup() {
  const db = await createDb(LEGACY);
  await db.addUser(OWNER, 'a@a.com'); await db.addUser(OTHER, 'b@b.com');
  for (const f of ['20261009000800_whatsapp_booking_domain.sql', '20261202000100_super_admin_by_table.sql', '20261202000200_multisegment_core.sql',
    '20261202000300_multisegment_seed.sql', '20261202000400_appointment_items.sql', '20261202000500_reschedule_preserves_duration.sql',
    '20261202000600_module_write_guard.sql', '20261202000700_resources.sql', '20261202000800_resources_multi_service.sql',
    '20261202000900_schedule_blocks.sql', '20261202001000_group_sessions.sql']) await db.migrate(f);
  return db;
}
const series = (db, uid, { prof = ANA, service = AULA, first = FIRST, start = '17:50', weeks = 4, cap = 2, key = KEY } = {}) =>
  db.as(uid, 'SELECT public.create_group_series($1,$2,$3,$4,$5,$6,$7,$8) r', [SALON, prof, service, first, start, weeks, cap, key]).then(r => r.rows[0].r);
const sessions = async (db) => (await db.as(OWNER, 'SELECT * FROM public.list_group_sessions($1)', [SALON])).rows;
const enroll = (db, session, client) => db.as(OWNER, 'SELECT public.enroll_group_client($1,$2,$3) r', [SALON, session, client]).then(r => r.rows[0].r);
const slots = async (db, prof, date) => (await db.as(null, 'SELECT public.get_available_time_slots($1,$2,$3,$4) s', [SALON, prof, AULA, date])).rows[0].s;

test('série semanal: 4 ocorrências no mesmo dia da semana, idempotente por chave', async () => {
  const db = await setup();
  const id = await series(db, OWNER);
  assert.equal(await series(db, OWNER), id, 'mesma chave devolve a mesma série');
  const rows = await sessions(db);
  assert.deepEqual(rows.map(r => r.session_date.toISOString().slice(0, 10)), [FIRST, plus(7), plus(14), plus(21)]);
  assert(rows.every(r => r.capacity === 2 && r.enrolled === 0 && r.service_name === 'Pilates em grupo'));
});

test('turma ocupa o profissional em todos os canais: some da grade e bloqueia agendamento individual', async () => {
  const db = await setup();
  await series(db, OWNER, { weeks: 1 });
  const ana = await slots(db, ANA, FIRST), bia = await slots(db, BIA, FIRST);
  // grade de 50 min desde 07:00: ..., 17:00, 17:50, 18:40. Turma 17:50-18:40 tira só 17:50 da Ana.
  assert(bia.includes('17:00') && bia.includes('17:50') && bia.includes('18:40'), 'outra profissional segue com a grade completa: ' + bia.join(','));
  assert(ana.includes('17:00') && !ana.includes('17:50') && ana.includes('18:40'), 'só o horário da turma sai: ' + ana.join(','));
  // link público (anon) e equipe autenticada recusados
  assert.match(await db.rejects(null, `INSERT INTO public.appointments(salon_id, service_id, professional_id, date, start_time, end_time, status) VALUES ($1,$2,$3,$4,'17:50','18:40','pending')`,
    [SALON, AULA, ANA, FIRST]), /slot_group_session|slot_unavailable/);
  assert.match(await db.rejects(OWNER, `INSERT INTO public.appointments(salon_id, service_id, professional_id, date, start_time, end_time, status) VALUES ($1,$2,$3,$4,'18:20','18:50','confirmed')`,
    [SALON, AULA, ANA, FIRST]), /slot_group_session/);
});

test('conflito na criação: série inteira é desfeita (nada parcial)', async () => {
  const db = await setup();
  await db.as(OWNER, `INSERT INTO public.appointments(salon_id, service_id, professional_id, date, start_time, end_time, status) VALUES ($1,$2,$3,$4,'17:50','18:40','confirmed')`,
    [SALON, AULA, ANA, plus(14)]);
  assert.match(await db.rejects(OWNER, 'SELECT public.create_group_series($1,$2,$3,$4,$5,$6,$7,$8)', [SALON, ANA, AULA, FIRST, '17:50', 4, 2, KEY]), /series_conflict_appointment/);
  assert.equal((await db.query('SELECT count(*)::int n FROM public.group_sessions')).rows[0].n, 0);
  assert.equal((await db.query('SELECT count(*)::int n FROM public.group_series')).rows[0].n, 0);
  // bloqueio de férias também impede
  await db.as(OWNER, `INSERT INTO public.schedule_blocks(salon_id, professional_id, kind, start_date, end_date) VALUES ($1,$2,'ferias',$3,$3)`, [SALON, BIA, plus(7)]);
  assert.match(await db.rejects(OWNER, 'SELECT public.create_group_series($1,$2,$3,$4,$5,$6,$7,$8)', [SALON, BIA, AULA, FIRST, '17:50', 2, 2, KEY]), /series_conflict_block/);
});

test('vagas: lotação respeitada, inscrição repetida não duplica, aluno de outro salão recusado', async () => {
  const db = await setup();
  await series(db, OWNER, { weeks: 1, cap: 2 });
  const [s] = await sessions(db);
  assert.equal(await enroll(db, s.id, C1), true);
  assert.equal(await enroll(db, s.id, C1), false, 'segunda vez: já inscrito');
  assert.equal(await enroll(db, s.id, C2), true);
  assert.match(await db.rejects(OWNER, 'SELECT public.enroll_group_client($1,$2,$3)', [SALON, s.id, C3]), /session_full/);
  assert.match(await db.rejects(OWNER, 'SELECT public.enroll_group_client($1,$2,$3)', [SALON, s.id, CB]), /invalid_client/);
  assert.equal((await sessions(db))[0].enrolled, 2);
});

test('segurança: outro dono, anônimo e módulo desligado não operam turmas', async () => {
  const db = await setup();
  await series(db, OWNER, { weeks: 1 });
  const [s] = await sessions(db);
  assert.match(await db.rejects(OTHER, 'SELECT public.create_group_series($1,$2,$3,$4,$5,$6,$7,$8)', [SALON, ANA, AULA, FIRST, '08:00', 1, 2, '99999999-2222-3333-4444-555555555555']), /forbidden/);
  assert.match(await db.rejects(OTHER, 'SELECT public.enroll_group_client($1,$2,$3)', [SALON, s.id, C1]), /forbidden/);
  assert.match(await db.rejects(OTHER, 'SELECT * FROM public.list_group_sessions($1)', [SALON]), /forbidden/);
  assert.equal((await db.as(OTHER, 'SELECT count(*)::int n FROM public.group_sessions')).rows[0].n, 0);
  assert.match(await db.rejects(null, 'SELECT * FROM public.group_sessions'), /permission denied/);
  assert.match(await db.rejects(OWNER, `INSERT INTO public.group_sessions(salon_id, professional_id, service_id, session_date, start_time, end_time, capacity) VALUES ($1,$2,$3,$4,'08:00','09:00',5)`,
    [SALON, ANA, AULA, FIRST]), /permission denied/);
  await db.as(OWNER, 'SELECT public.provision_tenant($1,$2,$3,$4,$5,$6,$7)', [SALON, 'pilates', [], {}, '[{"key":"turmas","enabled":false}]', false, 'req-sem-turmas01']);
  assert.match(await db.rejects(OWNER, 'SELECT public.create_group_series($1,$2,$3,$4,$5,$6,$7,$8)', [SALON, ANA, AULA, FIRST, '08:00', 1, 2, '88888888-2222-3333-4444-555555555555']), /module_disabled/);
});

test('validações: passado, semanas e serviço que exige recurso (falha fechada)', async () => {
  const db = await setup();
  const k = (n) => `7777777${n}-2222-3333-4444-555555555555`;
  assert.match(await db.rejects(OWNER, 'SELECT public.create_group_series($1,$2,$3,$4,$5,$6,$7,$8)', [SALON, ANA, AULA, '2020-01-01', '18:00', 1, 2, k(1)]), /past_date/);
  assert.match(await db.rejects(OWNER, 'SELECT public.create_group_series($1,$2,$3,$4,$5,$6,$7,$8)', [SALON, ANA, AULA, FIRST, '18:00', 60, 2, k(2)]), /invalid_series/);
  const r = (await db.as(OWNER, `INSERT INTO public.resources(salon_id, name) VALUES ($1, 'Reformer 1') RETURNING id`, [SALON])).rows[0].id;
  await db.as(OWNER, 'INSERT INTO public.service_resources(service_id, resource_id, salon_id) VALUES ($1,$2,$3)', [MAQUINA, r, SALON]);
  assert.match(await db.rejects(OWNER, 'SELECT public.create_group_series($1,$2,$3,$4,$5,$6,$7,$8)', [SALON, ANA, MAQUINA, FIRST, '18:00', 1, 2, k(3)]), /resource_not_supported_for_groups/);
});

test('cancelar turma libera o horário na grade', async () => {
  const db = await setup();
  await series(db, OWNER, { weeks: 1 });
  const [s] = await sessions(db);
  assert(!(await slots(db, ANA, FIRST)).includes('17:50'));
  assert.equal((await db.as(OWNER, 'SELECT public.cancel_group_session($1,$2) r', [SALON, s.id])).rows[0].r, true);
  assert((await slots(db, ANA, FIRST)).includes('17:50'));
  assert.match(await db.rejects(OWNER, 'SELECT public.enroll_group_client($1,$2,$3)', [SALON, s.id, C1]), /session_closed/);
});
