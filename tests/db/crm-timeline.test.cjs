// CRM — linha do tempo do cliente (20261202001500). Rodar: node --test tests/db/crm-timeline.test.cjs
const test = require('node:test'), assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path');
const { createDb, root } = require('./harness.cjs');
// Mesma normalização de telefone de produção (20261112000100_client_portal.sql), extraída do arquivo.
const PHONE_KEY = (() => { const s = fs.readFileSync(path.join(root, 'supabase/migrations/20261112000100_client_portal.sql'), 'utf8');
  const i = s.indexOf('CREATE OR REPLACE FUNCTION public.portal_phone_key'); return s.slice(i, s.indexOf('$;', i) + 3); })();

const OWNER = 'aaaaaaaa-0000-0000-0000-000000000001', OTHER = 'bbbbbbbb-0000-0000-0000-000000000002', PRO_USER = 'cccccccc-0000-0000-0000-000000000003';
const CLIENT_USER = 'dddddddd-0000-0000-0000-000000000004';
const SALON = 'a0000000-0000-0000-0000-00000000000a', SALON_B = 'b0000000-0000-0000-0000-00000000000b';
const ANA = 'c0000000-0000-0000-0000-000000000001', CORTE = 'd0000000-0000-0000-0000-000000000001', CORTE_B = 'd0000000-0000-0000-0000-00000000000b';
const MARIA = 'e0000000-0000-0000-0000-000000000001', JOSE = 'e0000000-0000-0000-0000-000000000002', JOAO_B = 'e0000000-0000-0000-0000-00000000000b';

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
INSERT INTO public.professionals(id, salon_id, name) VALUES ('${ANA}', '${SALON}', 'Ana');
INSERT INTO public.services(id, salon_id, name, price, duration_minutes) VALUES ('${CORTE}', '${SALON}', 'Corte', 50, 30), ('${CORTE_B}', '${SALON_B}', 'Escova', 99, 30);
INSERT INTO public.clients(id, salon_id, name, phone, created_at) VALUES
  ('${MARIA}', '${SALON}', 'Maria', '(11) 98888-0000', '2026-01-01'), ('${JOSE}', '${SALON}', 'José', '11 97777-0000', '2026-01-01'),
  ('${JOAO_B}', '${SALON_B}', 'João', '(11) 98888-0000', '2026-01-01');`;

async function setup() {
  const db = await createDb(LEGACY + PHONE_KEY);
  for (const [id, e] of [[OWNER, 'a@a.com'], [OTHER, 'b@b.com'], [PRO_USER, 'p@a.com'], [CLIENT_USER, 'c@a.com']]) await db.addUser(id, e);
  for (const f of ['20261009000800_whatsapp_booking_domain.sql', '20261202000100_super_admin_by_table.sql', '20261202000200_multisegment_core.sql',
    '20261202000300_multisegment_seed.sql', '20261202000400_appointment_items.sql', '20261202000500_reschedule_preserves_duration.sql',
    '20261202000600_module_write_guard.sql', '20261202000700_resources.sql', '20261202000800_resources_multi_service.sql',
    '20261202000900_schedule_blocks.sql', '20261202001000_group_sessions.sql', '20261202001100_reception.sql',
    '20261202001200_waitlist_offers.sql', '20261202001300_slot_holds.sql', '20261202001400_crm_tags_tasks.sql',
    '20261202001500_crm_client_timeline.sql']) await db.migrate(f);
  // Histórico: agendamento vinculado, agendamento antigo só por telefone, de outro cliente e de outro salão.
  // Histórico passado (dado legado): grava sem as validações de agendamento novo, que não são o objeto deste teste.
  await db.exec('ALTER TABLE public.appointments DISABLE TRIGGER USER');
  await db.query(`INSERT INTO public.appointments(salon_id, service_id, professional_id, client_id, client_name, client_phone, date, start_time, end_time, status, final_price) VALUES
    ($1,$3,$4,$5,'Maria','(11) 98888-0000','2026-03-10','10:00','10:30','completed',50),
    ($1,$3,$4,NULL,'Maria antiga','+55 11 98888-0000','2026-02-10','09:00','09:30','completed',45),
    ($1,$3,$4,$6,'José','11 97777-0000','2026-03-11','10:00','10:30','completed',50),
    ($2,$8,NULL,$7,'João','(11) 98888-0000','2026-03-12','10:00','10:30','completed',99)`, [SALON, SALON_B, CORTE, ANA, MARIA, JOSE, JOAO_B, CORTE_B]);
  await db.exec('ALTER TABLE public.appointments ENABLE TRIGGER USER');
  const tag = (await db.as(OWNER, `INSERT INTO public.crm_tags(salon_id, name) VALUES ($1,'VIP') RETURNING id`, [SALON])).rows[0].id;
  await db.as(OWNER, 'INSERT INTO public.crm_client_tags(salon_id, client_id, tag_id) VALUES ($1,$2,$3)', [SALON, MARIA, tag]);
  const task = (await db.as(PRO_USER, `INSERT INTO public.crm_tasks(salon_id, client_id, title) VALUES ($1,$2,'Ligar para Maria') RETURNING id`, [SALON, MARIA])).rows[0].id;
  await db.as(PRO_USER, `UPDATE public.crm_tasks SET status='done' WHERE id=$1`, [task]);
  await db.query(`INSERT INTO public.waitlist(salon_id, client_id, client_name, service_id, created_at) VALUES ($1,$2,'Maria',$3,'2026-03-01')`, [SALON, MARIA, CORTE]);
  return db;
}
const timeline = (db, uid, client = MARIA, salon = SALON, limit = 100) =>
  db.as(uid, 'SELECT * FROM public.crm_client_timeline($1,$2,$3)', [salon, client, limit]).then((r) => r.rows);

test('junta agendamentos (inclusive antigos só por telefone), lista de espera, tarefas, etiqueta e cadastro', async () => {
  const db = await setup();
  const rows = await timeline(db, OWNER);
  const kinds = rows.map((r) => r.kind);
  assert.equal(kinds.filter((k) => k === 'appointment').length, 2, 'vinculado + antigo pelo telefone; nada do José nem do outro salão');
  for (const k of ['waitlist', 'task', 'task_done', 'tag', 'client_created']) assert(kinds.includes(k), k);
  const old = rows.find((r) => r.kind === 'appointment' && r.detail.startsWith('10/02/2026'));
  assert(old, 'agendamento antigo sem client_id entra pelo telefone');
  assert.match(rows.find((r) => r.kind === 'appointment' && r.detail.startsWith('10/03/2026')).detail, /Ana/);
  assert(!rows.some((r) => /99/.test(r.detail ?? '')), 'nada do outro salão');
});

test('ordem: mais recente primeiro; limite respeitado', async () => {
  const db = await setup();
  const rows = await timeline(db, OWNER);
  for (let i = 1; i < rows.length; i++) assert(new Date(rows[i - 1].occurred_at) >= new Date(rows[i].occurred_at), 'ordem decrescente');
  assert.equal(rows.at(-1).kind, 'client_created');
  assert.equal((await timeline(db, OWNER, MARIA, SALON, 2)).length, 2);
});

test('segurança: profissional lê; cliente, outro dono e anônimo não; cliente de outro salão não aparece', async () => {
  const db = await setup();
  assert((await timeline(db, PRO_USER)).length > 0);
  for (const uid of [CLIENT_USER, OTHER]) assert.match(await db.rejects(uid, 'SELECT * FROM public.crm_client_timeline($1,$2)', [SALON, MARIA]), /forbidden/);
  assert.match(await db.rejects(null, 'SELECT * FROM public.crm_client_timeline($1,$2)', [SALON, MARIA]), /permission denied/);
  assert.match(await db.rejects(OWNER, 'SELECT * FROM public.crm_client_timeline($1,$2)', [SALON, JOAO_B]), /client_not_found/);
});

test('telefone curto ou vazio não puxa agendamentos de outros pelo telefone', async () => {
  const db = await setup();
  await db.query(`UPDATE public.clients SET phone='123' WHERE id=$1`, [MARIA]);
  const rows = await timeline(db, OWNER);
  assert.equal(rows.filter((r) => r.kind === 'appointment').length, 1, 'só o vinculado por client_id');
});

test('telefone compartilhado por dois clientes: nada antigo é associado e o histórico pede conferência', async () => {
  const db = await setup();
  await db.query(`UPDATE public.clients SET phone='+55 (11) 98888-0000' WHERE id=$1`, [JOSE]); // José passa a usar o mesmo número
  const rows = await timeline(db, OWNER);
  assert.equal(rows.filter((r) => r.kind === 'appointment').length, 1, 'só o vinculado por client_id');
  const warn = rows.find((r) => r.kind === 'phone_ambiguous');
  assert(warn, 'aviso de conferência');
  assert.match(warn.detail, /^1 registro/);
});

test('DDI 55, zeros e máscara não impedem o vínculo inequívoco; outro salão nunca entra', async () => {
  const db = await setup();
  const rows = await timeline(db, OWNER);
  assert(rows.some((r) => r.kind === 'appointment' && r.detail.startsWith('10/02/2026')), '+55 11 98888-0000 = (11) 98888-0000');
  assert(!rows.some((r) => r.kind === 'phone_ambiguous'), 'João do outro salão tem o mesmo número, mas não conta');
});
