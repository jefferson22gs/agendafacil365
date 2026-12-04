// CRM — fusão auditável (20261202002200). Rodar: node --test tests/db/crm-merge.test.cjs
const test = require('node:test'), assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path');
const { createDb, root } = require('./harness.cjs');

const OWNER = 'aaaaaaaa-0000-0000-0000-000000000001', OTHER = 'bbbbbbbb-0000-0000-0000-000000000002', PRO_USER = 'cccccccc-0000-0000-0000-000000000003';
const MOM = 'dddddddd-0000-0000-0000-000000000004';
const SALON = 'a0000000-0000-0000-0000-00000000000a', SALON_B = 'b0000000-0000-0000-0000-00000000000b';
const ANA = 'c0000000-0000-0000-0000-000000000001', CORTE = 'd0000000-0000-0000-0000-000000000001';
const KEEP = 'e0000000-0000-0000-0000-000000000001', DUP = 'e0000000-0000-0000-0000-000000000002', KID = 'e0000000-0000-0000-0000-000000000003';
const OTHERP = 'e0000000-0000-0000-0000-000000000004', FOREIGN = 'e0000000-0000-0000-0000-00000000000b';
const IN30 = new Date(Date.now() + 30 * 86400000).toISOString();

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
  professional_id uuid, client_id uuid REFERENCES public.clients(id) ON DELETE SET NULL, client_name text, client_phone text, client_email text, date date, start_time time, end_time time,
  status public.appointment_status DEFAULT 'pending', price numeric, discount numeric DEFAULT 0, final_price numeric, notes text,
  cancellation_token text DEFAULT md5(random()::text), updated_at timestamptz DEFAULT now());
CREATE TABLE public.payments(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), salon_id uuid, client_id uuid REFERENCES public.clients(id) ON DELETE SET NULL, amount numeric, created_at timestamptz DEFAULT now());
CREATE TABLE public.loyalty_points(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), salon_id uuid, client_id uuid NOT NULL REFERENCES public.clients(id) ON DELETE CASCADE,
  points int DEFAULT 0, lifetime_points int DEFAULT 0, updated_at timestamptz DEFAULT now(), UNIQUE (salon_id, client_id));
CREATE TABLE public.waitlist(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), salon_id uuid NOT NULL, client_id uuid REFERENCES public.clients(id), client_name varchar(200), client_phone varchar(20),
  service_id uuid, professional_id uuid, preferred_date date, preferred_time_start time, preferred_time_end time, notes text,
  status varchar(50) DEFAULT 'waiting', priority int DEFAULT 0, notified_at timestamptz, scheduled_at timestamptz, created_at timestamptz DEFAULT now(), updated_at timestamptz DEFAULT now());
GRANT SELECT, INSERT, UPDATE ON public.appointments TO anon, authenticated;
GRANT SELECT ON public.salons, public.services, public.professionals, public.clients TO authenticated;
INSERT INTO public.salons(id, owner_id, name) VALUES ('${SALON}', '${OWNER}', 'A'), ('${SALON_B}', '${OTHER}', 'B');
INSERT INTO public.user_roles(user_id, role, salon_id) VALUES ('${PRO_USER}', 'professional', '${SALON}');
INSERT INTO public.professionals(id, salon_id, name) VALUES ('${ANA}', '${SALON}', 'Ana');
INSERT INTO public.services(id, salon_id, name, price, duration_minutes) VALUES ('${CORTE}', '${SALON}', 'Corte', 50, 30);
INSERT INTO public.clients(id, salon_id, name, phone, email, notes, total_visits, total_spent) VALUES
  ('${KEEP}', '${SALON}', 'Maria Silva', '(11) 98888-0000', NULL, 'Prefere manhã', 3, 150),
  ('${DUP}', '${SALON}', 'Maria S.', '+55 11 98888-0000', 'maria@x.com', 'Alérgica a perfume', 1, 50),
  ('${KID}', '${SALON}', 'Pedro Silva', NULL, NULL, NULL, 0, 0),
  ('${OTHERP}', '${SALON}', 'Maria Silva', '(21) 97777-0000', NULL, NULL, 0, 0),
  ('${FOREIGN}', '${SALON_B}', 'Maria Silva', '(11) 98888-0000', NULL, NULL, 0, 0);`;

const CHAIN = fs.readdirSync(path.join(root, 'supabase/migrations')).filter((f) => f >= '20261202000100' && f < '20261202009999' && f.endsWith('.sql')).sort();
async function setup() {
  const db = await createDb(LEGACY + PHONE_KEY);
  for (const [id, e] of [[OWNER, 'a@a.com'], [OTHER, 'b@b.com'], [PRO_USER, 'p@a.com'], [MOM, 'm@x.com']]) await db.addUser(id, e);
  await db.migrate('20261009000800_whatsapp_booking_domain.sql');
  for (const f of CHAIN) await db.migrate(f);
  return db;
}
const one = (db, uid, sql, args = []) => db.as(uid, sql, args).then((r) => r.rows[0]);
const preview = (db, keep = KEEP, absorb = DUP, uid = OWNER) => one(db, uid, 'SELECT public.crm_merge_preview($1,$2,$3) p', [SALON, keep, absorb]).then((r) => r.p);
const merge = (db, version, key = 'merge_key_000000000001', keep = KEEP, absorb = DUP) =>
  one(db, OWNER, 'SELECT public.crm_merge_clients($1,$2,$3,$4,$5,$6) r', [SALON, keep, absorb, version, key, 'cadastro duplicado']).then((r) => r.r);
async function seedHistory(db) {
  await db.exec('ALTER TABLE public.appointments DISABLE TRIGGER USER');
  await db.query(`INSERT INTO public.appointments(salon_id, service_id, professional_id, client_id, client_name, date, start_time, end_time, status, final_price)
    VALUES ($1,$2,$3,$4,'Maria S.','2026-03-10','10:00','10:30','completed',50), ($1,$2,$3,$5,'Maria Silva','2026-03-11','10:00','10:30','completed',50)`, [SALON, CORTE, ANA, DUP, KEEP]);
  await db.exec('ALTER TABLE public.appointments ENABLE TRIGGER USER');
  await db.query(`INSERT INTO public.payments(salon_id, client_id, amount) VALUES ($1,$2,50),($1,$3,50)`, [SALON, DUP, KEEP]);
  await db.query(`INSERT INTO public.loyalty_points(salon_id, client_id, points, lifetime_points) VALUES ($1,$2,30,40),($1,$3,10,10)`, [SALON, KEEP, DUP]);
  const tag = (await db.as(OWNER, `INSERT INTO public.crm_tags(salon_id, name) VALUES ($1,'VIP') RETURNING id`, [SALON])).rows[0].id;
  for (const c of [KEEP, DUP]) await db.as(OWNER, 'INSERT INTO public.crm_client_tags(salon_id, client_id, tag_id) VALUES ($1,$2,$3)', [SALON, c, tag]);
  await db.as(OWNER, `INSERT INTO public.crm_tasks(salon_id, client_id, title) VALUES ($1,$2,'Ligar')`, [SALON, DUP]);
}

test('candidatos: sugere por telefone normalizado e nome, nunca une sozinho; outro salão fora', async () => {
  const db = await setup();
  const c = (await one(db, OWNER, 'SELECT public.crm_merge_candidates($1) c', [SALON])).c;
  const pair = c.find((x) => [x.a, x.b].sort().join() === [KEEP, DUP].sort().join());
  assert.deepEqual(pair.reasons, ['phone']);
  assert(c.some((x) => [x.a, x.b].includes(OTHERP) && x.reasons.includes('name')), 'homônimo sugerido só pelo nome');
  assert(!c.some((x) => [x.a, x.b].includes(FOREIGN)), 'outro salão nunca aparece');
  assert.equal((await db.query('SELECT count(*)::int n FROM public.clients WHERE merged_into IS NOT NULL')).rows[0].n, 0);
  for (const uid of [PRO_USER, OTHER]) assert.match(await db.rejects(uid, 'SELECT public.crm_merge_candidates($1)', [SALON]), /forbidden/);
});

test('fusão autorizada: move histórico sem alterar fatos, soma pontos, consolida etiqueta, guarda snapshot e não apaga o absorvido', async () => {
  const db = await setup();
  await seedHistory(db);
  const p = await preview(db);
  assert.equal(p.references['appointments.client_id'], 1);
  assert.equal(p.references['payments.client_id'], 1);
  assert.equal(p.blocked, false);
  const r = await merge(db, p.version);
  assert.equal(r.duplicate, false);
  const ap = (await db.query(`SELECT client_id, client_name, final_price::float p, status::text s FROM public.appointments WHERE date='2026-03-10'`)).rows[0];
  assert.deepEqual(ap, { client_id: KEEP, client_name: 'Maria S.', p: 50, s: 'completed' }, 'só o dono muda; nome, valor e status históricos ficam');
  assert.equal((await db.query('SELECT count(*)::int n FROM public.payments WHERE client_id=$1', [KEEP])).rows[0].n, 2);
  assert.deepEqual((await db.query('SELECT points, lifetime_points FROM public.loyalty_points WHERE client_id=$1', [KEEP])).rows[0], { points: 40, lifetime_points: 50 });
  assert.equal((await db.query('SELECT count(*)::int n FROM public.loyalty_points')).rows[0].n, 1, 'sem linha duplicada de pontos');
  assert.equal((await db.query('SELECT count(*)::int n FROM public.crm_client_tags WHERE client_id=$1', [KEEP])).rows[0].n, 1);
  assert.equal((await db.query('SELECT count(*)::int n FROM public.crm_tasks WHERE client_id=$1', [KEEP])).rows[0].n, 1);
  const k = (await db.query('SELECT email, notes, total_visits, total_spent::float s FROM public.clients WHERE id=$1', [KEEP])).rows[0];
  assert.equal(k.email, 'maria@x.com', 'completa só o vazio');
  assert.match(k.notes, /Prefere manhã[\s\S]*Alérgica a perfume/, 'observações das duas fichas preservadas');
  assert.deepEqual([k.total_visits, k.s], [4, 200]);
  const d = (await db.query('SELECT merged_into FROM public.clients WHERE id=$1', [DUP])).rows[0];
  assert.equal(d.merged_into, KEEP, 'absorvido marcado, não apagado');
  const m = (await db.query('SELECT absorbed_snapshot->>$2 n, actor FROM public.crm_client_merges WHERE absorbed_client_id=$1', [DUP, 'name'])).rows[0];
  assert.deepEqual(m, { n: 'Maria S.', actor: OWNER });
});

test('repetição e prévia desatualizada: mesma chave não refaz; mudança após a prévia exige nova conferência', async () => {
  const db = await setup();
  const p = await preview(db);
  await db.query(`UPDATE public.clients SET email='mudou@x.com' WHERE id=$1`, [DUP]);
  assert.match(await db.rejects(OWNER, 'SELECT public.crm_merge_clients($1,$2,$3,$4,$5)', [SALON, KEEP, DUP, p.version, 'merge_key_000000000002']), /stale_preview/);
  const p2 = await preview(db);
  const r1 = await merge(db, p2.version, 'merge_key_000000000002');
  const r2 = await merge(db, p2.version, 'merge_key_000000000002');
  assert.equal(r2.duplicate, true);
  assert.equal(r2.merge_id, r1.merge_id);
  assert.match(await db.rejects(OWNER, 'SELECT public.crm_merge_clients($1,$2,$3,$4,$5)', [SALON, KEEP, OTHERP, p2.version, 'merge_key_000000000002']), /request_key_reused/);
  assert.match(await db.rejects(OWNER, 'SELECT public.crm_merge_preview($1,$2,$3)', [SALON, KEEP, DUP]), /already_merged/);
});

test('falha no meio não deixa fusão parcial', async () => {
  const db = await setup();
  await seedHistory(db);
  const p = await preview(db);
  // força erro no fim (registro de auditoria) depois de mover tudo
  await db.exec(`CREATE FUNCTION public.boom() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'falha simulada'; END $$;
    CREATE TRIGGER boom BEFORE INSERT ON public.crm_client_merges FOR EACH ROW EXECUTE FUNCTION public.boom();`);
  assert.match(await db.rejects(OWNER, 'SELECT public.crm_merge_clients($1,$2,$3,$4,$5)', [SALON, KEEP, DUP, p.version, 'merge_key_000000000003']), /falha simulada/);
  assert.equal((await db.query('SELECT count(*)::int n FROM public.appointments WHERE client_id=$1', [DUP])).rows[0].n, 1, 'agendamento continua no absorvido');
  assert.equal((await db.query('SELECT merged_into FROM public.clients WHERE id=$1', [DUP])).rows[0].merged_into, null);
  assert.deepEqual((await db.query('SELECT points FROM public.loyalty_points WHERE client_id=$1', [KEEP])).rows[0], { points: 30 });
});

test('marketing: opt-out vence; consentimento nunca é criado nem herdado do absorvido', async () => {
  const db = await setup();
  await db.query(`UPDATE public.clients SET marketing_consent_at=now() WHERE id=$1`, [DUP]);
  let r = await merge(db, (await preview(db)).version, 'merge_key_000000000004');
  assert.equal(r.duplicate, false);
  assert.deepEqual((await db.query('SELECT marketing_consent_at, marketing_opt_out FROM public.clients WHERE id=$1', [KEEP])).rows[0], { marketing_consent_at: null, marketing_opt_out: false });
  // principal com consentimento + outro com opt-out → opt-out
  await db.query(`UPDATE public.clients SET marketing_consent_at=now() WHERE id=$1`, [KEEP]);
  await db.query(`UPDATE public.clients SET marketing_opt_out=true WHERE id=$1`, [OTHERP]);
  const p = await preview(db, KEEP, OTHERP);
  assert.equal(p.conflicts.find((c) => c.type === 'marketing_preferences_differ').result, 'opt_out');
  r = await merge(db, p.version, 'merge_key_000000000005', KEEP, OTHERP);
  assert.deepEqual((await db.query('SELECT marketing_consent_at, marketing_opt_out FROM public.clients WHERE id=$1', [KEEP])).rows[0], { marketing_consent_at: null, marketing_opt_out: true });
});

test('delegações: vivas do absorvido são revogadas (não migram); entre os dois cadastros bloqueia; histórico preservado', async () => {
  const db = await setup();
  await db.query(`INSERT INTO public.client_relationships(salon_id, client_id, related_client_id, kind, can_book, receives_notices)
    VALUES ($1,$2,$3,'legal_guardian',true,true)`, [SALON, KID, DUP]);
  const id = (await one(db, PRO_USER, 'SELECT public.crm_delegation_request($1,$2,$3,$4,$5,$6) id', [SALON, KID, DUP, 'book', 'Documento conferido na recepção', IN30])).id;
  const { accept_code } = (await one(db, OWNER, 'SELECT public.crm_delegation_review($1,$2,true) r', [SALON, id])).r;
  await one(db, MOM, 'SELECT public.crm_delegation_accept($1) r', [accept_code]);
  const p = await preview(db);
  assert(p.conflicts.some((c) => c.type === 'delegations_will_be_revoked' && c.count === 1));
  await merge(db, p.version, 'merge_key_000000000006');
  const d = (await db.query('SELECT status, delegate_client_id, revoke_reason FROM public.crm_delegations WHERE id=$1', [id])).rows[0];
  assert.equal(d.status, 'revoked');
  assert.equal(d.delegate_client_id, DUP, 'não foi transferida para o principal');
  assert.match(await db.rejects(MOM, `SELECT public.delegated_slots($1,$2,$3,$4)`, [id, ANA, CORTE, '2030-01-01']), /delegation_not_usable/);
  // vínculo do absorvido foi recriado no principal, sem ampliar permissões
  assert.deepEqual((await db.query('SELECT related_client_id, can_book FROM public.client_relationships WHERE client_id=$1', [KID])).rows, [{ related_client_id: KEEP, can_book: true }]);
  // delegação viva entre os dois cadastros bloqueia
  const db2 = await setup();
  await db2.query(`INSERT INTO public.client_relationships(salon_id, client_id, related_client_id, kind, can_book) VALUES ($1,$2,$3,'legal_guardian',true)`, [SALON, KEEP, DUP]);
  await one(db2, PRO_USER, 'SELECT public.crm_delegation_request($1,$2,$3,$4,$5,$6) id', [SALON, KEEP, DUP, 'book', 'Documento conferido na recepção', IN30]);
  const p2 = await preview(db2);
  assert.equal(p2.blocked, true);
  assert.match(await db2.rejects(OWNER, 'SELECT public.crm_merge_clients($1,$2,$3,$4,$5)', [SALON, KEEP, DUP, p2.version, 'merge_key_000000000007']), /merge_blocked/);
});

test('isolamento e permissões: outro salão, profissional e anônimo não fundem; cliente de outro salão recusado', async () => {
  const db = await setup();
  assert.match(await db.rejects(OWNER, 'SELECT public.crm_merge_preview($1,$2,$3)', [SALON, KEEP, FOREIGN]), /client_not_found/);
  assert.match(await db.rejects(OTHER, 'SELECT public.crm_merge_preview($1,$2,$3)', [SALON, KEEP, DUP]), /forbidden/);
  assert.match(await db.rejects(PRO_USER, 'SELECT public.crm_merge_clients($1,$2,$3,$4,$5)', [SALON, KEEP, DUP, 'x', 'merge_key_000000000008']), /forbidden/);
  assert.match(await db.rejects(null, 'SELECT public.crm_merge_preview($1,$2,$3)', [SALON, KEEP, DUP]), /permission denied/);
  assert.match(await db.rejects(OWNER, 'SELECT * FROM public.crm_client_merges'), /permission denied/);
});

test('toda referência a clients está mapeada (FK nova sem regra bloqueia a fusão)', async () => {
  const db = await setup();
  const unmapped = (await db.query(`SELECT l.tbl, l.col FROM public.crm_merge_live_references() l
     WHERE NOT EXISTS (SELECT 1 FROM public.crm_merge_reference_map() m WHERE m.tbl = l.tbl AND m.col = l.col)`)).rows;
  assert.deepEqual(unmapped, []);
  await db.query(`CREATE TABLE public.nova_ref(id serial PRIMARY KEY, client_id uuid REFERENCES public.clients(id))`);
  const p = await preview(db);
  assert.equal(p.blocked, true);
  assert(p.conflicts.some((c) => c.type === 'unknown_reference' && c.tables.includes('nova_ref.client_id')));
});

test('cadastro unido some das leituras normais (política restritiva), sem afetar quem não foi unido', async () => {
  const db = await setup();
  await db.exec(`ALTER TABLE public.clients ENABLE ROW LEVEL SECURITY;
    CREATE POLICY owner_read ON public.clients FOR SELECT TO authenticated USING (EXISTS (SELECT 1 FROM public.salons s WHERE s.id = salon_id AND s.owner_id = auth.uid()));`);
  const before = (await db.as(OWNER, 'SELECT count(*)::int n FROM public.clients')).rows[0].n;
  await merge(db, (await preview(db)).version, 'merge_key_000000000009');
  assert.equal((await db.as(OWNER, 'SELECT count(*)::int n FROM public.clients')).rows[0].n, before - 1);
  assert.equal((await db.as(OWNER, 'SELECT count(*)::int n FROM public.clients WHERE id=$1', [DUP])).rows[0].n, 0);
  const h = (await one(db, OWNER, 'SELECT public.crm_merge_history($1) h', [SALON])).h;
  assert.equal(h[0].absorbed_name, 'Maria S.', 'histórico da fusão continua legível');
});
