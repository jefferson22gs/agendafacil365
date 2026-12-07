// Super Admin: métricas da plataforma e ficha da empresa (20261202003800). Rodar: node --test tests/db/sa-metrics.test.cjs
const test = require('node:test'), assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path');
const { createDb, root } = require('./harness.cjs');

const OWNER = 'aaaaaaaa-0000-0000-0000-000000000001', OTHER = 'bbbbbbbb-0000-0000-0000-000000000002', PRO = 'cccccccc-0000-0000-0000-000000000003';
const SUPER = 'eeeeeeee-0000-0000-0000-000000000005';
const SALON = 'a0000000-0000-0000-0000-00000000000a', SALON_B = 'b0000000-0000-0000-0000-00000000000b', SALON_L = 'c0000000-0000-0000-0000-00000000000c';
const CLI = 'e0000000-0000-0000-0000-000000000001', COLOR = 'f1000000-0000-0000-0000-000000000001';
const APPT = 'f0000000-0000-0000-0000-000000000001', APPT_OPEN = 'f0000000-0000-0000-0000-000000000002';
const PROF = 'c1000000-0000-0000-0000-000000000001';
const SHAMPOO = 'd1000000-0000-0000-0000-000000000001', TINTA = 'd1000000-0000-0000-0000-000000000002', PROD_B = 'd1000000-0000-0000-0000-00000000000b';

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
CREATE TABLE public.services(id uuid PRIMARY KEY, salon_id uuid, name text, description text, icon text, price numeric DEFAULT 0, duration_minutes int, is_active boolean DEFAULT true);
CREATE TABLE public.professionals(id uuid PRIMARY KEY, salon_id uuid, name text, is_active boolean DEFAULT true, working_days int[], commission_rate numeric);
CREATE TABLE public.professional_services(id uuid DEFAULT gen_random_uuid(), professional_id uuid, service_id uuid, custom_price numeric);
CREATE TABLE public.clients(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), salon_id uuid, name text, phone text, phone_normalized text, email text, notes text,
  birth_date date, marketing_consent_at timestamptz, marketing_opt_out boolean NOT NULL DEFAULT false, total_visits int DEFAULT 0, total_spent numeric DEFAULT 0,
  last_visit_at timestamptz, created_at timestamptz DEFAULT now(), updated_at timestamptz DEFAULT now());
CREATE TABLE public.whatsapp_webhook_events(id uuid PRIMARY KEY, salon_id uuid, sender_phone text, status text);
CREATE TABLE public.super_admins(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), email text NOT NULL, user_id uuid, created_at timestamptz DEFAULT now());
CREATE TABLE public.appointments(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), salon_id uuid NOT NULL REFERENCES public.salons(id), service_id uuid,
  professional_id uuid, client_id uuid REFERENCES public.clients(id), client_name text, client_phone text, client_email text, date date, start_time time, end_time time,
  status public.appointment_status DEFAULT 'pending', price numeric, discount numeric DEFAULT 0, final_price numeric, notes text,
  cancellation_token text DEFAULT md5(random()::text), created_at timestamptz DEFAULT now(), updated_at timestamptz DEFAULT now());
CREATE TABLE public.waitlist(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), salon_id uuid NOT NULL, client_id uuid, client_name varchar(200), client_phone varchar(20),
  service_id uuid, professional_id uuid, preferred_date date, preferred_time_start time, preferred_time_end time, notes text,
  status varchar(50) DEFAULT 'waiting', priority int DEFAULT 0, notified_at timestamptz, scheduled_at timestamptz, created_at timestamptz DEFAULT now(), updated_at timestamptz DEFAULT now());
INSERT INTO public.salons(id, owner_id, name) VALUES ('${SALON}', '${OWNER}', 'Studio Bela'), ('${SALON_B}', '${OTHER}', 'Outro'), ('${SALON_L}', '${OTHER}', 'Legado');
INSERT INTO public.professionals(id, salon_id, name) VALUES ('${PROF}', '${SALON}', 'Ana');
INSERT INTO public.user_roles(user_id, role, salon_id) VALUES ('${PRO}', 'professional', '${SALON}');
INSERT INTO public.clients(id, salon_id, name) VALUES ('${CLI}', '${SALON}', 'Maria');
INSERT INTO public.services(id, salon_id, name, price, duration_minutes) VALUES ('${COLOR}', '${SALON}', 'Coloração', 200, 120);
INSERT INTO public.appointments(id, salon_id, client_id, service_id, date, start_time, end_time, status) VALUES
  ('${APPT}', '${SALON}', '${CLI}', '${COLOR}', '2026-12-01', '10:00', '12:00', 'completed'),
  ('${APPT_OPEN}', '${SALON}', '${CLI}', '${COLOR}', '2026-12-20', '10:00', '12:00', 'confirmed');
INSERT INTO public.products(id, salon_id, name, price, stock) VALUES ('${SHAMPOO}', '${SALON}', 'Shampoo', 59.9, 3), ('${TINTA}', '${SALON}', 'Tinta 7.0', 0, 0),
  ('${PROD_B}', '${SALON_B}', 'Produto B', 10, 5);`;

const CHAIN = fs.readdirSync(path.join(root, 'supabase/migrations')).filter((f) => f >= '20261202000100' && f < '20261202009999' && f.endsWith('.sql')).sort();
async function setup({ grant = true } = {}) {
  const db = await createDb(LEGACY + PHONE_KEY);
  for (const [id, e] of [[OWNER, 'a@a.com'], [OTHER, 'b@b.com'], [PRO, 'p@a.com'], [SUPER, 'root@af.com']]) await db.addUser(id, e);
  await db.query(`INSERT INTO public.super_admins(email, user_id) VALUES ('root@af.com', $1)`, [SUPER]);
  await db.migrate('20261009000800_whatsapp_booking_domain.sql');
  for (const f of CHAIN) await db.migrate(f);
  if (grant) await db.as(SUPER, 'SELECT public.sa_set_tenant_module($1,$2,true,$3)', [SALON, 'estoque', 'piloto de estoque autorizado']);
  return db;
}
require('./sa-metrics.cases.cjs')({ test, assert, setup, SALON, SALON_B, SALON_L, OWNER, OTHER, PRO, SUPER, CLI, COLOR, PROF });
