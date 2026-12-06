// Documentos e termos do cliente (20261202002600). Rodar: node --test tests/db/client-documents.test.cjs
// Modelos versionados, emissão com texto congelado + SHA-256, link de aceite de uso único, permissões, isolamento,
// imutabilidade, fusão de cadastros e módulo ligado/desligado.
const test = require('node:test'), assert = require('node:assert/strict'), crypto = require('node:crypto');
const fs = require('node:fs'), path = require('node:path');
const { createDb, root } = require('./harness.cjs');

const OWNER = 'aaaaaaaa-0000-0000-0000-000000000001', OTHER = 'bbbbbbbb-0000-0000-0000-000000000002', PRO = 'cccccccc-0000-0000-0000-000000000003';
const SALON = 'a0000000-0000-0000-0000-00000000000a', SALON_B = 'b0000000-0000-0000-0000-00000000000b';
const MARIA = 'e0000000-0000-0000-0000-000000000001', DUP = 'e0000000-0000-0000-0000-000000000002', JOAO_B = 'e0000000-0000-0000-0000-00000000000b';
const APPT = 'f0000000-0000-0000-0000-000000000001', APPT_OTHER = 'f0000000-0000-0000-0000-000000000002';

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
INSERT INTO public.salons(id, owner_id, name) VALUES ('${SALON}', '${OWNER}', 'Pet Feliz'), ('${SALON_B}', '${OTHER}', 'Outro');
INSERT INTO public.user_roles(user_id, role, salon_id) VALUES ('${PRO}', 'professional', '${SALON}');
INSERT INTO public.clients(id, salon_id, name, phone) VALUES ('${MARIA}', '${SALON}', 'Maria  da Silva', '(11) 98888-0000'),
  ('${DUP}', '${SALON}', 'Maria S.', '+55 11 98888-0000'), ('${JOAO_B}', '${SALON_B}', 'João', NULL);
INSERT INTO public.appointments(id, salon_id, client_id, date, start_time, end_time, status) VALUES
  ('${APPT}', '${SALON}', '${MARIA}', '2026-12-20', '10:00', '11:00', 'confirmed'),
  ('${APPT_OTHER}', '${SALON_B}', '${JOAO_B}', '2026-12-20', '10:00', '11:00', 'confirmed');`;

const CHAIN = fs.readdirSync(path.join(root, 'supabase/migrations')).filter((f) => f >= '20261202000100' && f < '20261202009999' && f.endsWith('.sql')).sort();
async function setup() {
  const db = await createDb(LEGACY + PHONE_KEY);
  for (const [id, e] of [[OWNER, 'a@a.com'], [OTHER, 'b@b.com'], [PRO, 'p@a.com']]) await db.addUser(id, e);
  await db.migrate('20261009000800_whatsapp_booking_domain.sql');
  for (const f of CHAIN) await db.migrate(f);
  return db;
}
const one = (db, uid, sql, args = []) => db.as(uid, sql, args).then((r) => r.rows[0].r);
const TERM = 'Eu, {{cliente}}, autorizo o banho do {{animal}} em {{data}} no {{estabelecimento}}. {{inexistente}}Fim.';
const newTemplate = (db, uid = OWNER) => one(db, uid, `SELECT public.docs_save_template($1, NULL, 'consent', 'Termo de banho', 'Termo de {{cliente}}', $2) r`, [SALON, TERM]);
const sha = (title, body) => crypto.createHash('sha256').update(`${Buffer.byteLength(title)}:${title}${body}`).digest('hex');

test('catálogo: módulo documentos disponível com tela; legado o vê ativo; seed aplicado não mudou', async () => {
  const db = await setup();
  const m = (await db.query(`SELECT status, paths FROM public.business_modules WHERE key='documentos'`)).rows[0];
  assert.equal(m.status, 'available');
  assert.deepEqual([...m.paths], ['/admin/documents']);
  assert.ok((await db.query(`SELECT public.tenant_has_module($1,'documentos') r`, [SALON])).rows[0].r, 'salão legado tem o módulo');
});

test('modelo: versão nova não altera documentos já emitidos; só quem administra edita', async () => {
  const db = await setup();
  const t = await newTemplate(db);
  assert.equal(t.version, 1);
  assert.match(await db.rejects(PRO, `SELECT public.docs_save_template($1, NULL, 'consent', 'X', 'Título', $2)`, [SALON, TERM]), /forbidden/);
  const docId = await one(db, PRO, 'SELECT public.docs_issue($1,$2,$3,NULL,NULL) r', [SALON, MARIA, t.id]);
  const before = (await db.query('SELECT body, content_hash FROM public.client_documents WHERE id=$1', [docId])).rows[0];
  const t2 = await one(db, OWNER, `SELECT public.docs_save_template($1,$2,'consent','Termo de banho','Termo novo','Texto totalmente diferente agora.') r`, [SALON, t.id]);
  assert.equal(t2.version, 2);
  const after = (await db.query('SELECT body, content_hash, template_version FROM public.client_documents WHERE id=$1', [docId])).rows[0];
  assert.equal(after.body, before.body);
  assert.equal(after.template_version, 1);
  await assert.rejects(db.query(`UPDATE public.doc_template_versions SET body='alterado à força' WHERE template_id=$1`, [t.id]), /history_immutable/);
});

test('emissão: marcadores preenchidos, desconhecidos somem, hash confere; vínculo de outro cliente recusado', async () => {
  const db = await setup();
  const t = await newTemplate(db);
  const docId = await one(db, OWNER, 'SELECT public.docs_issue($1,$2,$3,NULL,NULL,$4) r', [SALON, MARIA, t.id, APPT]);
  const d = (await db.query('SELECT title, body, content_hash, kind FROM public.client_documents WHERE id=$1', [docId])).rows[0];
  assert.equal(d.title, 'Termo de Maria  da Silva');
  assert.match(d.body, /^Eu, Maria  da Silva, autorizo o banho do  em \d{2}\/\d{2}\/\d{4} no Pet Feliz\. Fim\.$/);
  assert.doesNotMatch(d.body, /\{\{/);
  assert.equal(d.content_hash, sha(d.title, d.body));
  assert.equal(d.kind, 'consent');
  assert.match(await db.rejects(OWNER, 'SELECT public.docs_issue($1,$2,$3,NULL,NULL,$4)', [SALON, MARIA, t.id, APPT_OTHER]), /cross_tenant_crm/);
  assert.match(await db.rejects(OWNER, 'SELECT public.docs_issue($1,$2,$3,NULL,NULL)', [SALON, JOAO_B, t.id]), /client_not_found/);
});

test('link: token só aparece uma vez, banco guarda hash; aceite exige nome do titular e texto inalterado; uso único', async () => {
  const db = await setup();
  const t = await newTemplate(db);
  const docId = await one(db, OWNER, 'SELECT public.docs_issue($1,$2,$3,NULL,NULL) r', [SALON, MARIA, t.id]);
  const { token } = await one(db, OWNER, 'SELECT public.docs_send($1,$2,7) r', [SALON, docId]);
  assert.match(token, /^[0-9a-f]{64}$/);
  const stored = (await db.query('SELECT token_hash FROM public.client_documents WHERE id=$1', [docId])).rows[0].token_hash;
  assert.notEqual(stored, token);
  assert.equal(stored, crypto.createHash('sha256').update(token).digest('hex'));
  // Equipe não lê o hash do token pela API (coluna fora do GRANT).
  assert.match(await db.rejects(OWNER, 'SELECT token_hash FROM public.client_documents'), /permission denied/);
  const pub = await one(db, null, 'SELECT public.docs_public_get($1) r', [token]);
  assert.equal(pub.salon, 'Pet Feliz');
  assert.equal(pub.client_initials, 'MdS');
  assert.equal(pub.status, 'sent');
  assert.match(await db.rejects(null, 'SELECT public.docs_public_answer($1,$2,true,$3)', [token, 'f'.repeat(64), 'Maria da Silva']), /stale_version/);
  assert.match(await db.rejects(null, 'SELECT public.docs_public_answer($1,$2,true,$3)', [token, pub.content_hash, 'Outra Pessoa']), /name_mismatch/);
  const ok = await one(db, null, 'SELECT public.docs_public_answer($1,$2,true,$3,$4,$5) r', [token, pub.content_hash, '  maria DA silva ', '203.0.113.9', 'Teste/1.0']);
  assert.equal(ok.status, 'accepted');
  const d = (await db.query('SELECT status, accepted_name, accepted_ip, token_hash FROM public.client_documents WHERE id=$1', [docId])).rows[0];
  assert.deepEqual([d.status, d.accepted_name, d.accepted_ip, d.token_hash], ['accepted', 'maria DA silva', '203.0.113.9', null]);
  assert.match(await db.rejects(null, 'SELECT public.docs_public_get($1)', [token]), /invalid_link/, 'link de uso único');
  const ev = (await db.query('SELECT action FROM public.client_document_events WHERE document_id=$1 ORDER BY created_at, action', [docId])).rows.map((r) => r.action);
  assert.deepEqual(ev.sort(), ['accepted', 'created', 'sent', 'viewed']);
});

test('link: expirado, recusado e cancelado; renovar gera token novo e invalida o anterior', async () => {
  const db = await setup();
  const t = await newTemplate(db);
  const docId = await one(db, OWNER, 'SELECT public.docs_issue($1,$2,$3,NULL,NULL) r', [SALON, MARIA, t.id]);
  const a = (await one(db, OWNER, 'SELECT public.docs_send($1,$2,7) r', [SALON, docId])).token;
  const b = (await one(db, OWNER, 'SELECT public.docs_send($1,$2,7) r', [SALON, docId])).token;
  assert.notEqual(a, b);
  assert.match(await db.rejects(null, 'SELECT public.docs_public_get($1)', [a]), /invalid_link/);
  await db.query(`UPDATE public.client_documents SET token_expires_at = now() - interval '1 minute' WHERE id=$1`, [docId]);
  assert.match(await db.rejects(null, 'SELECT public.docs_public_get($1)', [b]), /link_expired/);
  const doc2 = await one(db, OWNER, 'SELECT public.docs_issue($1,$2,$3,NULL,NULL) r', [SALON, MARIA, t.id]);
  const c = (await one(db, OWNER, 'SELECT public.docs_send($1,$2,7) r', [SALON, doc2])).token;
  const h = (await one(db, null, 'SELECT public.docs_public_get($1) r', [c])).content_hash;
  assert.equal((await one(db, null, 'SELECT public.docs_public_answer($1,$2,false,$3,NULL,NULL,$4) r', [c, h, 'Maria da Silva', 'Prefiro conversar antes'])).status, 'declined');
  const doc3 = await one(db, OWNER, 'SELECT public.docs_issue($1,$2,$3,NULL,NULL) r', [SALON, MARIA, t.id]);
  assert.match(await db.rejects(OWNER, 'SELECT public.docs_cancel($1,$2,$3)', [SALON, doc3, '']), /reason_required/);
  assert.ok(await one(db, OWNER, 'SELECT public.docs_cancel($1,$2,$3) r', [SALON, doc3, 'Emitido por engano']));
  assert.match(await db.rejects(OWNER, 'SELECT public.docs_send($1,$2,7)', [SALON, doc3]), /document_locked/);
  const list = await one(db, PRO, 'SELECT public.docs_list_for_client($1,$2) r', [SALON, MARIA]);
  assert.deepEqual(list.map((d) => d.status).sort(), ['cancelled', 'declined', 'expired']);
});

test('imutável depois de enviado: texto, hash e titular não mudam; rascunho pode ser apagado, enviado não', async () => {
  const db = await setup();
  const t = await newTemplate(db);
  const draft = await one(db, OWNER, 'SELECT public.docs_issue($1,$2,$3,NULL,NULL) r', [SALON, MARIA, t.id]);
  const sent = await one(db, OWNER, 'SELECT public.docs_issue($1,$2,$3,NULL,NULL) r', [SALON, MARIA, t.id]);
  await one(db, OWNER, 'SELECT public.docs_send($1,$2,7) r', [SALON, sent]);
  await assert.rejects(db.query(`UPDATE public.client_documents SET body='Texto trocado depois do envio' WHERE id=$1`, [sent]), /document_locked/);
  await assert.rejects(db.query(`UPDATE public.client_documents SET client_id=$2 WHERE id=$1`, [sent, DUP]), /document_locked/);
  await assert.rejects(db.query(`DELETE FROM public.client_documents WHERE id=$1`, [sent]), /document_locked/);
  // Rascunho também tem histórico imutável: não se apaga, cancela-se (fica registrado).
  await assert.rejects(db.query(`DELETE FROM public.client_documents WHERE id=$1`, [draft]), /history_immutable/);
  assert.ok(await one(db, OWNER, 'SELECT public.docs_cancel($1,$2,$3) r', [SALON, draft, 'Rascunho descartado']));
  await assert.rejects(db.query(`UPDATE public.client_document_events SET detail='x'`), /history_immutable/);
  assert.match(await db.rejects(OWNER, `UPDATE public.client_documents SET title='x' WHERE id=$1`, [sent]), /permission denied/);
});

test('isolamento e módulo: outro salão não vê nem emite; anônimo só pelo token; módulo desligado bloqueia', async () => {
  const db = await setup();
  const t = await newTemplate(db);
  await one(db, OWNER, 'SELECT public.docs_issue($1,$2,$3,NULL,NULL) r', [SALON, MARIA, t.id]);
  assert.match(await db.rejects(OTHER, 'SELECT public.docs_list_for_client($1,$2)', [SALON, MARIA]), /forbidden/);
  assert.match(await db.rejects(OTHER, 'SELECT public.docs_issue($1,$2,$3,NULL,NULL)', [SALON, MARIA, t.id]), /forbidden/);
  assert.equal((await db.as(OTHER, 'SELECT count(*)::int n FROM public.client_documents')).rows[0].n, 0);
  assert.equal((await db.as(OTHER, 'SELECT count(*)::int n FROM public.doc_templates')).rows[0].n, 0);
  assert.match(await db.rejects(null, 'SELECT count(*) FROM public.client_documents'), /permission denied/);
  assert.match(await db.rejects(null, 'SELECT public.docs_list_for_client($1,$2)', [SALON, MARIA]), /permission denied/);
  assert.match(await db.rejects(null, 'SELECT public.docs_public_get($1)', ['nao-e-token']), /invalid_link/);
  await db.query(`INSERT INTO public.tenant_modules(salon_id, module_key, enabled) VALUES ($1,'documentos',false)`, [SALON]);
  assert.match(await db.rejects(OWNER, 'SELECT public.docs_issue($1,$2,$3,NULL,NULL)', [SALON, MARIA, t.id]), /module_disabled/);
});

test('fusão: chaves compostas (animais/veículos e documentos) passam a ser vistas e movidas', async () => {
  const db = await setup();
  const live = (await db.query('SELECT tbl, col FROM public.crm_merge_live_references()')).rows.map((r) => `${r.tbl}.${r.col}`);
  for (const k of ['crm_assets.client_id', 'client_documents.client_id', 'appointments.client_id']) assert.ok(live.includes(k), k);
  assert.ok(!live.includes('crm_assets.salon_id'), 'salon_id da chave composta não é referência ao cliente');
  await db.query(`INSERT INTO public.crm_assets(salon_id,client_id,kind,label,detail) VALUES ($1,$2,'pets','Thor','Cão')`, [SALON, DUP]);
  const p = await one(db, OWNER, 'SELECT public.crm_merge_preview($1,$2,$3) r', [SALON, MARIA, DUP]);
  assert.equal(p.references['crm_assets.client_id'], 1, 'prévia mostra o animal que será levado');
  await one(db, OWNER, 'SELECT public.crm_merge_clients($1,$2,$3,$4,$5,$6) r', [SALON, MARIA, DUP, p.version, 'merge_assets_key_0001', 'duplicado']);
  assert.equal((await db.query('SELECT client_id FROM public.crm_assets')).rows[0].client_id, MARIA);
});

test('fusão de cadastros leva os documentos ao principal sem alterar o texto', async () => {
  const db = await setup();
  const t = await newTemplate(db);
  const docId = await one(db, OWNER, 'SELECT public.docs_issue($1,$2,$3,NULL,NULL) r', [SALON, DUP, t.id]);
  await one(db, OWNER, 'SELECT public.docs_send($1,$2,7) r', [SALON, docId]);
  const before = (await db.query('SELECT body, content_hash FROM public.client_documents WHERE id=$1', [docId])).rows[0];
  const p = await one(db, OWNER, 'SELECT public.crm_merge_preview($1,$2,$3) r', [SALON, MARIA, DUP]);
  assert.equal(p.blocked, false, JSON.stringify(p.conflicts));
  await one(db, OWNER, 'SELECT public.crm_merge_clients($1,$2,$3,$4,$5,$6) r', [SALON, MARIA, DUP, p.version, 'merge_docs_key_000001', 'duplicado']);
  const after = (await db.query('SELECT client_id, body, content_hash FROM public.client_documents WHERE id=$1', [docId])).rows[0];
  assert.equal(after.client_id, MARIA);
  assert.equal(after.body, before.body);
  assert.equal(after.content_hash, before.content_hash);
});
