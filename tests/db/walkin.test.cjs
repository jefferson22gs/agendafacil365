// Fila de encaixe por ordem de chegada (20261202003700). Rodar: node --test tests/db/walkin.test.cjs
const test = require('node:test'), assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path');
const { createDb, root } = require('./harness.cjs');

const OWNER = 'aaaaaaaa-0000-0000-0000-000000000001', OTHER = 'bbbbbbbb-0000-0000-0000-000000000002', PRO = 'cccccccc-0000-0000-0000-000000000003';
const CLIENT_USER = 'dddddddd-0000-0000-0000-000000000004';
const SALON = 'a0000000-0000-0000-0000-00000000000a', SALON_B = 'b0000000-0000-0000-0000-00000000000b';
const ANA = 'c1000000-0000-0000-0000-000000000001', BETO = 'c1000000-0000-0000-0000-000000000002', CAIO = 'c1000000-0000-0000-0000-000000000003';
const CORTE = 'd0000000-0000-0000-0000-000000000001', BARBA = 'd0000000-0000-0000-0000-000000000002', SERV_B = 'd0000000-0000-0000-0000-00000000000b';
const CLI = 'e0000000-0000-0000-0000-000000000001';

// Fuso do salão escolhido para que a hora local seja ~12h agora: o encaixe usa "agora" e nunca cruza a meia-noite no teste.
const TZ = (() => { const off = 12 - new Date().getUTCHours(); return off === 0 ? 'UTC' : `Etc/GMT${off > 0 ? '-' : '+'}${Math.abs(off)}`; })();

const PHONE_KEY = (() => { const s = fs.readFileSync(path.join(root, 'supabase/migrations/20261112000100_client_portal.sql'), 'utf8');
  const i = s.indexOf('CREATE OR REPLACE FUNCTION public.portal_phone_key'); return s.slice(i, s.indexOf('$$;', i) + 3); })();
const LEGACY = `
CREATE TYPE public.appointment_status AS ENUM ('pending','confirmed','completed','cancelled','no_show');
CREATE TABLE public.salons(id uuid PRIMARY KEY, owner_id uuid, name text, is_active boolean DEFAULT true, public_booking_enabled boolean DEFAULT true,
  timezone text DEFAULT 'America/Sao_Paulo', working_hours jsonb, working_days int[] DEFAULT ARRAY[0,1,2,3,4,5,6],
  opening_time time DEFAULT '00:00', closing_time time DEFAULT '23:59', lunch_break_config jsonb, created_at timestamptz DEFAULT now());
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
  cancellation_token text DEFAULT md5(random()::text), updated_at timestamptz DEFAULT now());
CREATE TABLE public.waitlist(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), salon_id uuid NOT NULL, client_id uuid, client_name varchar(200), client_phone varchar(20),
  service_id uuid, professional_id uuid, preferred_date date, preferred_time_start time, preferred_time_end time, notes text,
  status varchar(50) DEFAULT 'waiting', priority int DEFAULT 0, notified_at timestamptz, scheduled_at timestamptz, created_at timestamptz DEFAULT now(), updated_at timestamptz DEFAULT now());
GRANT SELECT, INSERT, UPDATE ON public.appointments TO anon, authenticated;
GRANT SELECT ON public.salons, public.services, public.professionals, public.clients TO authenticated;
INSERT INTO public.salons(id, owner_id, name, timezone) VALUES ('${SALON}', '${OWNER}', 'Barbearia', '${TZ}'), ('${SALON_B}', '${OTHER}', 'Outra', '${TZ}');
INSERT INTO public.user_roles(user_id, role, salon_id) VALUES ('${PRO}', 'professional', '${SALON}'), ('${CLIENT_USER}', 'client', '${SALON}');
INSERT INTO public.professionals(id, salon_id, name) VALUES ('${ANA}', '${SALON}', 'Ana'), ('${BETO}', '${SALON}', 'Beto'), ('${CAIO}', '${SALON_B}', 'Caio');
INSERT INTO public.services(id, salon_id, name, price, duration_minutes) VALUES ('${CORTE}', '${SALON}', 'Corte', 50, 30), ('${BARBA}', '${SALON}', 'Barba', 30, 20),
  ('${SERV_B}', '${SALON_B}', 'Corte B', 40, 30);
-- Barba: só o Beto faz. Corte: sem vínculo = qualquer profissional.
INSERT INTO public.professional_services(professional_id, service_id, custom_price) VALUES ('${BETO}', '${BARBA}', 35);
INSERT INTO public.clients(id, salon_id, name) VALUES ('${CLI}', '${SALON}', 'Marcos Lima');`;

const CHAIN = fs.readdirSync(path.join(root, 'supabase/migrations')).filter((f) => f >= '20261202000100' && f < '20261202009999' && f.endsWith('.sql')).sort();
async function setup() {
  const db = await createDb(LEGACY + PHONE_KEY);
  for (const [id, e] of [[OWNER, 'a@a.com'], [OTHER, 'b@b.com'], [PRO, 'p@a.com'], [CLIENT_USER, 'c@a.com']]) await db.addUser(id, e);
  await db.migrate('20261009000800_whatsapp_booking_domain.sql');
  for (const f of CHAIN) await db.migrate(f);
  return db;
}
require('./walkin.cases.cjs')({ test, assert, setup, SALON, SALON_B, OWNER, OTHER, PRO, CLIENT_USER, ANA, BETO, CAIO, CORTE, BARBA, SERV_B, CLI });
