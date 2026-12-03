// CRM — funil Kanban (20261202001600). Rodar: node --test tests/db/crm-pipeline.test.cjs
const test = require('node:test'), assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path');
const { createDb, root } = require('./harness.cjs');

const OWNER = 'aaaaaaaa-0000-0000-0000-000000000001', OTHER = 'bbbbbbbb-0000-0000-0000-000000000002', PRO_USER = 'cccccccc-0000-0000-0000-000000000003';
const CLIENT_USER = 'dddddddd-0000-0000-0000-000000000004';
const SALON = 'a0000000-0000-0000-0000-00000000000a', SALON_B = 'b0000000-0000-0000-0000-00000000000b';
const MARIA = 'e0000000-0000-0000-0000-000000000001', JOAO_B = 'e0000000-0000-0000-0000-00000000000b';

const PHONE_KEY = (() => { const s = fs.readFileSync(path.join(root, 'supabase/migrations/20261112000100_client_portal.sql'), 'utf8');
  const i = s.indexOf('CREATE OR REPLACE FUNCTION public.portal_phone_key'); return s.slice(i, s.indexOf('$$;', i) + 3); })();
const LEGACY = `
CREATE TYPE public.appointment_status AS ENUM ('pending','confirmed','completed','cancelled','no_show');
CREATE TABLE public.salons(id uuid PRIMARY KEY, owner_id uuid, name text, is_active boolean DEFAULT true, public_booking_enabled boolean DEFAULT true,
  timezone text DEFAULT 'America/Sao_Paulo', working_hours jsonb, working_days int[] DEFAULT ARRAY[0,1,2,3,4,5,6],
  opening_time time DEFAULT '09:00', closing_time time DEFAULT '18:00', lunch_break_config jsonb, created_at timestamptz DEFAULT now());
CREATE TABLE public.user_roles(id uuid DEFAULT gen_random_uuid(), user_id uuid, role text, salon_id uuid);
CREATE TABLE public.services(id uuid PRIMARY KEY, salon_id uuid, name text, description text, icon text, price numeric DEFAULT 0, duration_minutes int, is_active boolean DEFAULT true);
CREATE TABLE public.professionals(id uuid PRIMARY KEY, salon_id uuid, name text, is_active boolean DEFAULT true, working_days int[]);
CREATE TABLE public.professional_services(id uuid DEFAULT gen_random_uuid(), professional_id uuid, service_id uuid, custom_price numeric);
CREATE TABLE public.clients(id uuid PRIMARY KEY, salon_id uuid, name text, phone text, phone_normalized text, created_at timestamptz DEFAULT now());
CREATE TABLE public.whatsapp_webhook_events(id uuid PRIMARY KEY, salon_id uuid, sender_phone text, status text);
CREATE TABLE public.super_admins(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), email text NOT NULL, user_id uuid, created_at timestamptz DEFAULT now());
CREATE TABLE public.appointments(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), salon_id uuid NOT NULL REFERENCES public.salons(id), service_id uuid,
  professional_id uuid, client_id uuid, client_name text, client_phone text, client_email text, date date, start_time time, end_time time,
  status public.appointment_status DEFAULT 'pending', price numeric, discount numeric DEFAULT 0, final_price numeric, notes text,
  cancellation_token text DEFAULT md5(random()::text), updated_at timestamptz DEFAULT now());
CREATE TABLE public.waitlist(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), salon_id uuid NOT NULL, client_id uuid, client_name varchar(200), client_phone varchar(20),
  service_id uuid, professional_id uuid, preferred_date date, preferred_time_start time, preferred_time_end time, notes text,
  status varchar(50) DEFAULT 'waiting', priority int DEFAULT 0, notified_at timestamptz, scheduled_at timestamptz, created_at timestamptz DEFAULT now(), updated_at timestamptz DEFAULT now());
INSERT INTO public.salons(id, owner_id, name) VALUES ('${SALON}', '${OWNER}', 'A'), ('${SALON_B}', '${OTHER}', 'B');
INSERT INTO public.user_roles(user_id, role, salon_id) VALUES ('${PRO_USER}', 'professional', '${SALON}'), ('${CLIENT_USER}', 'client', '${SALON}');
INSERT INTO public.clients(id, salon_id, name, phone) VALUES ('${MARIA}', '${SALON}', 'Maria', '(11) 98888-0000'), ('${JOAO_B}', '${SALON_B}', 'João', '(11) 97777-0000');`;

async function setup() {
  const db = await createDb(LEGACY + PHONE_KEY);
  for (const [id, e] of [[OWNER, 'a@a.com'], [OTHER, 'b@b.com'], [PRO_USER, 'p@a.com'], [CLIENT_USER, 'c@a.com']]) await db.addUser(id, e);
  for (const f of ['20261009000800_whatsapp_booking_domain.sql', '20261202000100_super_admin_by_table.sql', '20261202000200_multisegment_core.sql',
    '20261202000300_multisegment_seed.sql', '20261202000400_appointment_items.sql', '20261202000500_reschedule_preserves_duration.sql',
    '20261202000600_module_write_guard.sql', '20261202000700_resources.sql', '20261202000800_resources_multi_service.sql',
    '20261202000900_schedule_blocks.sql', '20261202001000_group_sessions.sql', '20261202001100_reception.sql',
    '20261202001200_waitlist_offers.sql', '20261202001300_slot_holds.sql', '20261202001400_crm_tags_tasks.sql',
    '20261202001500_crm_client_timeline.sql', '20261202001600_crm_pipeline.sql']) await db.migrate(f);
  return db;
}
const one = (db, uid, sql, args = []) => db.as(uid, sql, args).then((r) => r.rows[0]);
const ensure = (db, uid = OWNER, salon = SALON) => one(db, uid, 'SELECT public.crm_pipeline_ensure($1) n', [salon]).then((r) => r.n);
const stages = async (db, salon = SALON) => Object.fromEntries((await db.query('SELECT name, id FROM public.crm_pipeline_stages WHERE salon_id=$1', [salon])).rows.map((r) => [r.name, r.id]));
const deal = (db, uid, stage, extra = {}) => one(db, uid, `INSERT INTO public.crm_deals(salon_id, stage_id, client_id, title, value, assigned_to)
  VALUES ($1,$2,$3,$4,$5,$6) RETURNING id`, [extra.salon ?? SALON, stage, extra.client ?? MARIA, extra.title ?? 'Pacote de 10 sessões', extra.value ?? 900, extra.assigned ?? null]).then((r) => r.id);
const move = (db, uid, d, stage, reason = null) => one(db, uid, 'SELECT public.crm_move_deal($1,$2,$3,$4) r', [SALON, d, stage, reason]).then((r) => r.r);

test('etapas padrão criadas uma vez (idempotente), na ordem, com ganho e perdido', async () => {
  const db = await setup();
  assert.equal(await ensure(db, PRO_USER), 5, 'equipe pode inicializar');
  assert.equal(await ensure(db), 0);
  const rows = (await db.query('SELECT name, kind FROM public.crm_pipeline_stages WHERE salon_id=$1 ORDER BY position', [SALON])).rows;
  assert.deepEqual(rows.map((r) => r.name), ['Novo contato', 'Em conversa', 'Proposta enviada', 'Ganho', 'Perdido']);
  assert.deepEqual(rows.map((r) => r.kind), ['open', 'open', 'open', 'won', 'lost']);
});

test('mover: histórico registrado, ganho carimba fechamento, perder exige motivo, reabrir limpa', async () => {
  const db = await setup();
  await ensure(db); const s = await stages(db);
  const d = await deal(db, PRO_USER, s['Novo contato'], { assigned: PRO_USER });
  await move(db, PRO_USER, d, s['Proposta enviada']);
  assert.match(await db.rejects(PRO_USER, 'SELECT public.crm_move_deal($1,$2,$3,$4)', [SALON, d, s['Perdido'], ' ']), /lost_reason_required/);
  await move(db, PRO_USER, d, s['Perdido'], 'Achou caro');
  let row = (await db.query('SELECT closed_at IS NOT NULL c, lost_reason r FROM public.crm_deals WHERE id=$1', [d])).rows[0];
  assert.deepEqual(row, { c: true, r: 'Achou caro' });
  await move(db, OWNER, d, s['Em conversa']);
  row = (await db.query('SELECT closed_at, lost_reason FROM public.crm_deals WHERE id=$1', [d])).rows[0];
  assert.deepEqual(row, { closed_at: null, lost_reason: null });
  await move(db, OWNER, d, s['Ganho']);
  assert.equal((await move(db, OWNER, d, s['Ganho'])).unchanged, true);
  const ev = (await db.query('SELECT from_stage, to_stage FROM public.crm_deal_events WHERE deal_id=$1 ORDER BY id', [d])).rows;
  assert.deepEqual(ev.map((e) => `${e.from_stage}>${e.to_stage}`), ['Novo contato>Proposta enviada', 'Proposta enviada>Perdido', 'Perdido>Em conversa', 'Em conversa>Ganho']);
});

test('etapa não muda por UPDATE direto; histórico não aceita escrita direta', async () => {
  const db = await setup();
  await ensure(db); const s = await stages(db);
  const d = await deal(db, OWNER, s['Novo contato']);
  assert.match(await db.rejects(OWNER, 'UPDATE public.crm_deals SET stage_id=$1 WHERE id=$2', [s['Ganho'], d]), /use_crm_move_deal/);
  await db.as(PRO_USER, `UPDATE public.crm_deals SET title='Pacote de 12 sessões', value=1000 WHERE id=$1`, [d]);
  assert.equal((await db.query('SELECT title FROM public.crm_deals WHERE id=$1', [d])).rows[0].title, 'Pacote de 12 sessões');
  assert.match(await db.rejects(OWNER, `INSERT INTO public.crm_deal_events(deal_id, salon_id, to_stage) VALUES ($1,$2,'x')`, [d, SALON]), /permission denied/);
});

test('configuração de etapas: só o dono; etapa com negócios não pode ser apagada', async () => {
  const db = await setup();
  await ensure(db); const s = await stages(db);
  assert.match(await db.rejects(PRO_USER, `INSERT INTO public.crm_pipeline_stages(salon_id, name, position) VALUES ($1,'Visita',6)`, [SALON]), /row-level security/);
  await db.as(OWNER, `INSERT INTO public.crm_pipeline_stages(salon_id, name, position, color) VALUES ($1,'Visita agendada',6,'teal')`, [SALON]);
  await db.as(OWNER, `UPDATE public.crm_pipeline_stages SET name='Primeiro contato' WHERE id=$1`, [s['Novo contato']]);
  await deal(db, OWNER, s['Em conversa']);
  assert.match(await db.rejects(OWNER, 'DELETE FROM public.crm_pipeline_stages WHERE id=$1', [s['Em conversa']]), /stage_not_empty/);
  await db.as(OWNER, 'DELETE FROM public.crm_pipeline_stages WHERE id=$1', [s['Proposta enviada']]);
  assert.equal((await db.query('SELECT count(*)::int n FROM public.crm_pipeline_stages WHERE salon_id=$1', [SALON])).rows[0].n, 5);
});

test('isolamento: etapa, cliente e responsável de outro salão recusados; outro dono, cliente e anônimo não operam', async () => {
  const db = await setup();
  await ensure(db); await ensure(db, OTHER, SALON_B);
  const s = await stages(db), sb = await stages(db, SALON_B);
  assert.match(await db.rejects(OWNER, `INSERT INTO public.crm_deals(salon_id, stage_id, title) VALUES ($1,$2,'x')`, [SALON, sb['Novo contato']]), /cross_tenant_crm/);
  assert.match(await db.rejects(OWNER, `INSERT INTO public.crm_deals(salon_id, stage_id, client_id, title) VALUES ($1,$2,$3,'x')`, [SALON, s['Novo contato'], JOAO_B]), /cross_tenant_crm/);
  assert.match(await db.rejects(OWNER, `INSERT INTO public.crm_deals(salon_id, stage_id, title, assigned_to) VALUES ($1,$2,'x',$3)`, [SALON, s['Novo contato'], CLIENT_USER]), /invalid_assignee/);
  const d = await deal(db, OWNER, s['Novo contato']);
  assert.match(await db.rejects(OWNER, 'SELECT public.crm_move_deal($1,$2,$3)', [SALON, d, sb['Ganho']]), /stage_not_found/);
  for (const uid of [OTHER, CLIENT_USER]) {
    assert.match(await db.rejects(uid, 'SELECT public.crm_move_deal($1,$2,$3)', [SALON, d, s['Ganho']]), /forbidden/);
    assert.equal((await db.as(uid, 'SELECT count(*)::int n FROM public.crm_deals WHERE salon_id=$1', [SALON])).rows[0].n, 0);
  }
  assert.match(await db.rejects(null, 'SELECT public.crm_pipeline_ensure($1)', [SALON]), /permission denied/);
  await db.as(PRO_USER, 'DELETE FROM public.crm_deals WHERE id=$1', [d]); // RLS: profissional não apaga
  assert.equal((await db.query('SELECT count(*)::int n FROM public.crm_deals')).rows[0].n, 1);
});

test('linha do tempo do cliente mostra negócio e mudança de etapa; módulo desligado bloqueia', async () => {
  const db = await setup();
  await ensure(db); const s = await stages(db);
  const d = await deal(db, OWNER, s['Novo contato']);
  await move(db, OWNER, d, s['Proposta enviada']);
  const tl = (await db.as(OWNER, 'SELECT kind, title, detail FROM public.crm_client_timeline($1,$2)', [SALON, MARIA])).rows;
  assert(tl.some((r) => r.kind === 'deal' && r.title === 'Negócio: Pacote de 10 sessões' && /R\$ 900,00|R\$ 900\.00/.test(r.detail)), JSON.stringify(tl));
  assert(tl.some((r) => r.kind === 'deal_moved' && r.detail === 'Novo contato → Proposta enviada'));
  await db.query(`INSERT INTO public.tenant_modules(salon_id, module_key, enabled) VALUES ($1,'crm',false)`, [SALON]);
  assert.match(await db.rejects(OWNER, 'SELECT public.crm_move_deal($1,$2,$3)', [SALON, d, s['Ganho']]), /module_disabled/);
  assert.match(await db.rejects(OWNER, `INSERT INTO public.crm_deals(salon_id, stage_id, title) VALUES ($1,$2,'x')`, [SALON, s['Novo contato']]), /row-level security/);
});
