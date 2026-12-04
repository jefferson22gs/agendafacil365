// Apenas PostgreSQL em memória. Carrega as funções legadas reais que a 2400 altera;
// não instala cron, pg_net, Edge Functions nem provedores de envio.
const fs = require('node:fs');
const path = require('node:path');
const { createDb, root } = require('./harness.cjs');
const dir = path.join(root, 'supabase/migrations');
const migration = '20261202002400_crm_contact_preferences.sql';
const id = n => `24000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const A = id(1), B = id(2), owner = id(3), other = id(4), keep = id(5), dup = id(6), foreign = id(7);
const phone = '+12025550101', phone2 = '+12025550102';
function part(file, start, end) {
  const text = fs.readFileSync(path.join(dir, file), 'utf8');
  const i = text.indexOf(start), j = text.indexOf(end, i + start.length);
  if (i < 0 || j < 0) throw Error(`Trecho ausente em ${file}: ${start} / ${end}`);
  return text.slice(i, j);
}
const schema = `
 CREATE TYPE appointment_status AS ENUM ('pending','confirmed','completed','cancelled','no_show');
 CREATE TABLE salons(id uuid PRIMARY KEY, owner_id uuid, name text, is_active boolean DEFAULT true, public_booking_enabled boolean DEFAULT true,
   timezone text DEFAULT 'UTC', working_hours jsonb, working_days int[], opening_time time, closing_time time, lunch_break_config jsonb,
   created_at timestamptz DEFAULT now(), slug text, logo_url text, primary_color text, pwa_icon_url text, email text, address text, city text, whatsapp text, phone text);
 CREATE TABLE user_roles(id uuid DEFAULT gen_random_uuid(), user_id uuid, role text, salon_id uuid);
 CREATE TABLE services(id uuid PRIMARY KEY, salon_id uuid, name text, description text, icon text, price numeric, duration_minutes int, is_active boolean);
 CREATE TABLE professionals(id uuid PRIMARY KEY, salon_id uuid, name text, is_active boolean, working_days int[]);
 CREATE TABLE professional_services(id uuid DEFAULT gen_random_uuid(), professional_id uuid, service_id uuid, custom_price numeric);
 CREATE TABLE clients(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), salon_id uuid, name text, phone text, email text, notes text, birth_date date,
   total_visits int DEFAULT 0, total_spent numeric DEFAULT 0, last_visit_at timestamptz, created_at timestamptz DEFAULT now(), updated_at timestamptz DEFAULT now());
 CREATE TABLE super_admins(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), email text NOT NULL, user_id uuid, created_at timestamptz DEFAULT now());
 CREATE TABLE appointments(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), salon_id uuid NOT NULL REFERENCES salons(id), service_id uuid, professional_id uuid,
   client_id uuid REFERENCES clients(id), client_name text, client_phone text, client_email text, date date, start_time time, end_time time, credit_id uuid,
   status appointment_status DEFAULT 'pending', price numeric, discount numeric, final_price numeric, notes text, cancellation_token text,
   created_at timestamptz DEFAULT now(), updated_at timestamptz DEFAULT now());
 CREATE TABLE waitlist(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), salon_id uuid, client_id uuid, client_name text, client_phone text, service_id uuid, professional_id uuid,
   preferred_date date, preferred_time_start time, preferred_time_end time, notes text, status text, priority int, notified_at timestamptz, scheduled_at timestamptz, created_at timestamptz, updated_at timestamptz);
 CREATE SCHEMA whatsapp_private;
 CREATE TABLE whatsapp_instances(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), salon_id uuid);
 CREATE TABLE whatsapp_webhook_events(id uuid PRIMARY KEY, salon_id uuid, sender_phone text, status text);
 CREATE TABLE broadcasts(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), salon_id uuid, message text, total_recipients int, sent_count int, failed_count int, status text,
   error_message text, last_activity_at timestamptz, progress_percent int, completed_at timestamptz);
 CREATE TABLE broadcast_queue(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), broadcast_id uuid, salon_id uuid, recipient_phone text, recipient_name text,
   message text, status text, scheduled_for timestamptz, attempts int, error_message text, processed_at timestamptz, updated_at timestamptz);
 CREATE TABLE broadcast_messages(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), broadcast_id uuid, salon_id uuid, recipient_phone text, recipient_name text,
   status text, whatsapp_message_id text, error_message text, sent_at timestamptz);
 CREATE TABLE reviews(appointment_id uuid);
 CREATE TABLE client_credits(id uuid PRIMARY KEY, salon_id uuid, client_id uuid, service_id uuid, remaining_uses int, total_uses int, expires_at timestamptz);
`;
async function setup() {
  const db = await createDb(schema);
  await db.addUser(owner, 'a@example.invalid'); await db.addUser(other, 'b@example.invalid');
  await db.query(`INSERT INTO salons(id,owner_id,name) VALUES ($1,$2,'A'),($3,$4,'B')`, [A, owner, B, other]);
  await db.query('INSERT INTO whatsapp_instances(salon_id) VALUES ($1),($2)', [A,B]);
  await db.migrate('20261009000300_whatsapp_outbox.sql');
  await db.migrate('20261009000500_whatsapp_campaign_queue.sql');
  await db.migrate('20261009000800_whatsapp_booking_domain.sql');
  await db.exec(part('20261009001000_whatsapp_chatbot_secrets.sql','CREATE TABLE public.whatsapp_marketing_suppression','COMMIT;'));
  await db.exec(part('20261112000100_client_portal.sql','CREATE OR REPLACE FUNCTION public.portal_phone_key','$$;') + '$$;');
  await db.exec(`ALTER TABLE salons ADD COLUMN birthday_discount_percent numeric;
    CREATE TABLE whatsapp_automation_settings(salon_id uuid PRIMARY KEY, birthday_enabled boolean,
    birthday_coupon_enabled boolean DEFAULT false, birthday_coupon_validity_days int)`);
  await db.exec(part('20261106004001_whatsapp_automations.sql','CREATE OR REPLACE FUNCTION public.whatsapp_enqueue_birthdays','-- Crons idempotentes'));
  await db.migrate('20261113000300_status_audience.sql');
  await db.exec(part('20261113000400_bot_packages_client_email.sql','CREATE TABLE IF NOT EXISTS public.client_email_outbox','CREATE INDEX IF NOT EXISTS client_email_outbox_due'));
  const alerts = '20261113000500_client_email_alerts.sql';
  await db.exec(part(alerts,'ALTER TABLE public.client_email_outbox ALTER COLUMN','-- Agendamento:'));
  await db.exec(part(alerts,'CREATE OR REPLACE FUNCTION public.client_email_enqueue_scheduled','SELECT cron.schedule'));
  await db.exec(part(alerts,'CREATE OR REPLACE FUNCTION public.client_email_claim','-- Nascimento'));
  await db.query(`INSERT INTO clients(id,salon_id,name,phone,phone_normalized) VALUES
    ($1,$2,'Cliente A',$3,$3), ($4,$2,'Duplicado A',$5,$5), ($6,$7,'Cliente B',$3,$3)`, [keep,A,phone,dup,phone2,foreign,B]);
  for (const file of fs.readdirSync(dir).filter(f => f >= '20261202000100' && f <= migration && f.endsWith('.sql')).sort()) await db.migrate(file);
  return db;
}
module.exports = { setup, migration, A,B,owner,other,keep,dup,foreign,phone,phone2 };
