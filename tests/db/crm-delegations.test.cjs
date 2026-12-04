// CRM — delegação verificada (20261202002100). Rodar: node --test tests/db/crm-delegations.test.cjs
// Cadeia completa de migrations na ordem de produção (mesmo LEGACY de crm-batch-chain).
const test = require('node:test'), assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path');
const { createDb, root } = require('./harness.cjs');

const OWNER = 'aaaaaaaa-0000-0000-0000-000000000001', OTHER = 'bbbbbbbb-0000-0000-0000-000000000002', PRO_USER = 'cccccccc-0000-0000-0000-000000000003';
const MOM = 'dddddddd-0000-0000-0000-000000000004', STRANGER = 'eeeeeeee-0000-0000-0000-000000000005', UNCONFIRMED = 'ffffffff-0000-0000-0000-000000000006';
const SALON = 'a0000000-0000-0000-0000-00000000000a', SALON_B = 'b0000000-0000-0000-0000-00000000000b';
const ANA = 'c0000000-0000-0000-0000-000000000001', CORTE = 'd0000000-0000-0000-0000-000000000001';
const KID = 'e0000000-0000-0000-0000-000000000001', MARIA = 'e0000000-0000-0000-0000-000000000002', PAI = 'e0000000-0000-0000-0000-000000000003';
const KID_B = 'e0000000-0000-0000-0000-00000000000b', MARIA_B = 'e0000000-0000-0000-0000-00000000000c';
const DAY = new Date(Date.now() + 3 * 86400000).toISOString().slice(0, 10);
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
GRANT SELECT, INSERT, UPDATE ON public.appointments TO anon, authenticated;
GRANT SELECT ON public.salons, public.services, public.professionals TO anon, authenticated;
GRANT SELECT ON public.clients TO authenticated; -- equivalente à leitura do dono em produção (gatilho legado lê clients)
INSERT INTO public.salons(id, owner_id, name) VALUES ('${SALON}', '${OWNER}', 'Clínica A'), ('${SALON_B}', '${OTHER}', 'Clínica B');
INSERT INTO public.user_roles(user_id, role, salon_id) VALUES ('${PRO_USER}', 'professional', '${SALON}');
INSERT INTO public.professionals(id, salon_id, name) VALUES ('${ANA}', '${SALON}', 'Ana');
INSERT INTO public.services(id, salon_id, name, price, duration_minutes) VALUES ('${CORTE}', '${SALON}', 'Consulta', 80, 30);
-- O filho não tem telefone; a mãe e o pai compartilham o mesmo número (telefone NÃO identifica quem age).
INSERT INTO public.clients(id, salon_id, name, phone) VALUES
  ('${KID}', '${SALON}', 'Pedro Lima', NULL), ('${MARIA}', '${SALON}', 'Maria Lima', '(11) 98888-0000'), ('${PAI}', '${SALON}', 'João Lima', '(11) 98888-0000'),
  ('${KID_B}', '${SALON_B}', 'Pedro Lima', NULL), ('${MARIA_B}', '${SALON_B}', 'Maria Lima', '(11) 98888-0000');`;

const CHAIN = fs.readdirSync(path.join(root, 'supabase/migrations')).filter((f) => f >= '20261202000100' && f < '20261202009999' && f.endsWith('.sql')).sort();

async function setup() {
  const db = await createDb(LEGACY + PHONE_KEY);
  for (const [id, e] of [[OWNER, 'a@a.com'], [OTHER, 'b@b.com'], [PRO_USER, 'p@a.com'], [MOM, 'maria@x.com'], [STRANGER, 's@x.com']]) await db.addUser(id, e);
  await db.addUser(UNCONFIRMED, 'u@x.com', false);
  await db.migrate('20261009000800_whatsapp_booking_domain.sql');
  for (const f of CHAIN) await db.migrate(f);
  // Vínculo: Maria é responsável legal do Pedro, pode agendar e recebe avisos.
  for (const [s, k, m] of [[SALON, KID, MARIA], [SALON_B, KID_B, MARIA_B]]) {
    await db.query(`INSERT INTO public.client_relationships(salon_id, client_id, related_client_id, kind, can_book, receives_notices)
      VALUES ($1,$2,$3,'legal_guardian',true,true)`, [s, k, m]);
  }
  return db;
}
const one = (db, uid, sql, args = []) => db.as(uid, sql, args).then((r) => r.rows[0]);
const request = (db, scope = 'book', uid = PRO_USER, expires = IN30) => one(db, uid,
  'SELECT public.crm_delegation_request($1,$2,$3,$4,$5,$6) id', [SALON, KID, MARIA, scope, 'Mãe apresentou RG e certidão na recepção em 04/12', expires]).then((r) => r.id);
const approve = (db, id) => one(db, OWNER, 'SELECT public.crm_delegation_review($1,$2,true,$3) r', [SALON, id, 'conferido']).then((r) => r.r);
const accept = (db, uid, code) => one(db, uid, 'SELECT public.crm_delegation_accept($1) r', [code]).then((r) => r.r);
const book = (db, uid, id, start = '10:00', key = 'web_delegado_000000000001') =>
  one(db, uid, 'SELECT public.delegated_book($1,$2,$3,$4,$5,$6) r', [id, ANA, CORTE, DAY, start, key]).then((r) => r.r);
async function activeGrant(db, scope = 'book') { const id = await request(db, scope); const { accept_code } = await approve(db, id); await accept(db, MOM, accept_code); return id; }

test('ciclo completo: pedido → aprovação (código único) → aceite pela conta → agenda pela grade oficial, vinculado ao representado', async () => {
  const db = await setup();
  const id = await request(db);
  assert.match(await db.rejects(MOM, 'SELECT public.delegated_slots($1,$2,$3,$4)', [id, ANA, CORTE, DAY]), /delegation_not_usable/, 'pendente não age');
  const rev = await approve(db, id);
  assert.match(rev.accept_code, /^[0-9A-F]{12}$/);
  assert.match(await db.rejects(MOM, 'SELECT public.delegated_slots($1,$2,$3,$4)', [id, ANA, CORTE, DAY]), /delegation_not_usable/, 'aprovação sozinha não ativa');
  const stored = (await db.query('SELECT accept_code_hash FROM public.crm_delegations WHERE id=$1', [id])).rows[0].accept_code_hash;
  assert.notEqual(stored, rev.accept_code, 'banco guarda só o hash');
  assert.deepEqual(await accept(db, MOM, rev.accept_code.toLowerCase()), { ok: true, delegation_id: id, scope: 'book' });
  assert.equal((await accept(db, STRANGER, rev.accept_code)).ok, false, 'código é de uso único');
  const slots = (await one(db, MOM, 'SELECT public.delegated_slots($1,$2,$3,$4) s', [id, ANA, CORTE, DAY])).s;
  assert(slots.includes('10:00'));
  // Pedro não tem telefone; Maria só tem "book" ativo, então não há contato autorizado.
  assert.match(await db.rejects(MOM, 'SELECT public.delegated_book($1,$2,$3,$4,$5,$6)', [id, ANA, CORTE, DAY, '10:00', 'web_delegado_000000000001']), /contact_phone_required/);
  await db.query(`UPDATE public.clients SET phone='(11) 97777-1111' WHERE id=$1`, [KID]);
  const r = await book(db, MOM, id);
  const a = (await db.query('SELECT client_id, final_price::float p, status::text s FROM public.appointments WHERE id=$1', [r.id])).rows[0];
  assert.deepEqual(a, { client_id: KID, p: 80, s: 'pending' });
  assert.equal((await book(db, MOM, id)).duplicate, true, 'mesma chave não duplica');
  assert(!(await one(db, MOM, 'SELECT public.delegated_slots($1,$2,$3,$4) s', [id, ANA, CORTE, DAY])).s.includes('10:00'));
  const ev = (await db.query('SELECT action, actor FROM public.crm_delegation_events WHERE delegation_id=$1 ORDER BY id', [id])).rows;
  assert.deepEqual(ev.map((e) => e.action), ['requested', 'approved', 'accepted', 'booked']);
  assert.equal(ev.at(-1).actor, MOM, 'registra quem agiu');
  assert.equal((await one(db, MOM, 'SELECT public.delegated_upcoming($1) u', [id])).u.length, 1);
});

test('pendente, rejeitada, vencida e revogada não permitem agir — inclusive com a tela já aberta', async () => {
  const db = await setup();
  await db.query(`UPDATE public.clients SET phone='(11) 97777-1111' WHERE id=$1`, [KID]);
  const id = await activeGrant(db);
  assert(Array.isArray((await one(db, MOM, 'SELECT public.delegated_slots($1,$2,$3,$4) s', [id, ANA, CORTE, DAY])).s));
  // gestor revoga enquanto a tela da mãe está aberta: a ação seguinte é recusada
  assert.match(await db.rejects(OWNER, 'SELECT public.crm_delegation_revoke($1,$2)', [id, '']), /reason_required/);
  await one(db, OWNER, 'SELECT public.crm_delegation_revoke($1,$2) r', [id, 'Guarda alterada']);
  assert.match(await db.rejects(MOM, 'SELECT public.delegated_book($1,$2,$3,$4,$5,$6)', [id, ANA, CORTE, DAY, '11:00', 'web_delegado_000000000002']), /delegation_not_usable/);
  assert.deepEqual((await one(db, MOM, 'SELECT public.my_delegations() m')).m, []);
  // nova concessão, depois vencida
  const id2 = await activeGrant(db);
  await db.query(`UPDATE public.crm_delegations SET starts_at = now() - interval '10 days', expires_at = now() - interval '1 minute' WHERE id=$1`, [id2]);
  assert.match(await db.rejects(MOM, 'SELECT public.delegated_slots($1,$2,$3,$4)', [id2, ANA, CORTE, DAY]), /delegation_not_usable/);
  const listed = (await one(db, OWNER, 'SELECT public.crm_delegations_for_client($1,$2) l', [SALON, KID])).l;
  assert.equal(listed.find((x) => x.id === id2).status, 'expired');
  // rejeitada
  await db.query(`UPDATE public.crm_delegations SET status='revoked' WHERE id=$1`, [id2]);
  const id3 = await request(db);
  assert.equal((await one(db, OWNER, 'SELECT public.crm_delegation_review($1,$2,false,$3) r', [SALON, id3, 'sem documento'])).r.status, 'rejected');
  assert.match(await db.rejects(OWNER, 'SELECT public.crm_delegation_review($1,$2,true)', [SALON, id3]), /delegation_closed/);
});

test('o vínculo é conferido a cada uso: desmarcar "pode agendar" ou apagar o vínculo derruba a concessão ativa', async () => {
  const db = await setup();
  const id = await activeGrant(db);
  await db.query(`UPDATE public.client_relationships SET can_book=false WHERE client_id=$1`, [KID]);
  assert.match(await db.rejects(MOM, 'SELECT public.delegated_slots($1,$2,$3,$4)', [id, ANA, CORTE, DAY]), /delegation_not_usable/);
  await db.query(`UPDATE public.client_relationships SET can_book=true WHERE client_id=$1`, [KID]);
  assert(Array.isArray((await one(db, MOM, 'SELECT public.delegated_slots($1,$2,$3,$4) s', [id, ANA, CORTE, DAY])).s));
  await db.query(`DELETE FROM public.client_relationships WHERE client_id=$1`, [KID]);
  assert.match(await db.rejects(MOM, 'SELECT public.delegated_slots($1,$2,$3,$4)', [id, ANA, CORTE, DAY]), /delegation_not_usable/);
});

test('identidade: só a conta que aceitou age; telefone igual (pai) não identifica; conta sem e-mail confirmado não aceita', async () => {
  const db = await setup();
  const id = await request(db);
  const { accept_code } = await approve(db, id);
  assert.match(await db.rejects(UNCONFIRMED, 'SELECT public.crm_delegation_accept($1)', [accept_code]), /verified_account_required/);
  assert.match(await db.rejects(null, 'SELECT public.crm_delegation_accept($1)', [accept_code]), /permission denied/);
  await accept(db, MOM, accept_code);
  // outra conta (mesmo que fosse o pai, com o mesmo telefone) não usa a concessão
  for (const uid of [STRANGER, OWNER, PRO_USER]) {
    assert.match(await db.rejects(uid, 'SELECT public.delegated_slots($1,$2,$3,$4)', [id, ANA, CORTE, DAY]), /delegation_not_usable/);
  }
  // pedido para o pai sem vínculo próprio é recusado, mesmo com o telefone igual ao da mãe
  assert.match(await db.rejects(PRO_USER, 'SELECT public.crm_delegation_request($1,$2,$3,$4,$5,$6)', [SALON, KID, PAI, 'book', 'Pai diz que é responsável', IN30]), /relationship_required/);
});

test('finalidade e IDs não ampliam acesso: "book" não lê avisos, "notices" não agenda, outro salão não reutiliza', async () => {
  const db = await setup();
  const bookId = await activeGrant(db, 'book');
  assert.deepEqual((await one(db, MOM, 'SELECT public.delegated_notices() n')).n, [], 'sem concessão "notices", nenhum aviso');
  const noticesId = await activeGrant(db, 'notices');
  assert.match(await db.rejects(MOM, 'SELECT public.delegated_slots($1,$2,$3,$4)', [noticesId, ANA, CORTE, DAY]), /delegation_not_usable/);
  // concessão do salão A usada contra dados do salão B: as funções usam o salão da concessão, nunca o do pedido
  const svc = (await one(db, MOM, 'SELECT public.delegated_services($1) s', [bookId])).s;
  assert.deepEqual(svc.services.map((x) => x.name), ['Consulta']);
  // pedido no salão B por profissional do salão A
  assert.match(await db.rejects(PRO_USER, 'SELECT public.crm_delegation_request($1,$2,$3,$4,$5,$6)', [SALON_B, KID_B, MARIA_B, 'book', 'Tentativa de outro salão', IN30]), /forbidden/);
  // cliente de outro salão no pedido do salão A
  assert.match(await db.rejects(PRO_USER, 'SELECT public.crm_delegation_request($1,$2,$3,$4,$5,$6)', [SALON, KID_B, MARIA, 'book', 'IDs trocados no payload', IN30]), /client_not_found/);
  // sem acesso direto às tabelas
  for (const uid of [MOM, OWNER]) assert.match(await db.rejects(uid, 'SELECT * FROM public.crm_delegations'), /permission denied/);
  assert.match(await db.rejects(MOM, `UPDATE public.crm_delegations SET status='active'`), /permission denied/);
});

test('avisos: caixa interna só com concessão "notices" válida; revogar some com os avisos; nada de financeiro', async () => {
  const db = await setup();
  await db.query(`UPDATE public.clients SET phone='(11) 97777-1111' WHERE id=$1`, [KID]);
  const noticesId = await activeGrant(db, 'notices');
  const appt = (await db.as(OWNER, `INSERT INTO public.appointments(salon_id, service_id, professional_id, client_id, client_name, date, start_time, end_time, status, price, final_price)
    VALUES ($1,$2,$3,$4,'Pedro Lima',$5,'14:00','14:30','confirmed',80,80) RETURNING id`, [SALON, CORTE, ANA, KID, DAY])).rows[0].id;
  await db.as(OWNER, `UPDATE public.appointments SET status='cancelled' WHERE id=$1`, [appt]);
  const n = (await one(db, MOM, 'SELECT public.delegated_notices() n')).n;
  assert.deepEqual(n.map((x) => x.kind).sort(), ['booked', 'cancelled']);
  assert.deepEqual(Object.keys(n[0]).sort(), ['created_at', 'date', 'kind', 'represented', 'service', 'start_time'], 'sem preço nem dados de pagamento');
  assert.equal(n[0].represented, 'Pedro');
  await one(db, MOM, 'SELECT public.crm_delegation_revoke($1,$2) r', [noticesId, 'Não quero mais']);
  assert.deepEqual((await one(db, MOM, 'SELECT public.delegated_notices() n')).n, []);
});

test('regras de pedido: evidência, prazo máximo, uma concessão viva por finalidade, tentativas de código limitadas', async () => {
  const db = await setup();
  assert.match(await db.rejects(PRO_USER, 'SELECT public.crm_delegation_request($1,$2,$3,$4,$5,$6)', [SALON, KID, MARIA, 'book', 'curto', IN30]), /evidence_required/);
  assert.match(await db.rejects(PRO_USER, 'SELECT public.crm_delegation_request($1,$2,$3,$4,$5,$6)', [SALON, KID, MARIA, 'book', 'Documento conferido na recepção', new Date(Date.now() + 400 * 86400000).toISOString()]), /invalid_expiration/);
  assert.match(await db.rejects(PRO_USER, 'SELECT public.crm_delegation_request($1,$2,$3,$4,$5,$6)', [SALON, KID, MARIA, 'finance', 'Documento conferido na recepção', IN30]), /invalid_scope/);
  await request(db);
  assert.match(await db.rejects(PRO_USER, 'SELECT public.crm_delegation_request($1,$2,$3,$4,$5,$6)', [SALON, KID, MARIA, 'book', 'Documento conferido na recepção', IN30]), /duplicate key/);
  assert.match(await db.rejects(PRO_USER, 'SELECT public.crm_delegation_review($1,$2,true)', [SALON, '00000000-0000-0000-0000-000000000000']), /forbidden/, 'profissional não aprova');
  for (let i = 0; i < 10; i++) assert.equal((await accept(db, STRANGER, `CHUTE${i}AAAAAA`)).ok, false);
  assert.match(await db.rejects(STRANGER, 'SELECT public.crm_delegation_accept($1)', ['QUALQUERCOISA']), /too_many_attempts/);
});
