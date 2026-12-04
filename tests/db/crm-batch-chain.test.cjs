// Lote CRM (1600–2000) sobre a cadeia completa, na ordem de produção, com o portal_phone_key real.
// Garante que as migrations convivem: nenhuma derruba a outra, reaplicar é idempotente, e a linha do tempo
// continua com funil e vínculos. Rodar: node --test tests/db/crm-batch-chain.test.cjs
const test = require('node:test'), assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path');
const { createDb, root } = require('./harness.cjs');

const OWNER = 'aaaaaaaa-0000-0000-0000-000000000001', PRO_USER = 'cccccccc-0000-0000-0000-000000000003', OTHER = 'bbbbbbbb-0000-0000-0000-000000000002';
const SALON = 'a0000000-0000-0000-0000-00000000000a', SALON_B = 'b0000000-0000-0000-0000-00000000000b';
const MARIA = 'e0000000-0000-0000-0000-000000000001', LUCAS = 'e0000000-0000-0000-0000-000000000002';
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
CREATE TABLE public.clients(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), salon_id uuid, name text, phone text, phone_normalized text, email text, notes text,
  birth_date date, marketing_consent_at timestamptz, created_at timestamptz DEFAULT now(), updated_at timestamptz DEFAULT now());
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
INSERT INTO public.user_roles(user_id, role, salon_id) VALUES ('${PRO_USER}', 'professional', '${SALON}');
INSERT INTO public.clients(id, salon_id, name, phone) VALUES ('${MARIA}', '${SALON}', 'Maria', '(11) 98888-0000'), ('${LUCAS}', '${SALON}', 'Lucas', NULL);`;

const CHAIN = fs.readdirSync(path.join(root, 'supabase/migrations'))
  .filter((f) => f >= '20261202000100' && f < '20261202009999' && f.endsWith('.sql')).sort();

async function setup() {
  const db = await createDb(LEGACY + PHONE_KEY);
  for (const [id, e] of [[OWNER, 'a@a.com'], [OTHER, 'b@b.com'], [PRO_USER, 'p@a.com']]) await db.addUser(id, e);
  await db.migrate('20261009000800_whatsapp_booking_domain.sql');
  for (const f of CHAIN) await db.migrate(f);
  return db;
}

test('cadeia 0100…2000 aplica na ordem e reaplica sem erro (idempotente)', async () => {
  assert(CHAIN.includes('20261202001800_crm_custom_fields.sql') && CHAIN.includes('20261202001900_crm_import.sql') && CHAIN.includes('20261202002000_crm_assets.sql'));
  const db = await setup();
  for (const f of CHAIN.filter((x) => x >= '20261202001600')) await db.migrate(f);
  const fns = (await db.query(`SELECT proname FROM pg_proc WHERE pronamespace='public'::regnamespace AND proname = ANY($1)`,
    [['crm_move_deal', 'crm_define_custom_field', 'crm_import_preview', 'crm_import_clients', 'create_crm_client_asset', 'crm_client_timeline']])).rows.map((r) => r.proname).sort();
  assert.deepEqual(fns, ['create_crm_client_asset', 'crm_client_timeline', 'crm_define_custom_field', 'crm_import_clients', 'crm_import_preview', 'crm_move_deal']);
});

test('fluxo integrado: importação, campo, cadastro, vínculo e funil no mesmo cliente; linha do tempo íntegra', async () => {
  const db = await setup();
  const imp = (await db.as(OWNER, `SELECT public.crm_import_clients($1,$2::jsonb,false,'csv','clientes.csv') r`,
    [SALON, JSON.stringify([{ row: 1, name: 'Maria Silva', phone: '+5511988880000' }, { row: 2, name: 'Ana Nova', phone: '+5511977770000' }])])).rows[0].r;
  assert.equal(imp.created, 1, 'Ana é nova; Maria já existe pelo telefone');
  const field = (await db.as(OWNER, `SELECT public.crm_define_custom_field($1,'origem','Origem','select',ARRAY['Instagram','Indicação'],false,0,NULL) id`, [SALON])).rows[0].id;
  await db.as(PRO_USER, 'SELECT public.crm_save_custom_fields($1,$2,$3)', [SALON, MARIA, JSON.stringify({ [field]: 'Indicação' })]);
  await db.as(OWNER, `SELECT public.set_crm_asset_module($1,'pets',true)`, [SALON]);
  await db.as(PRO_USER, `SELECT public.create_crm_client_asset($1,$2,'pets','Thor','Cão, golden')`, [SALON, MARIA]);
  await db.as(PRO_USER, `INSERT INTO public.client_relationships(salon_id, client_id, related_client_id, kind, can_book) VALUES ($1,$2,$3,'legal_guardian',true)`, [SALON, LUCAS, MARIA]);
  await db.as(OWNER, 'SELECT public.crm_pipeline_ensure($1)', [SALON]);
  const stage = (await db.query(`SELECT id FROM public.crm_pipeline_stages WHERE salon_id=$1 AND name='Proposta enviada'`, [SALON])).rows[0].id;
  const deal = (await db.as(OWNER, `INSERT INTO public.crm_deals(salon_id, stage_id, client_id, title) VALUES ($1,(SELECT id FROM public.crm_pipeline_stages WHERE salon_id=$1 AND name='Novo contato'),$2,'Pacote') RETURNING id`, [SALON, MARIA])).rows[0].id;
  await db.as(OWNER, 'SELECT public.crm_move_deal($1,$2,$3)', [SALON, deal, stage]);
  const kinds = new Set((await db.as(OWNER, 'SELECT kind FROM public.crm_client_timeline($1,$2)', [SALON, MARIA])).rows.map((r) => r.kind));
  for (const k of ['deal', 'deal_moved', 'relationship', 'client_created']) assert(kinds.has(k), `linha do tempo sem ${k}`);
  const assets = (await db.as(PRO_USER, 'SELECT public.crm_client_assets($1,$2) r', [SALON, MARIA])).rows[0].r;
  assert.deepEqual(assets.assets.map((a) => a.label), ['Thor']);
  assert.equal((await db.query('SELECT count(*)::int n FROM public.clients WHERE marketing_consent_at IS NOT NULL')).rows[0].n, 0, 'importação não dá consentimento');
});

test('isolamento: outro salão não lê nem grava nada do lote', async () => {
  const db = await setup();
  for (const sql of [
    `SELECT public.crm_import_preview('${SALON}'::uuid,'[{"row":1,"name":"X","phone":"+5511900000000"}]'::jsonb)`,
    `SELECT public.crm_get_custom_fields('${SALON}'::uuid,'${MARIA}'::uuid)`,
    `SELECT public.crm_client_assets('${SALON}'::uuid,'${MARIA}'::uuid)`,
    `SELECT public.crm_pipeline_ensure('${SALON}'::uuid)`,
  ]) assert.match(await db.rejects(OTHER, sql), /forbidden/);
  assert.equal((await db.as(OTHER, 'SELECT count(*)::int n FROM public.client_relationships')).rows[0].n, 0);
});
