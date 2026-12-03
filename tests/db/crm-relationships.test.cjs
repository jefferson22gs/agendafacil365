// CRM — vínculos entre clientes (20261202001700). Rodar: node --test tests/db/crm-relationships.test.cjs
const test = require('node:test'), assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path');
const { createDb, root } = require('./harness.cjs');

const OWNER = 'aaaaaaaa-0000-0000-0000-000000000001', OTHER = 'bbbbbbbb-0000-0000-0000-000000000002', PRO_USER = 'cccccccc-0000-0000-0000-000000000003';
const CLIENT_USER = 'dddddddd-0000-0000-0000-000000000004';
const SALON = 'a0000000-0000-0000-0000-00000000000a', SALON_B = 'b0000000-0000-0000-0000-00000000000b';
const MARIA = 'e0000000-0000-0000-0000-000000000001', LUCAS = 'e0000000-0000-0000-0000-000000000002', JOAO_B = 'e0000000-0000-0000-0000-00000000000b';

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
INSERT INTO public.clients(id, salon_id, name, phone) VALUES ('${MARIA}', '${SALON}', 'Maria', '(11) 98888-0000'), ('${LUCAS}', '${SALON}', 'Lucas', NULL), ('${JOAO_B}', '${SALON_B}', 'João', '(11) 97777-0000');`;

async function setup() {
  const db = await createDb(LEGACY + PHONE_KEY);
  for (const [id, e] of [[OWNER, 'a@a.com'], [OTHER, 'b@b.com'], [PRO_USER, 'p@a.com'], [CLIENT_USER, 'c@a.com']]) await db.addUser(id, e);
  for (const f of ['20261009000800_whatsapp_booking_domain.sql', '20261202000100_super_admin_by_table.sql', '20261202000200_multisegment_core.sql',
    '20261202000300_multisegment_seed.sql', '20261202000400_appointment_items.sql', '20261202000500_reschedule_preserves_duration.sql',
    '20261202000600_module_write_guard.sql', '20261202000700_resources.sql', '20261202000800_resources_multi_service.sql',
    '20261202000900_schedule_blocks.sql', '20261202001000_group_sessions.sql', '20261202001100_reception.sql',
    '20261202001200_waitlist_offers.sql', '20261202001300_slot_holds.sql', '20261202001400_crm_tags_tasks.sql',
    '20261202001500_crm_client_timeline.sql', '20261202001600_crm_pipeline.sql', '20261202001700_crm_relationships.sql']) await db.migrate(f);
  return db;
}

const link = (db, uid, a, b, kind = 'legal_guardian', extra = {}) => db.as(uid, `INSERT INTO public.client_relationships(salon_id, client_id, related_client_id, kind, can_book, receives_notices)
  VALUES ($1,$2,$3,$4,$5,$6) RETURNING id`, [extra.salon ?? SALON, a, b, kind, extra.can_book ?? true, extra.notices ?? true]).then((r) => r.rows[0].id);

test('equipe cria vínculo; sem duplicata do mesmo tipo e sem autovínculo; outro tipo é permitido', async () => {
  const db = await setup();
  await link(db, PRO_USER, LUCAS, MARIA); // Maria é responsável legal do Lucas
  assert.match(await db.rejects(PRO_USER, `INSERT INTO public.client_relationships(salon_id, client_id, related_client_id, kind) VALUES ($1,$2,$3,'legal_guardian')`, [SALON, LUCAS, MARIA]), /duplicate key/);
  assert.match(await db.rejects(OWNER, `INSERT INTO public.client_relationships(salon_id, client_id, related_client_id, kind) VALUES ($1,$2,$2,'other')`, [SALON, MARIA]), /check constraint|cross_tenant_crm/); // autovínculo: recusado pelo gatilho ou pela constraint
  await link(db, OWNER, LUCAS, MARIA, 'emergency_contact', { can_book: false });
  const rows = (await db.as(PRO_USER, 'SELECT kind, can_book FROM public.client_relationships WHERE client_id=$1 ORDER BY kind', [LUCAS])).rows;
  assert.deepEqual(rows, [{ kind: 'emergency_contact', can_book: false }, { kind: 'legal_guardian', can_book: true }]);
});

test('isolamento: cliente de outro salão recusado; outro dono, cliente e anônimo não leem nem gravam', async () => {
  const db = await setup();
  assert.match(await db.rejects(OWNER, `INSERT INTO public.client_relationships(salon_id, client_id, related_client_id, kind) VALUES ($1,$2,$3,'other')`, [SALON, MARIA, JOAO_B]), /cross_tenant_crm/);
  await link(db, OWNER, LUCAS, MARIA);
  for (const uid of [OTHER, CLIENT_USER]) {
    assert.equal((await db.as(uid, 'SELECT count(*)::int n FROM public.client_relationships')).rows[0].n, 0);
    assert.match(await db.rejects(uid, `INSERT INTO public.client_relationships(salon_id, client_id, related_client_id, kind) VALUES ($1,$2,$3,'spouse')`, [SALON, MARIA, LUCAS]), /row-level security/);
  }
  assert.match(await db.rejects(null, 'SELECT * FROM public.client_relationships'), /permission denied/);
});

test('edição de permissões pela equipe; trocar os clientes do vínculo é bloqueado; só o dono apaga', async () => {
  const db = await setup();
  const id = await link(db, OWNER, LUCAS, MARIA);
  await db.as(PRO_USER, 'UPDATE public.client_relationships SET receives_notices=false WHERE id=$1', [id]);
  assert.equal((await db.query('SELECT receives_notices FROM public.client_relationships WHERE id=$1', [id])).rows[0].receives_notices, false);
  assert.match(await db.rejects(OWNER, 'UPDATE public.client_relationships SET related_client_id=$1 WHERE id=$2', [LUCAS, id]), /relationship_immutable/);
  await db.as(PRO_USER, 'DELETE FROM public.client_relationships WHERE id=$1', [id]);
  assert.equal((await db.query('SELECT count(*)::int n FROM public.client_relationships')).rows[0].n, 1, 'profissional não apaga');
  await db.as(OWNER, 'DELETE FROM public.client_relationships WHERE id=$1', [id]);
  assert.equal((await db.query('SELECT count(*)::int n FROM public.client_relationships')).rows[0].n, 0);
});

test('linha do tempo mostra o vínculo dos dois lados; módulo desligado bloqueia escrita', async () => {
  const db = await setup();
  await link(db, OWNER, LUCAS, MARIA);
  const lucas = (await db.as(OWNER, 'SELECT kind, title, detail FROM public.crm_client_timeline($1,$2)', [SALON, LUCAS])).rows.find((r) => r.kind === 'relationship');
  assert.deepEqual(lucas, { kind: 'relationship', title: 'Vínculo adicionado: Maria', detail: 'Responsável legal' });
  const maria = (await db.as(OWNER, 'SELECT kind, title FROM public.crm_client_timeline($1,$2)', [SALON, MARIA])).rows.find((r) => r.kind === 'relationship');
  assert.equal(maria.title, 'Vinculado a Lucas');
  // linha do tempo continua com o funil (patch acumulado de 1600 + 1700)
  assert.match((await db.query("SELECT pg_get_functiondef('public.crm_client_timeline(uuid,uuid,integer)'::regprocedure) d")).rows[0].d, /crm_deals[\s\S]*client_relationships/);
  await db.query(`INSERT INTO public.tenant_modules(salon_id, module_key, enabled) VALUES ($1,'crm',false)`, [SALON]);
  assert.match(await db.rejects(OWNER, `INSERT INTO public.client_relationships(salon_id, client_id, related_client_id, kind) VALUES ($1,$2,$3,'spouse')`, [SALON, MARIA, LUCAS]), /row-level security/);
});
