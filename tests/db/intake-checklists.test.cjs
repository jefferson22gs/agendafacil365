// Entrada da OS: checklist, fotos privadas e retirada autorizada (20261202003000). Rodar: node --test tests/db/intake-checklists.test.cjs
const test = require('node:test'), assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path');
const { createDb, root } = require('./harness.cjs');

const OWNER = 'aaaaaaaa-0000-0000-0000-000000000001', OTHER = 'bbbbbbbb-0000-0000-0000-000000000002', PRO = 'cccccccc-0000-0000-0000-000000000003';
const SUPER = 'eeeeeeee-0000-0000-0000-000000000005';
const SALON = 'a0000000-0000-0000-0000-00000000000a', SALON_B = 'b0000000-0000-0000-0000-00000000000b', SALON_L = 'c0000000-0000-0000-0000-00000000000c';
const CLI = 'e0000000-0000-0000-0000-000000000001', COLOR = 'f1000000-0000-0000-0000-000000000001';
const APPT = 'f0000000-0000-0000-0000-000000000001', APPT_OPEN = 'f0000000-0000-0000-0000-000000000002';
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
  cancellation_token text DEFAULT md5(random()::text), updated_at timestamptz DEFAULT now());
CREATE TABLE public.waitlist(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), salon_id uuid NOT NULL, client_id uuid, client_name varchar(200), client_phone varchar(20),
  service_id uuid, professional_id uuid, preferred_date date, preferred_time_start time, preferred_time_end time, notes text,
  status varchar(50) DEFAULT 'waiting', priority int DEFAULT 0, notified_at timestamptz, scheduled_at timestamptz, created_at timestamptz DEFAULT now(), updated_at timestamptz DEFAULT now());
INSERT INTO public.salons(id, owner_id, name) VALUES ('${SALON}', '${OWNER}', 'Studio Bela'), ('${SALON_B}', '${OTHER}', 'Outro'), ('${SALON_L}', '${OTHER}', 'Legado');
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
const one = (db, uid, sql, args = []) => db.as(uid, sql, args).then((r) => r.rows[0].r);
const ITEMS = JSON.stringify([{ label: 'Riscos na lataria', kind: 'check' }, { label: 'Objetos no carro', kind: 'text' }, { label: 'Nível de combustível', kind: 'text' }]);
const newWo = (db) => one(db, OWNER, 'SELECT public.wo_create($1,$2,$3,$4::jsonb) r', [SALON, CLI, 'Polimento', '[]']);

test('checklist: modelo versionado; entrada registrada uma vez, congelada e imutável', async () => {
  const db = await setup({ grant: false });
  const t = await one(db, OWNER, 'SELECT public.wo_save_template($1,NULL,$2,$3,$4::jsonb) r', [SALON, 'Entrada do veículo', 'veiculos', ITEMS]);
  assert.match(await db.rejects(OWNER, 'SELECT public.wo_save_template($1,NULL,$2,NULL,$3::jsonb)', [SALON, 'X', '[]']), /invalid_template/);
  assert.match(await db.rejects(PRO, 'SELECT public.wo_save_template($1,NULL,$2,NULL,$3::jsonb)', [SALON, 'Pro', ITEMS]), /forbidden/);
  const wo = await newWo(db);
  assert.match(await db.rejects(OWNER, 'SELECT public.wo_record_intake($1,$2,$3,$4::jsonb,NULL,NULL)', [SALON, wo, t, JSON.stringify([{ value: 'sim' }, { value: '' }, { value: '' }])]), /invalid_answers/);
  const answers = JSON.stringify([{ value: true }, { value: 'Cadeirinha infantil' }, { value: '1/4' }]);
  assert.ok(await one(db, PRO, 'SELECT public.wo_record_intake($1,$2,$3,$4::jsonb,$5,$6) r', [SALON, wo, t, answers, 'Arranhão na porta traseira', 'Maria']));
  assert.match(await db.rejects(OWNER, 'SELECT public.wo_record_intake($1,$2,$3,$4::jsonb,NULL,NULL)', [SALON, wo, t, answers]), /intake_exists/);
  await one(db, OWNER, 'SELECT public.wo_save_template($1,$2,$3,$4,$5::jsonb) r', [SALON, t, 'Entrada do veículo', 'veiculos', JSON.stringify([{ label: 'Outro', kind: 'check' }])]);
  const g = await one(db, OWNER, 'SELECT public.wo_intake_get($1,$2) r', [SALON, wo]);
  assert.equal(g.intake.template_name, 'Entrada do veículo (v1)', 'checklist preenchido não muda com o modelo novo');
  assert.equal(g.intake.answers[1].value, 'Cadeirinha infantil');
  assert.match(await db.query('UPDATE public.wo_intakes SET notes = $1', ['x']).then(() => 'alterou', (e) => e.message), /history_immutable/);
});

test('fotos: caminho reservado pelo servidor; leitura e envio só pela equipe do salão; anônimo e outro salão não', async () => {
  const db = await setup({ grant: false });
  const wo = await newWo(db);
  const r = await one(db, OWNER, 'SELECT public.wo_reserve_photo($1,$2,$3,$4,$5) r', [SALON, wo, 'intake', 'jpg', 'Lateral esquerda']);
  assert.match(r.path, new RegExp(`^${SALON}/${wo}/[0-9a-f-]{36}\.jpg$`));
  assert.equal(r.bucket, 'work-order-photos');
  assert.equal((await db.query(`SELECT public FROM storage.buckets WHERE id='work-order-photos'`)).rows[0].public, false);
  assert.match(await db.rejects(OWNER, 'SELECT public.wo_reserve_photo($1,$2,$3,$4)', [SALON, wo, 'intake', 'exe']), /invalid_photo/);
  const can = (uid, name, write) => one(db, uid, 'SELECT public.wo_photo_folder_ok($1,$2) r', [name, write]);
  assert.equal(await can(OWNER, r.path, true), true);
  assert.equal(await can(PRO, r.path, false), true);
  assert.equal(await can(OTHER, r.path, false), false, 'outro salão não lê');
  const forged = `${SALON}/${wo}/00000000-0000-0000-0000-000000000000.jpg`;
  assert.equal(await can(OWNER, forged, true), false, 'caminho não reservado não aceita envio');
  assert.match(await db.rejects(null, 'SELECT public.wo_photo_folder_ok($1,false)', [r.path]), /permission denied/);
  assert.equal((await one(db, OWNER, 'SELECT public.wo_intake_get($1,$2) r', [SALON, wo])).photos.length, 1);
});

test('retirada autorizada: com lista, só titular ou autorizado retira; sem lista, regra anterior', async () => {
  const db = await setup({ grant: false });
  const wo = await newWo(db);
  for (const s of ['in_progress', 'ready']) await one(db, OWNER, 'SELECT public.wo_set_status($1,$2,$3) r', [SALON, wo, s]);
  assert.equal(await one(db, OWNER, 'SELECT public.wo_set_pickup_people($1,$2,$3::jsonb) r', [SALON, wo, JSON.stringify([{ name: 'João Pereira', document_last4: '1234' }])]), 1);
  assert.match(await db.rejects(OWNER, 'SELECT public.wo_set_status($1,$2,$3,NULL,$4)', [SALON, wo, 'delivered', 'Pessoa Estranha']), /pickup_not_authorized/);
  await one(db, OWNER, 'SELECT public.wo_set_status($1,$2,$3,NULL,$4) r', [SALON, wo, 'delivered', 'joão  pereira']);
  const wo2 = await newWo(db);
  for (const s of ['in_progress', 'ready']) await one(db, OWNER, 'SELECT public.wo_set_status($1,$2,$3) r', [SALON, wo2, s]);
  await one(db, OWNER, 'SELECT public.wo_set_pickup_people($1,$2,$3::jsonb) r', [SALON, wo2, JSON.stringify([{ name: 'Carlos Lima' }])]);
  await one(db, OWNER, 'SELECT public.wo_set_status($1,$2,$3,NULL,$4) r', [SALON, wo2, 'delivered', 'Maria']);
  const wo3 = await newWo(db);
  for (const s of ['in_progress', 'ready']) await one(db, OWNER, 'SELECT public.wo_set_status($1,$2,$3) r', [SALON, wo3, s]);
  await one(db, OWNER, 'SELECT public.wo_set_status($1,$2,$3,NULL,$4) r', [SALON, wo3, 'delivered', 'Qualquer Vizinho']);
  assert.match(await db.rejects(OWNER, 'SELECT public.wo_set_pickup_people($1,$2,$3::jsonb)', [SALON, wo3, '[]']), /work_order_locked/);
});
