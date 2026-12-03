// Lista de espera inteligente (20261202001200). Rodar: node --test tests/db/waitlist-offers.test.cjs
const test = require('node:test'), assert = require('node:assert/strict');
const { createDb } = require('./harness.cjs');

const OWNER = 'aaaaaaaa-0000-0000-0000-000000000001', OTHER = 'bbbbbbbb-0000-0000-0000-000000000002', PRO_USER = 'cccccccc-0000-0000-0000-000000000003';
const CLIENT_USER = 'dddddddd-0000-0000-0000-000000000004';
const SALON = 'a0000000-0000-0000-0000-00000000000a', SALON_B = 'b0000000-0000-0000-0000-00000000000b';
const ANA = 'c0000000-0000-0000-0000-000000000001', BIA = 'c0000000-0000-0000-0000-000000000002';
const CORTE = 'd0000000-0000-0000-0000-000000000001', COLOR = 'd0000000-0000-0000-0000-000000000002';

const LEGACY = `
CREATE TYPE public.appointment_status AS ENUM ('pending','confirmed','completed','cancelled','no_show');
CREATE TABLE public.salons(id uuid PRIMARY KEY, owner_id uuid, name text, is_active boolean DEFAULT true, public_booking_enabled boolean DEFAULT true,
  timezone text DEFAULT 'America/Sao_Paulo', working_hours jsonb, working_days int[] DEFAULT ARRAY[0,1,2,3,4,5,6],
  opening_time time DEFAULT '09:00', closing_time time DEFAULT '18:00', lunch_break_config jsonb, created_at timestamptz DEFAULT now());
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
-- Lista de espera legada (20251226170000), mesma estrutura.
CREATE TABLE public.waitlist(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), salon_id uuid NOT NULL REFERENCES public.salons(id) ON DELETE CASCADE,
  client_id uuid REFERENCES public.clients(id), client_name varchar(200), client_phone varchar(20), service_id uuid REFERENCES public.services(id),
  professional_id uuid REFERENCES public.professionals(id), preferred_date date, preferred_time_start time, preferred_time_end time, notes text,
  status varchar(50) DEFAULT 'waiting', priority int DEFAULT 0, notified_at timestamptz, scheduled_at timestamptz,
  created_at timestamptz DEFAULT now(), updated_at timestamptz DEFAULT now());
GRANT SELECT, INSERT, UPDATE ON public.appointments TO anon, authenticated;
GRANT SELECT ON public.salons, public.services, public.professionals, public.clients TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.waitlist TO authenticated;
INSERT INTO public.salons(id, owner_id, name) VALUES ('${SALON}', '${OWNER}', 'Salão'), ('${SALON_B}', '${OTHER}', 'Outro');
INSERT INTO public.user_roles(user_id, role, salon_id) VALUES ('${PRO_USER}', 'professional', '${SALON}'), ('${CLIENT_USER}', 'client', '${SALON}');
INSERT INTO public.professionals(id, salon_id, name) VALUES ('${ANA}', '${SALON}', 'Ana'), ('${BIA}', '${SALON}', 'Bia');
INSERT INTO public.services(id, salon_id, name, price, duration_minutes) VALUES ('${CORTE}', '${SALON}', 'Corte', 50, 30), ('${COLOR}', '${SALON}', 'Coloração', 150, 90);`;

const DAY = new Date(Date.now() + 3 * 86400000).toISOString().slice(0, 10);

async function setup() {
  const db = await createDb(LEGACY);
  for (const [id, e] of [[OWNER, 'a@a.com'], [OTHER, 'b@b.com'], [PRO_USER, 'p@a.com'], [CLIENT_USER, 'c@a.com']]) await db.addUser(id, e);
  for (const f of ['20261009000800_whatsapp_booking_domain.sql', '20261202000100_super_admin_by_table.sql', '20261202000200_multisegment_core.sql',
    '20261202000300_multisegment_seed.sql', '20261202000400_appointment_items.sql', '20261202000500_reschedule_preserves_duration.sql',
    '20261202000600_module_write_guard.sql', '20261202000700_resources.sql', '20261202000800_resources_multi_service.sql',
    '20261202000900_schedule_blocks.sql', '20261202001000_group_sessions.sql', '20261202001100_reception.sql',
    '20261202001200_waitlist_offers.sql']) await db.migrate(f);
  return db;
}
// Agendamento do dono (equipe) e cancelamento pelo painel.
async function appt(db, { prof = ANA, svc = CORTE, start = '10:00', mins = 30, name = 'Cliente Original' } = {}) {
  return (await db.as(OWNER, `INSERT INTO public.appointments(salon_id, service_id, professional_id, client_name, date, start_time, end_time, status)
    VALUES ($1,$2,$3,$4,$5,$6,$6::time + make_interval(mins => $7),'confirmed') RETURNING id`, [SALON, svc, prof, name, DAY, start, mins])).rows[0].id;
}
const cancel = (db, id) => db.as(OWNER, `UPDATE public.appointments SET status='cancelled' WHERE id=$1`, [id]);
async function wait(db, name, extra = {}) {
  const r = { service_id: CORTE, professional_id: null, preferred_date: null, ts: null, te: null, priority: 0, created: null, ...extra };
  return (await db.as(OWNER, `INSERT INTO public.waitlist(salon_id, client_name, client_phone, service_id, professional_id, preferred_date,
    preferred_time_start, preferred_time_end, priority, created_at) VALUES ($1,$2,'(11) 90000-0000',$3,$4,$5,$6,$7,$8,coalesce($9::timestamptz, now())) RETURNING id`,
    [SALON, name, r.service_id, r.professional_id, r.preferred_date, r.ts, r.te, r.priority, r.created])).rows[0].id;
}
const rpc = (db, uid, sql, args) => db.as(uid, `SELECT ${sql} r`, args).then((x) => x.rows[0].r);
const offer = (db, uid, apptId, hours = 2) => rpc(db, uid, 'public.offer_waitlist_slot($1,$2,$3)', [SALON, apptId, hours]);
const respond = (db, uid, offerId, action) => rpc(db, uid, 'public.respond_waitlist_offer($1,$2,$3)', [SALON, offerId, action]);
const entry = async (db, id) => (await db.query('SELECT status FROM public.waitlist WHERE id=$1', [id])).rows[0].status;

test('oferta manual: vaga cancelada vai para o candidato de maior prioridade, mais antigo primeiro, e marca a entrada como notificada', async () => {
  const db = await setup();
  const a = await appt(db);
  await wait(db, 'Baixa prioridade', { priority: 0, created: '2026-01-01' });
  const novo = await wait(db, 'Alta recente', { priority: 5, created: '2026-03-01' });
  const antigo = await wait(db, 'Alta antiga', { priority: 5, created: '2026-02-01' });
  await cancel(db, a);
  const r = await offer(db, OWNER, a);
  assert.equal(r.waitlist_id, antigo);
  assert.equal(r.client_name, 'Alta antiga');
  assert.equal(await entry(db, antigo), 'notified');
  assert.equal(await entry(db, novo), 'waiting');
  const o = (await db.query('SELECT status, origin, start_time::text s, end_time::text e, expires_at > now() ok FROM public.waitlist_offers WHERE id=$1', [r.offer_id])).rows[0];
  assert.deepEqual(o, { status: 'pending', origin: 'manual', s: '10:00:00', e: '10:30:00', ok: true });
  // repetir não cria outra oferta para a mesma vaga
  assert.equal((await offer(db, OWNER, a)).existing, true);
  assert.equal((await db.query('SELECT count(*)::int n FROM public.waitlist_offers')).rows[0].n, 1);
});

test('compatibilidade: profissional, data, faixa de horário e grade oficial do serviço do candidato', async () => {
  const db = await setup();
  const a = await appt(db, { start: '10:00' });
  await appt(db, { start: '10:30', name: 'Ocupa 10:30' }); // Coloração (90 min) não cabe às 10:00
  await wait(db, 'Outra profissional', { professional_id: BIA, priority: 9 });
  await wait(db, 'Outro dia', { preferred_date: '2030-01-01', priority: 8 });
  await wait(db, 'Só à tarde', { ts: '13:00', te: '18:00', priority: 7 });
  await wait(db, 'Coloração não cabe', { service_id: COLOR, priority: 6 });
  const ok = await wait(db, 'Compatível', { professional_id: ANA, preferred_date: DAY, ts: '09:00', te: '12:00', priority: 1 });
  await cancel(db, a);
  const r = await offer(db, OWNER, a);
  assert.equal(r.waitlist_id, ok);
});

test('sem candidato, vaga reocupada, agendamento ativo ou passado: nada é oferecido', async () => {
  const db = await setup();
  const a = await appt(db);
  assert.match(await db.rejects(OWNER, 'SELECT public.offer_waitlist_slot($1,$2)', [SALON, a]), /slot_not_free/);
  await cancel(db, a);
  assert.equal((await offer(db, OWNER, a)).reason, 'no_match');
  await wait(db, 'Maria');
  await appt(db, { name: 'Reocupou' }); // alguém reservou o mesmo horário
  assert.equal((await offer(db, OWNER, a)).reason, 'no_match');
  const past = (await db.query(`INSERT INTO public.appointments(salon_id, service_id, professional_id, client_name, date, start_time, end_time, status)
    VALUES ($1,$2,$3,'Antigo',current_date - 2,'10:00','10:30','cancelled') RETURNING id`, [SALON, CORTE, ANA])).rows[0].id;
  assert.match(await db.rejects(OWNER, 'SELECT public.offer_waitlist_slot($1,$2)', [SALON, past]), /slot_in_past/);
});

test('aceite: cria agendamento confirmado com preço do servidor, marca a entrada agendada e é idempotente', async () => {
  const db = await setup();
  const a = await appt(db);
  const w = await wait(db, 'Joana Lima');
  await cancel(db, a);
  const { offer_id } = await offer(db, PRO_USER, a); // profissional da equipe também opera
  const r = await respond(db, OWNER, offer_id, 'accept');
  const novo = (await db.query('SELECT status::text st, client_name n, final_price::float p, start_time::text s, end_time::text e FROM public.appointments WHERE id=$1', [r.appointment_id])).rows[0];
  assert.deepEqual(novo, { st: 'confirmed', n: 'Joana Lima', p: 50, s: '10:00:00', e: '10:30:00' });
  assert.equal(await entry(db, w), 'scheduled');
  const again = await respond(db, OWNER, offer_id, 'accept');
  assert.equal(again.duplicate, true);
  assert.equal(again.appointment_id, r.appointment_id);
  assert.equal((await db.query(`SELECT count(*)::int n FROM public.appointments WHERE status='confirmed'`)).rows[0].n, 1);
  assert.match(await db.rejects(OWNER, 'SELECT public.respond_waitlist_offer($1,$2,$3)', [SALON, offer_id, 'decline']), /offer_closed/);
});

test('aceite recusado se o horário foi ocupado depois da oferta (sem agendamento duplo)', async () => {
  const db = await setup();
  const a = await appt(db);
  await wait(db, 'Joana');
  await cancel(db, a);
  const { offer_id } = await offer(db, OWNER, a);
  await appt(db, { name: 'Encaixe da equipe' });
  assert.match(await db.rejects(OWNER, 'SELECT public.respond_waitlist_offer($1,$2,$3)', [SALON, offer_id, 'accept']), /slot_unavailable/);
  assert.equal((await db.query(`SELECT status FROM public.waitlist_offers WHERE id=$1`, [offer_id])).rows[0].status, 'pending');
});

test('recusa passa ao próximo; expiração devolve a entrada à fila e libera a vaga', async () => {
  const db = await setup();
  const a = await appt(db);
  const w1 = await wait(db, 'Primeira', { priority: 2 });
  const w2 = await wait(db, 'Segunda', { priority: 1 });
  await cancel(db, a);
  const first = await offer(db, OWNER, a);
  assert.equal(first.waitlist_id, w1);
  const dec = await respond(db, OWNER, first.offer_id, 'decline');
  assert.equal(dec.next.waitlist_id, w2);
  assert.equal(await entry(db, w1), 'waiting');
  // quem recusou esta vaga não recebe a mesma de novo
  await db.query(`UPDATE public.waitlist_offers SET expires_at = now() - interval '1 minute' WHERE id=$1`, [dec.next.offer_id]);
  const ov = await rpc(db, OWNER, 'public.waitlist_overview($1)', [SALON]);
  assert.equal(ov.offers.find((o) => o.id === dec.next.offer_id).status, 'expired');
  assert.equal(await entry(db, w2), 'waiting');
  assert.equal(ov.open_slots.length, 1);
  assert.equal(ov.open_slots[0].pending_offer, false);
  assert.equal((await offer(db, OWNER, a)).reason, 'no_match', 'os dois já receberam esta vaga');
  assert.match(await db.rejects(OWNER, 'SELECT public.respond_waitlist_offer($1,$2,$3)', [SALON, dec.next.offer_id, 'accept']), /offer_closed/);
});

test('automático ao cancelar só com a flag do salão; desligado (padrão) não muda nada', async () => {
  const db = await setup();
  const a = await appt(db, { start: '10:00' });
  const b = await appt(db, { start: '11:00' });
  await wait(db, 'Joana');
  await cancel(db, a);
  assert.equal((await db.query('SELECT count(*)::int n FROM public.waitlist_offers')).rows[0].n, 0, 'padrão: sem oferta automática');
  assert.equal(await rpc(db, OWNER, 'public.set_waitlist_auto_offer($1,$2)', [SALON, true]), true);
  assert.match(await db.rejects(PRO_USER, 'SELECT public.set_waitlist_auto_offer($1,$2)', [SALON, false]), /forbidden/);
  await cancel(db, b);
  const o = (await db.query('SELECT origin, start_time::text s FROM public.waitlist_offers')).rows;
  assert.deepEqual(o, [{ origin: 'auto', s: '11:00:00' }]);
  // sem candidato, o cancelamento continua funcionando
  const c = await appt(db, { start: '14:00' });
  await cancel(db, c);
  assert.equal((await db.query('SELECT status::text s FROM public.appointments WHERE id=$1', [c])).rows[0].s, 'cancelled');
});

test('segurança: outro salão, cliente e anônimo não operam; escrita direta bloqueada; leitura isolada', async () => {
  const db = await setup();
  const a = await appt(db);
  await wait(db, 'Joana');
  await cancel(db, a);
  const { offer_id } = await offer(db, OWNER, a);
  for (const uid of [OTHER, CLIENT_USER]) {
    assert.match(await db.rejects(uid, 'SELECT public.offer_waitlist_slot($1,$2)', [SALON, a]), /forbidden/);
    assert.match(await db.rejects(uid, 'SELECT public.respond_waitlist_offer($1,$2,$3)', [SALON, offer_id, 'accept']), /forbidden/);
    assert.match(await db.rejects(uid, 'SELECT public.waitlist_overview($1)', [SALON]), /forbidden/);
    assert.equal((await db.as(uid, 'SELECT count(*)::int n FROM public.waitlist_offers')).rows[0].n, 0);
  }
  assert.match(await db.rejects(null, 'SELECT public.waitlist_overview($1)', [SALON]), /permission denied/);
  assert.match(await db.rejects(OWNER, `UPDATE public.waitlist_offers SET status='accepted'`), /permission denied/);
  assert.match(await db.rejects(OWNER, 'SELECT public.waitlist_offer_next($1,$2,$3,$4)', [SALON, a, 'manual', 2]), /permission denied/);
  // oferta de outro salão com id válido: não encontrada
  assert.match(await db.rejects(OTHER, 'SELECT public.respond_waitlist_offer($1,$2,$3)', [SALON_B, offer_id, 'accept']), /module_disabled|offer_not_found/);
  assert.equal((await db.as(PRO_USER, 'SELECT count(*)::int n FROM public.waitlist_offers')).rows[0].n, 1);
});

test('módulo desligado bloqueia as RPCs', async () => {
  const db = await setup();
  await db.query(`INSERT INTO public.tenant_modules(salon_id, module_key, enabled) VALUES ($1,'lista_espera',false)`, [SALON]);
  assert.match(await db.rejects(OWNER, 'SELECT public.waitlist_overview($1)', [SALON]), /module_disabled/);
  assert.match(await db.rejects(OWNER, 'SELECT public.set_waitlist_auto_offer($1,$2)', [SALON, true]), /module_disabled/);
});
