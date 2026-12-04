// CRM — empresas e CNPJ numérico/alfanumérico (20261202002300). Rodar: node --test tests/db/crm-companies.test.cjs
const test = require('node:test'), assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path');
const { createDb, root } = require('./harness.cjs');

const OWNER = 'aaaaaaaa-0000-0000-0000-000000000001', OTHER = 'bbbbbbbb-0000-0000-0000-000000000002', PRO_USER = 'cccccccc-0000-0000-0000-000000000003';
const CLIENT_USER = 'dddddddd-0000-0000-0000-000000000004';
const SALON = 'a0000000-0000-0000-0000-00000000000a', SALON_B = 'b0000000-0000-0000-0000-00000000000b';
const MARIA = 'e0000000-0000-0000-0000-000000000001', JOSE = 'e0000000-0000-0000-0000-000000000002', JOAO_B = 'e0000000-0000-0000-0000-00000000000b';
// Gerados pelo algoritmo oficial (ASCII − 48, módulo 11). 12ABC34501DE35 é o exemplo publicado pela Receita.
const NUM = '11222333000181', ALFA = '12ABC34501DE35', ZEROS = '00123456000149';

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
INSERT INTO public.salons(id, owner_id, name) VALUES ('${SALON}', '${OWNER}', 'A'), ('${SALON_B}', '${OTHER}', 'B');
INSERT INTO public.user_roles(user_id, role, salon_id) VALUES ('${PRO_USER}', 'professional', '${SALON}'), ('${CLIENT_USER}', 'client', '${SALON}');
INSERT INTO public.clients(id, salon_id, name, phone) VALUES ('${MARIA}', '${SALON}', 'Maria', '(11) 98888-0000'), ('${JOSE}', '${SALON}', 'José', NULL), ('${JOAO_B}', '${SALON_B}', 'João', NULL);`;

const CHAIN = fs.readdirSync(path.join(root, 'supabase/migrations')).filter((f) => f >= '20261202000100' && f < '20261202009999' && f.endsWith('.sql')).sort();
async function setup() {
  const db = await createDb(LEGACY + PHONE_KEY);
  for (const [id, e] of [[OWNER, 'a@a.com'], [OTHER, 'b@b.com'], [PRO_USER, 'p@a.com'], [CLIENT_USER, 'c@a.com']]) await db.addUser(id, e);
  await db.migrate('20261009000800_whatsapp_booking_domain.sql');
  for (const f of CHAIN) await db.migrate(f);
  return db;
}
const company = (db, uid, cnpj, name = 'Empresa Teste Ltda', salon = SALON) =>
  db.as(uid, 'INSERT INTO public.crm_companies(salon_id, legal_name, cnpj) VALUES ($1,$2,$3) RETURNING id, cnpj', [salon, name, cnpj]).then((r) => r.rows[0]);

test('CNPJ: numérico, alfanumérico (exemplo oficial) e com zeros à esquerda são válidos; DV errado e sequências repetidas não', async () => {
  const db = await setup();
  const v = async (c) => (await db.query('SELECT public.cnpj_is_valid($1) v', [c])).rows[0].v;
  for (const c of [NUM, ALFA, ZEROS, '11.222.333/0001-81', '12.abc.345/01de-35']) assert.equal(await v(c), true, c);
  for (const c of ['11222333000182', '12ABC34501DE36', '00000000000000', '11111111111111', '12ABC34501DEXX', '1122233300018', 'ÇÇ222333000181', null])
    assert.equal(await v(c), false, String(c));
  assert.equal((await db.query('SELECT public.cnpj_format($1) f', [ALFA])).rows[0].f, '12.ABC.345/01DE-35');
});

test('cadastro: normaliza máscara e minúsculas, preserva zeros e letras; CNPJ único por salão; inválido recusado', async () => {
  const db = await setup();
  assert.equal((await company(db, PRO_USER, '12.abc.345/01de-35')).cnpj, ALFA);
  assert.equal((await company(db, PRO_USER, '00.123.456/0001-49', 'Zeros SA')).cnpj, ZEROS, 'zeros à esquerda preservados');
  assert.match(await db.rejects(PRO_USER, 'INSERT INTO public.crm_companies(salon_id, legal_name, cnpj) VALUES ($1,$2,$3)', [SALON, 'Dup', ALFA]), /duplicate key/);
  assert.match(await db.rejects(PRO_USER, 'INSERT INTO public.crm_companies(salon_id, legal_name, cnpj) VALUES ($1,$2,$3)', [SALON, 'Ruim', '11222333000182']), /invalid_cnpj/);
  // mesmo CNPJ em outro salão é outro cadastro (cada estabelecimento tem a sua carteira)
  await company(db, OTHER, ALFA, 'Mesma empresa no salão B', SALON_B);
  const search = (await db.as(PRO_USER, `SELECT legal_name FROM public.crm_companies WHERE cnpj = public.cnpj_normalize($1)`, ['12.ABC.345/01DE-35'])).rows;
  assert.deepEqual(search.map((r) => r.legal_name), ['Empresa Teste Ltda'], 'busca pelo CNPJ digitado com máscara');
});

test('pessoas ligadas: papéis comerciais distintos, período, sem duplicar papel ativo; outro salão recusado', async () => {
  const db = await setup();
  const c = await company(db, OWNER, NUM);
  const link = (client, role) => db.as(PRO_USER, 'INSERT INTO public.crm_company_people(salon_id, company_id, client_id, role) VALUES ($1,$2,$3,$4) RETURNING id', [SALON, c.id, client, role]);
  await link(MARIA, 'contracting');
  await link(MARIA, 'billing_contact');
  await link(JOSE, 'attended');
  assert.match(await db.rejects(PRO_USER, 'INSERT INTO public.crm_company_people(salon_id, company_id, client_id, role) VALUES ($1,$2,$3,$4)', [SALON, c.id, MARIA, 'contracting']), /duplicate key/);
  await db.as(PRO_USER, `UPDATE public.crm_company_people SET ends_on = current_date WHERE client_id=$1 AND role='contracting'`, [MARIA]);
  await link(MARIA, 'contracting'); // papel encerrado permite novo período
  assert.match(await db.rejects(PRO_USER, 'INSERT INTO public.crm_company_people(salon_id, company_id, client_id, role) VALUES ($1,$2,$3,$4)', [SALON, c.id, JOAO_B, 'attended']), /cross_tenant_crm/);
  assert.match(await db.rejects(PRO_USER, 'INSERT INTO public.crm_company_people(salon_id, company_id, client_id, role) VALUES ($1,$2,$3,$4)', [SALON, c.id, JOSE, 'dono']), /check constraint/);
  assert.match(await db.rejects(PRO_USER, 'UPDATE public.crm_company_people SET client_id=$1 WHERE client_id=$2', [MARIA, JOSE]), /link_immutable/);
});

test('isolamento e permissões: outro dono, cliente e anônimo não leem; profissional não apaga; módulo desligado bloqueia escrita', async () => {
  const db = await setup();
  const c = await company(db, OWNER, NUM);
  for (const uid of [OTHER, CLIENT_USER]) assert.equal((await db.as(uid, 'SELECT count(*)::int n FROM public.crm_companies WHERE salon_id=$1', [SALON])).rows[0].n, 0);
  assert.match(await db.rejects(null, 'SELECT * FROM public.crm_companies'), /permission denied/);
  await db.as(PRO_USER, 'DELETE FROM public.crm_companies WHERE id=$1', [c.id]);
  assert.equal((await db.query('SELECT count(*)::int n FROM public.crm_companies')).rows[0].n, 1, 'profissional não apaga');
  await db.query(`INSERT INTO public.tenant_modules(salon_id, module_key, enabled) VALUES ($1,'crm',false)`, [SALON]);
  assert.match(await db.rejects(OWNER, 'INSERT INTO public.crm_companies(salon_id, legal_name) VALUES ($1,$2)', [SALON, 'Nova']), /row-level security/);
});

test('fusão de cadastros leva o vínculo com a empresa para o principal (mapa de referências atualizado)', async () => {
  const db = await setup();
  const c = await company(db, OWNER, NUM);
  await db.as(OWNER, `INSERT INTO public.crm_company_people(salon_id, company_id, client_id, role) VALUES ($1,$2,$3,'attended')`, [SALON, c.id, JOSE]);
  const unmapped = (await db.query(`SELECT l.tbl FROM public.crm_merge_live_references() l
     WHERE NOT EXISTS (SELECT 1 FROM public.crm_merge_reference_map() m WHERE m.tbl = l.tbl AND m.col = l.col)`)).rows;
  assert.deepEqual(unmapped, []);
  const p = (await db.as(OWNER, 'SELECT public.crm_merge_preview($1,$2,$3) p', [SALON, MARIA, JOSE])).rows[0].p;
  assert.equal(p.references['crm_company_people.client_id'], 1);
  await db.as(OWNER, 'SELECT public.crm_merge_clients($1,$2,$3,$4,$5)', [SALON, MARIA, JOSE, p.version, 'merge_key_company_0001']);
  assert.equal((await db.query('SELECT client_id FROM public.crm_company_people')).rows[0].client_id, MARIA);
});
