// Ensaio de atualização do lote 2200–3500 sobre um banco que já está em 2100 com dados (como produção em 06/12).
// Rodar: node --test tests/db/upgrade-2200-3500.test.cjs
const test = require('node:test'), assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path');
const { createDb, root } = require('./harness.cjs');

const OWNER = 'aaaaaaaa-0000-0000-0000-000000000001', OWNER2 = 'bbbbbbbb-0000-0000-0000-000000000002';
const LEGACY_SALON = 'a0000000-0000-0000-0000-00000000000a', SEG_SALON = 'b0000000-0000-0000-0000-00000000000b';
const PHONE_KEY = (() => { const s = fs.readFileSync(path.join(root, 'supabase/migrations/20261112000100_client_portal.sql'), 'utf8');
  const i = s.indexOf('CREATE OR REPLACE FUNCTION public.portal_phone_key'); return s.slice(i, s.indexOf('$$;', i) + 3); })();
const LEGACY = `
CREATE TYPE public.appointment_status AS ENUM ('pending','confirmed','completed','cancelled','no_show');
CREATE TABLE public.salons(id uuid PRIMARY KEY, owner_id uuid, name text, is_active boolean DEFAULT true, public_booking_enabled boolean DEFAULT true,
  timezone text DEFAULT 'America/Sao_Paulo', working_hours jsonb, working_days int[] DEFAULT ARRAY[0,1,2,3,4,5,6],
  opening_time time DEFAULT '09:00', closing_time time DEFAULT '18:00', lunch_break_config jsonb, created_at timestamptz DEFAULT now());
CREATE TABLE public.user_roles(id uuid DEFAULT gen_random_uuid(), user_id uuid, role text, salon_id uuid);
CREATE TABLE public.products(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), salon_id uuid NOT NULL, name text NOT NULL, price numeric NOT NULL DEFAULT 0,
  stock int DEFAULT 0, category text, is_active boolean DEFAULT true, created_at timestamptz DEFAULT now());
CREATE TABLE public.services(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), salon_id uuid, name text, description text, icon text, price numeric DEFAULT 0, duration_minutes int, is_active boolean DEFAULT true);
CREATE TABLE public.professionals(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), salon_id uuid, name text, is_active boolean DEFAULT true, working_days int[], commission_rate numeric, user_id uuid);
CREATE TABLE public.professional_services(id uuid DEFAULT gen_random_uuid(), professional_id uuid, service_id uuid, custom_price numeric);
CREATE TABLE public.clients(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), salon_id uuid, name text, phone text, phone_normalized text, email text, notes text,
  birth_date date, marketing_consent_at timestamptz, marketing_opt_out boolean NOT NULL DEFAULT false, total_visits int DEFAULT 0, total_spent numeric DEFAULT 0,
  last_visit_at timestamptz, created_at timestamptz DEFAULT now(), updated_at timestamptz DEFAULT now());
CREATE TABLE public.whatsapp_webhook_events(id uuid PRIMARY KEY, salon_id uuid, sender_phone text, status text);
CREATE TABLE public.super_admins(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), email text NOT NULL, user_id uuid, created_at timestamptz DEFAULT now());
CREATE TABLE public.appointments(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), salon_id uuid NOT NULL REFERENCES public.salons(id), service_id uuid,
  professional_id uuid, client_id uuid REFERENCES public.clients(id), client_name text, client_phone text, client_email text, date date, start_time time, end_time time,
  status public.appointment_status DEFAULT 'pending', price numeric, discount numeric DEFAULT 0, final_price numeric, notes text,
  cancellation_token text DEFAULT md5(random()::text), updated_at timestamptz DEFAULT now());
CREATE TABLE public.waitlist(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), salon_id uuid NOT NULL, client_id uuid, client_name varchar(200), client_phone varchar(20),
  service_id uuid, professional_id uuid, preferred_date date, preferred_time_start time, preferred_time_end time, notes text,
  status varchar(50) DEFAULT 'waiting', priority int DEFAULT 0, notified_at timestamptz, scheduled_at timestamptz, created_at timestamptz DEFAULT now(), updated_at timestamptz DEFAULT now());
CREATE TABLE public.whatsapp_chatbot_sessions(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), salon_id uuid, client_phone text, current_step text NOT NULL DEFAULT 'IDLE');
INSERT INTO public.salons(id, owner_id, name) VALUES ('${LEGACY_SALON}', '${OWNER}', 'Salão legado'), ('${SEG_SALON}', '${OWNER2}', 'Clínica');
INSERT INTO public.clients(salon_id, name, phone) SELECT '${LEGACY_SALON}', 'Cliente ' || g, '11999' || lpad(g::text, 6, '0') FROM generate_series(1, 40) g;
INSERT INTO public.products(salon_id, name, price, stock) VALUES ('${LEGACY_SALON}', 'Shampoo', 50, 7), ('${LEGACY_SALON}', 'Pomada', 30, 0);
INSERT INTO public.services(salon_id, name, price, duration_minutes) VALUES ('${LEGACY_SALON}', 'Corte', 50, 30), ('${LEGACY_SALON}', 'Barba', 30, 20);
INSERT INTO public.whatsapp_chatbot_sessions(salon_id, client_phone, current_step) VALUES ('${LEGACY_SALON}', '5511999000001', 'SELECT_SERVICE');`;

const migrations = fs.readdirSync(path.join(root, 'supabase/migrations')).filter((f) => f.endsWith('.sql')).sort();
const UP_TO_2100 = migrations.filter((f) => f >= '20261202000100' && f < '20261202002200');
const BATCH = migrations.filter((f) => f >= '20261202002200' && f < '20261202009999');

async function at2100() {
  const db = await createDb(LEGACY + PHONE_KEY);
  for (const [id, e] of [[OWNER, 'a@a.com'], [OWNER2, 'b@b.com']]) await db.addUser(id, e);
  await db.migrate('20261009000800_whatsapp_booking_domain.sql');
  for (const f of UP_TO_2100) await db.migrate(f);
  // Estado de produção em 2100: CHECK de passos do bot como em 20261113000400 (sem SELECT_SEGMENT).
  await db.exec(`ALTER TABLE public.whatsapp_chatbot_sessions ADD CONSTRAINT whatsapp_chatbot_sessions_current_step_check CHECK (current_step = ANY (ARRAY[
    'IDLE','MAIN_MENU','SELECT_SERVICE','SELECT_PROFESSIONAL','SELECT_DATE','SELECT_TIME','CONFIRM_NAME','CONFIRM_BOOKING','MY_APPOINTMENTS',
    'APPOINTMENT_ACTIONS','CONFIRM_CANCEL_APPOINTMENT','RESCHEDULE_SELECT_DATE','RESCHEDULE_SELECT_TIME','HUMAN_HANDOFF','RATE_APPOINTMENT','RATE_COMMENT','PAYMENT',
    'CONFIRM_EMAIL','PACKAGES','PACKAGE_BUY']::text[]))`);
  await db.query(`SELECT public.provision_tenant($1,'odontologia','{}','{}','[]',false,'req-up-0001')`, [SEG_SALON]).catch(() => null);
  return db;
}
const mods = async (db, s) => (await db.query('SELECT public.tenant_active_modules($1) m', [s])).rows[0].m;

test('atualização 2100 → 3500: aplica em ordem, sem falha, e é reaplicável', async () => {
  const db = await at2100();
  for (const f of BATCH) await db.migrate(f);
  for (const f of BATCH) await db.migrate(f); // idempotente: aplicar de novo não falha
  assert.equal(BATCH[0], '20261202002200_crm_client_merge.sql');
  assert.ok(BATCH.includes('20261202003500_service_segments.sql'));
});

test('legado preservado: dados intactos; módulos novos só os de efeito nulo sem cadastro; estoque opt-in desligado', async () => {
  const db = await at2100();
  const before = { mods: await mods(db, LEGACY_SALON), clients: (await db.query('SELECT count(*)::int n FROM public.clients')).rows[0].n,
    stock: (await db.query('SELECT name, stock FROM public.products ORDER BY name')).rows, svc: (await db.query('SELECT name, price, duration_minutes, is_active FROM public.services ORDER BY name')).rows };
  for (const f of BATCH) await db.migrate(f);
  const after = await mods(db, LEGACY_SALON);
  for (const k of before.mods) assert.ok(after.includes(k), `legado mantém ${k}`);
  const added = after.filter((k) => !before.mods.includes(k)).sort();
  assert.deepEqual(added, ['comandas', 'documentos', 'financeiro_completo', 'matriculas', 'orcamentos', 'ordens_servico'], 'só telas novas, sem efeito até o salão usar');
  assert.ok(!after.includes('estoque'), 'estoque não liga sozinho');
  assert.equal((await db.query('SELECT count(*)::int n FROM public.clients')).rows[0].n, before.clients);
  assert.deepEqual((await db.query('SELECT name, stock FROM public.products ORDER BY name')).rows, before.stock, 'saldo de produtos intacto');
  assert.deepEqual((await db.query('SELECT name, price, duration_minutes, is_active FROM public.services ORDER BY name')).rows, before.svc);
  assert.equal((await db.query('SELECT count(*)::int n FROM public.services WHERE segment_key IS NOT NULL')).rows[0].n, 0, 'nenhum serviço reclassificado');
  const p = (await db.query(`SELECT item_kind, unit, min_stock, cost_cents FROM public.products WHERE name = 'Shampoo'`)).rows[0];
  assert.deepEqual([p.item_kind, p.unit, p.min_stock, p.cost_cents], ['resale', 'un', 0, null], 'colunas novas com padrão neutro');
  assert.equal((await db.query('SELECT current_step FROM public.whatsapp_chatbot_sessions')).rows[0].current_step, 'SELECT_SERVICE', 'sessão do bot preservada');
  await db.query(`UPDATE public.whatsapp_chatbot_sessions SET current_step = 'SELECT_SEGMENT'`);
});

test('sem efeito colateral: tabelas novas vazias; nenhum título, movimento ou matrícula criado pela migração', async () => {
  const db = await at2100();
  for (const f of BATCH) await db.migrate(f);
  for (const t of ['fin_entries', 'inv_movements', 'inv_purchase_orders', 'mb_memberships', 'quotes', 'work_orders', 'client_documents', 'support_sessions', 'staff_roles', 'tenant_config_audit'])
    assert.equal((await db.query(`SELECT count(*)::int n FROM public.${t}`)).rows[0].n, 0, t);
});
