// Recursos reserváveis (20261202000700) sobre agenda vigente. Rodar: node --test tests/db/resources.test.cjs
const test = require('node:test'), assert = require('node:assert/strict');
const { createDb } = require('./harness.cjs');

const OWNER = 'aaaaaaaa-0000-0000-0000-000000000001', OTHER = 'bbbbbbbb-0000-0000-0000-000000000002';
const SALON = 'a0000000-0000-0000-0000-00000000000a', SALON_B = 'b0000000-0000-0000-0000-00000000000b';
const ANA = 'c0000000-0000-0000-0000-000000000001', BIA = 'c0000000-0000-0000-0000-000000000002';
const LASER = 'd0000000-0000-0000-0000-000000000001', CONSULTA = 'd0000000-0000-0000-0000-000000000002';
const LEGACY = `
CREATE TYPE public.appointment_status AS ENUM ('pending','confirmed','completed','cancelled','no_show');
CREATE TABLE public.salons(id uuid PRIMARY KEY, owner_id uuid, name text, is_active boolean DEFAULT true, public_booking_enabled boolean DEFAULT true,
  timezone text DEFAULT 'America/Sao_Paulo', working_hours jsonb, working_days int[] DEFAULT ARRAY[0,1,2,3,4,5,6],
  opening_time time DEFAULT '09:00', closing_time time DEFAULT '18:00', lunch_break_config jsonb);
CREATE TABLE public.user_roles(id uuid DEFAULT gen_random_uuid(), user_id uuid, role text, salon_id uuid);
CREATE TABLE public.services(id uuid PRIMARY KEY, salon_id uuid, name text, description text, icon text, price numeric DEFAULT 0, duration_minutes int, is_active boolean DEFAULT true);
CREATE TABLE public.professionals(id uuid PRIMARY KEY, salon_id uuid, name text, is_active boolean DEFAULT true, working_days int[]);
CREATE TABLE public.professional_services(id uuid DEFAULT gen_random_uuid(), professional_id uuid, service_id uuid, custom_price numeric);
CREATE TABLE public.clients(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), salon_id uuid, phone_normalized text, created_at timestamptz DEFAULT now());
CREATE TABLE public.whatsapp_webhook_events(id uuid PRIMARY KEY, salon_id uuid, sender_phone text, status text);
CREATE TABLE public.super_admins(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), email text NOT NULL, user_id uuid, created_at timestamptz DEFAULT now());
CREATE TABLE public.appointments(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), salon_id uuid NOT NULL REFERENCES public.salons(id), service_id uuid,
  professional_id uuid, client_id uuid, client_name text, client_phone text, client_email text, date date, start_time time, end_time time,
  status public.appointment_status DEFAULT 'pending', price numeric, discount numeric DEFAULT 0, final_price numeric, notes text,
  cancellation_token text DEFAULT md5(random()::text), updated_at timestamptz DEFAULT now());
GRANT SELECT, INSERT, UPDATE ON public.appointments TO anon, authenticated;
GRANT SELECT ON public.salons, public.services, public.professionals, public.clients TO authenticated;
GRANT SELECT ON public.salons, public.services, public.professionals TO anon;
INSERT INTO public.salons(id, owner_id, name) VALUES ('${SALON}', '${OWNER}', 'Clínica de estética'), ('${SALON_B}', '${OTHER}', 'Outro');
INSERT INTO public.professionals(id, salon_id, name) VALUES ('${ANA}', '${SALON}', 'Ana'), ('${BIA}', '${SALON}', 'Bia');
INSERT INTO public.services(id, salon_id, name, price, duration_minutes) VALUES ('${LASER}', '${SALON}', 'Laser', 200, 60), ('${CONSULTA}', '${SALON}', 'Consulta', 0, 30);`;

const DAY = new Date(Date.now() + 4 * 86400000).toISOString().slice(0, 10);
async function setup({ withResource = true } = {}) {
  const db = await createDb(LEGACY);
  await db.addUser(OWNER, 'a@a.com'); await db.addUser(OTHER, 'b@b.com');
  for (const f of ['20261009000800_whatsapp_booking_domain.sql', '20261202000100_super_admin_by_table.sql', '20261202000200_multisegment_core.sql',
    '20261202000300_multisegment_seed.sql', '20261202000400_appointment_items.sql', '20261202000700_resources.sql']) await db.migrate(f);
  if (withResource) {
    // Uma máquina de laser só, com 15 min de higienização: duas profissionais não podem usar ao mesmo tempo.
    const r = (await db.as(OWNER, `INSERT INTO public.resources(salon_id, name, kind, buffer_minutes) VALUES ($1, 'Laser 1', 'equipamento', 15) RETURNING id`, [SALON])).rows[0].id;
    await db.as(OWNER, `INSERT INTO public.service_resources(service_id, resource_id, salon_id) VALUES ($1, $2, $3)`, [LASER, r, SALON]);
  }
  return db;
}
const slots = async (db, prof, service) => (await db.as(null, 'SELECT public.get_available_time_slots($1,$2,$3,$4) s', [SALON, prof, service, DAY])).rows[0].s;
const insertAppt = (db, prof, service, start, end) => db.as(OWNER, `INSERT INTO public.appointments(salon_id, service_id, professional_id, date, start_time, end_time, status)
  VALUES ($1,$2,$3,$4,$5,$6,'confirmed') RETURNING id`, [SALON, service, prof, DAY, start, end]).then(r => r.rows[0].id);

test('sem recursos cadastrados: grade e agendamento iguais aos de hoje', async () => {
  const db = await setup({ withResource: false });
  assert.equal((await slots(db, ANA, LASER))[0], '09:00');
  await insertAppt(db, ANA, LASER, '10:00', '11:00');
  await insertAppt(db, BIA, LASER, '10:00', '11:00');
  assert.equal((await db.query('SELECT count(*)::int n FROM public.resource_bookings')).rows[0].n, 0);
});

test('recurso único: segunda profissional não pega o laser no mesmo horário nem na higienização', async () => {
  const db = await setup();
  await insertAppt(db, ANA, LASER, '10:00', '11:00');
  const bia = await slots(db, BIA, LASER);
  // Grade de 1 serviço anda pela duração (60 min): 09:00, 10:00, 11:00... 11:00 cai na higienização (até 11:15).
  for (const t of ['10:00', '11:00']) assert(!bia.includes(t), `${t} deveria estar bloqueado`);
  assert(bia.includes('12:00') && !bia.includes('09:00'), 'Ana às 10:00 + 15 min de higienização: 09:00 cruza o início (09:00-10:00 termina às 10:00, +15 = 10:15 > 10:00)');
  assert.match(await db.rejects(OWNER, `INSERT INTO public.appointments(salon_id, service_id, professional_id, date, start_time, end_time, status)
    VALUES ($1,$2,$3,$4,'10:30','11:30','confirmed')`, [SALON, LASER, BIA, DAY]), /resource_unavailable/);
  // serviço sem recurso não é afetado
  assert((await slots(db, BIA, CONSULTA)).includes('10:00'));
});

test('cancelar libera o recurso; remarcar realoca sem perder a reserva em caso de falha', async () => {
  const db = await setup();
  const a = await insertAppt(db, ANA, LASER, '10:00', '11:00');
  await db.as(OWNER, `UPDATE public.appointments SET status='cancelled' WHERE id=$1`, [a]);
  assert((await slots(db, BIA, LASER)).includes('10:00'));
  const b = await insertAppt(db, BIA, LASER, '14:00', '15:00');
  await insertAppt(db, ANA, LASER, '16:00', '17:00');
  // Remarcar Bia para 16:00 (laser ocupado): falha e mantém o horário e a reserva originais.
  assert.match(await db.rejects(OWNER, `UPDATE public.appointments SET professional_id=$2, start_time='16:00', end_time='17:00' WHERE id=$1`, [b, BIA]), /resource_unavailable|slot_conflict/);
  const kept = (await db.query('SELECT a.start_time::text s, rb.start_time::text r FROM public.appointments a JOIN public.resource_bookings rb ON rb.appointment_id=a.id WHERE a.id=$1', [b])).rows[0];
  assert.deepEqual(kept, { s: '14:00:00', r: '14:00:00' });
});

test('capacidade > 1: sala com 2 lugares aceita dois atendimentos simultâneos, recusa o terceiro', async () => {
  const db = await setup({ withResource: false });
  const r = (await db.as(OWNER, `INSERT INTO public.resources(salon_id, name, capacity) VALUES ($1, 'Sala dupla', 2) RETURNING id`, [SALON])).rows[0].id;
  await db.as(OWNER, `INSERT INTO public.service_resources(service_id, resource_id, salon_id) VALUES ($1, $2, $3)`, [CONSULTA, r, SALON]);
  await db.query(`INSERT INTO public.professionals(id, salon_id, name) VALUES ('c0000000-0000-0000-0000-000000000003', $1, 'Caio')`, [SALON]);
  await insertAppt(db, ANA, CONSULTA, '10:00', '10:30');
  await insertAppt(db, BIA, CONSULTA, '10:00', '10:30');
  assert(!(await slots(db, 'c0000000-0000-0000-0000-000000000003', CONSULTA)).includes('10:00'));
});

test('isolamento: outro salão não vê nem vincula recursos alheios', async () => {
  const db = await setup();
  assert.equal((await db.as(OTHER, 'SELECT count(*)::int n FROM public.resources')).rows[0].n, 0);
  const r = (await db.query('SELECT id FROM public.resources LIMIT 1')).rows[0].id;
  await db.query(`INSERT INTO public.services(id, salon_id, name, duration_minutes) VALUES ('d0000000-0000-0000-0000-00000000000b', $1, 'X', 30)`, [SALON_B]);
  assert.match(await db.rejects(OTHER, `INSERT INTO public.service_resources(service_id, resource_id, salon_id) VALUES ('d0000000-0000-0000-0000-00000000000b', $1, $2)`, [r, SALON_B]),
    /cross_tenant_resource|row-level security/);
  assert.match(await db.rejects(null, 'SELECT * FROM public.resources'), /permission denied/);
});

test('módulo desligado: dono não cadastra recurso novo', async () => {
  const db = await setup({ withResource: false });
  await db.as(OWNER, 'SELECT public.provision_tenant($1,$2,$3,$4,$5,$6,$7)', [SALON, 'barbearia', [], {}, '[{"key":"recursos","enabled":false}]', false, 'req-sem-recurso1']);
  assert.match(await db.rejects(OWNER, `INSERT INTO public.resources(salon_id, name) VALUES ($1, 'Cadeira 1')`, [SALON]), /row-level security/);
});

test('vários serviços: o 2º serviço exige o laser e a grade/reserva respeitam isso', async () => {
  const db = await setup();
  await db.migrate('20261202000800_resources_multi_service.sql');
  // Ana usa o laser 10:00-11:00; Bia pede Consulta (sem recurso) + Laser às 10:00 => recusado; às 12:00 => aceito e aloca o laser.
  await insertAppt(db, ANA, LASER, '10:00', '11:00');
  const multi = (await db.as(null, 'SELECT public.get_available_slots_multi($1,$2,$3,$4,$5) s', [SALON, BIA, [CONSULTA, LASER], null, DAY])).rows[0].s;
  assert(!multi.includes('10:00') && !multi.includes('09:00'), 'laser ocupado (com higienização) bloqueia o combo');
  assert(multi.includes('12:00'));
  const call = (start, key) => db.as(null, 'SELECT public.book_public_appointment($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) r',
    [SALON, BIA, [CONSULTA, LASER], null, DAY, start, 'Cliente Teste', '(11) 90000-0000', null, null, key]);
  await assert.rejects(call('10:00', 'chave-recurso-multi-01'), /slot_unavailable|resource_unavailable/);
  const ok = (await call('12:00', 'chave-recurso-multi-02')).rows[0].r;
  const rb = (await db.query('SELECT count(*)::int n FROM public.resource_bookings WHERE appointment_id=$1', [ok.id])).rows[0].n;
  assert.equal(rb, 1, 'laser alocado para o agendamento com dois serviços');
});

// ---- Bloqueios (20261202000900) --------------------------------------------------------------------------------
async function withBlocks() { const db = await setup(); await db.migrate('20261202000800_resources_multi_service.sql'); await db.migrate('20261202000900_schedule_blocks.sql'); return db; }
const block = (db, fields) => db.as(OWNER, `INSERT INTO public.schedule_blocks(salon_id, professional_id, resource_id, kind, start_date, end_date, start_time, end_time)
  VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`, [SALON, fields.prof ?? null, fields.res ?? null, fields.kind ?? 'bloqueio', fields.from ?? DAY, fields.to ?? DAY, fields.start ?? null, fields.end ?? null]);

test('bloqueio: feriado fecha o dia para todos; férias só tiram a profissional', async () => {
  const db = await withBlocks();
  await block(db, { prof: ANA, kind: 'ferias' });
  assert.deepEqual([...await slots(db, ANA, CONSULTA)], []);
  assert((await slots(db, BIA, CONSULTA)).includes('10:00'));
  await block(db, { kind: 'feriado' });
  assert.deepEqual([...await slots(db, BIA, CONSULTA)], []);
});

test('bloqueio por faixa: reunião 12:00-14:00 tira só os horários que cruzam a faixa', async () => {
  const db = await withBlocks();
  await block(db, { prof: BIA, start: '12:00', end: '14:00' });
  const bia = await slots(db, BIA, CONSULTA);
  for (const t of ['12:00', '12:30', '13:00', '13:30']) assert(!bia.includes(t), t);
  assert(bia.includes('11:30') && bia.includes('14:00'));
});

test('bloqueio: link público é recusado no banco; equipe ainda encaixa manualmente', async () => {
  const db = await withBlocks();
  await block(db, { kind: 'feriado' });
  assert.match(await db.rejects(null, `INSERT INTO public.appointments(salon_id, service_id, professional_id, date, start_time, end_time, status)
    VALUES ($1,$2,$3,$4,'10:00','10:30','pending')`, [SALON, CONSULTA, BIA, DAY]), /slot_blocked|slot_unavailable/);
  await insertAppt(db, BIA, CONSULTA, '10:00', '10:30');
});

test('manutenção do recurso: laser bloqueado some da grade', async () => {
  const db = await withBlocks();
  const r = (await db.query('SELECT id FROM public.resources LIMIT 1')).rows[0].id;
  await block(db, { res: r, kind: 'manutencao', start: '09:00', end: '12:00' });
  const ana = await slots(db, ANA, LASER);
  assert(!ana.includes('09:00') && !ana.includes('11:00') && ana.includes('12:00'));
  assert((await slots(db, ANA, CONSULTA)).includes('09:00'), 'serviço sem recurso não é afetado');
});

test('bloqueio: validações e isolamento', async () => {
  const db = await withBlocks();
  assert.match(await db.rejects(OWNER, `INSERT INTO public.schedule_blocks(salon_id, start_date, end_date) VALUES ($1, $2, $2::date - 1)`, [SALON, DAY]), /check constraint/);
  assert.match(await db.rejects(OWNER, `INSERT INTO public.schedule_blocks(salon_id, start_date, end_date, start_time) VALUES ($1, $2, $2, '10:00')`, [SALON, DAY]), /check constraint/);
  await block(db, { kind: 'feriado' });
  assert.equal((await db.as(OTHER, 'SELECT count(*)::int n FROM public.schedule_blocks')).rows[0].n, 0);
  assert.match(await db.rejects(OTHER, `INSERT INTO public.schedule_blocks(salon_id, start_date, end_date) VALUES ($1, $2, $2)`, [SALON, DAY]), /row-level security/);
  assert.match(await db.rejects(null, 'SELECT * FROM public.schedule_blocks'), /permission denied/);
});
