// Núcleo multissegmento no Postgres real (PGlite): RLS entre tenants, provisionamento idempotente, legado intacto
// e paridade entre a regra SQL (tenant_active_modules) e a regra TS (activeModules). Rodar: node --test tests/db/multisegment.test.cjs
const test = require('node:test'), assert = require('node:assert/strict'), { execFileSync } = require('node:child_process'), path = require('node:path'), fs = require('node:fs');
const { createDb, root } = require('./harness.cjs');
const { loadTs } = require('../segments/load-ts.cjs');
const { SEGMENTS, SEGMENT_BY_KEY } = loadTs('src/features/segments/catalog.ts');
const { activeModules, defaultOverrides, LEGACY_PROFILE } = loadTs('src/features/segments/resolve.ts');

const OWNER_A = 'aaaaaaaa-0000-0000-0000-000000000001', OWNER_B = 'bbbbbbbb-0000-0000-0000-000000000002';
const ADMIN_A = 'aaaaaaaa-0000-0000-0000-000000000003', SUPER = 'cccccccc-0000-0000-0000-000000000004';
const SALON_A = 'a0000000-0000-0000-0000-00000000000a', SALON_B = 'b0000000-0000-0000-0000-00000000000b';

// Subconjunto das tabelas legadas de produção usado pelas funções novas.
const LEGACY = `
CREATE TABLE public.salons(id uuid PRIMARY KEY, owner_id uuid, name text, is_active boolean DEFAULT true);
CREATE TABLE public.user_roles(id uuid DEFAULT gen_random_uuid(), user_id uuid, role text, salon_id uuid, UNIQUE(user_id, role, salon_id));
CREATE TABLE public.services(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), salon_id uuid NOT NULL REFERENCES public.salons(id), name text NOT NULL,
  description text, price numeric NOT NULL DEFAULT 0, duration_minutes int NOT NULL DEFAULT 30, icon text, is_active boolean DEFAULT true);
CREATE TABLE public.super_admins(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), email text NOT NULL, user_id uuid, created_at timestamptz DEFAULT now());
CREATE FUNCTION public.is_super_admin() RETURNS boolean LANGUAGE sql AS $$ SELECT false $$;
GRANT SELECT ON public.salons, public.services TO authenticated;
INSERT INTO public.salons VALUES ('${SALON_A}', '${OWNER_A}', 'Salão A'), ('${SALON_B}', '${OWNER_B}', 'Clínica B');
INSERT INTO public.user_roles(user_id, role, salon_id) VALUES ('${ADMIN_A}', 'admin', '${SALON_A}'), ('${OWNER_A}', 'client', NULL);
INSERT INTO public.services(salon_id, name, price, duration_minutes) VALUES ('${SALON_A}', 'Corte feminino', 89.9, 60);`;

async function setup() {
  const db = await createDb(LEGACY);
  for (const [id, email] of [[OWNER_A, 'a@a.com'], [OWNER_B, 'b@b.com'], [ADMIN_A, 'adm@a.com'], [SUPER, 'root@af.com']]) await db.addUser(id, email);
  await db.query(`INSERT INTO public.super_admins(email, user_id) VALUES ('root@af.com', $1)`, [SUPER]);
  await db.migrate('20261202000100_super_admin_by_table.sql');
  await db.migrate('20261202000200_multisegment_core.sql');
  await db.migrate('20261202000300_multisegment_seed.sql');
  // Regra vigente de módulos (planos e liberação da plataforma): a paridade compara com a função atual, não com a da 0200.
  await db.migrate('20261202002500_segment_governance.sql');
  // O seed 0300 (já aplicado) fica congelado; módulos liberados depois mudam de status por migration própria.
  // Aplica aqui só os UPDATEs de catálogo dessas migrations, para comparar o banco com o catálogo TS atual.
  for (const f of fs.readdirSync(path.join(root, 'supabase/migrations')).filter((x) => x > '20261202000300' && x.endsWith('.sql')).sort()) {
    const sql = fs.readFileSync(path.join(root, 'supabase/migrations', f), 'utf8');
    for (const m of sql.matchAll(/^(?:ALTER TABLE public\.business_modules ADD COLUMN IF NOT EXISTS|UPDATE public\.business_modules SET)[\s\S]*?;$/gm)) await db.exec(m[0]);
    // Regra opt-in (2900): o patch da função de módulos ativos também precisa valer para a paridade.
    for (const m of sql.matchAll(/^DO \$p\$[\s\S]*?^END \$p\$;$/gm)) if (m[0].includes('tenant_active_modules')) await db.exec(m[0]);
    // Módulos criados depois do seed (ex.: comandas em 3600): catálogo, dependências e sugestões por segmento.
    for (const m of sql.matchAll(/^INSERT INTO public\.(?:business_modules|module_dependencies|segment_modules)[\s\S]*?;$/gm)) await db.exec(m[0]);
  }
  return db;
}
const rpc = async (db, uid, fn, args) => (await db.as(uid, `SELECT public.${fn} AS r`, args)).rows[0].r;
const provision = (db, uid, salon, primary, secondary = [], overrides = [], key = 'req-00000001', services = true) =>
  rpc(db, uid, 'provision_tenant($1,$2,$3,$4,$5,$6,$7)', [salon, primary, secondary, {}, JSON.stringify(overrides), services, key]);

test('seed gerado está em dia com o catálogo TS', () => {
  execFileSync(process.execPath, [path.join(root, 'scripts/gen-segment-seed.cjs'), '--check'], { stdio: 'pipe' });
});

test('catálogo: 25 segmentos e leitura pública (anon) sem escrita', async () => {
  const db = await setup();
  assert.equal((await db.as(null, 'SELECT count(*)::int n FROM public.business_segments')).rows[0].n, 25);
  assert.match(await db.rejects(null, `INSERT INTO public.business_segments(key,family,label) VALUES('x','beauty','X')`), /permission denied/);
  assert.match(await db.rejects(OWNER_A, `UPDATE public.business_modules SET status='available' WHERE key='prontuario'`), /permission denied/);
});

test('legado: salão sem segmento vê todos os módulos disponíveis de hoje (paridade SQL = TS)', async () => {
  const db = await setup();
  const sql = (await db.as('service', `SELECT public.tenant_active_modules('${SALON_A}') m`)).rows[0].m;
  const ts = [...activeModules(LEGACY_PROFILE)].sort();
  assert.deepEqual([...sql].sort(), ts);
  for (const k of ['cupons', 'whatsapp', 'galeria', 'fidelidade']) assert(sql.includes(k), k);
});

test('provisionamento: dono e admin do salão podem; outro dono e anônimo não', async () => {
  const db = await setup();
  assert.match(await db.rejects(OWNER_B, 'SELECT public.provision_tenant($1,$2,$3,$4,$5,$6,$7)', [SALON_A, 'barbearia', [], {}, '[]', true, 'req-intrusao1']), /forbidden/);
  assert.match(await db.rejects(null, 'SELECT public.provision_tenant($1,$2,$3,$4,$5,$6,$7)', [SALON_A, 'barbearia', [], {}, '[]', true, 'req-anonimo01']), /permission denied/);
  const r = await provision(db, ADMIN_A, SALON_A, 'barbearia');
  assert.equal(r.status, 'provisioned');
});

test('provisionamento: serviços sugeridos com preço 0, sem duplicar nome existente nem mexer em preço existente', async () => {
  const db = await setup();
  await db.query(`INSERT INTO public.services(salon_id,name,price,duration_minutes) VALUES ($1,'Corte',45,30)`, [SALON_A]);
  const r = await provision(db, OWNER_A, SALON_A, 'barbearia');
  assert.equal(r.services_created, SEGMENT_BY_KEY.barbearia.starterServices.length - 1, 'pula "Corte" que já existe');
  const rows = (await db.query(`SELECT name, price::float p, description FROM public.services WHERE salon_id=$1 ORDER BY name`, [SALON_A])).rows;
  assert.equal(rows.find(x => x.name === 'Corte').p, 45);
  assert.equal(rows.find(x => x.name === 'Corte feminino').p, 89.9);
  for (const x of rows.filter(x => /Sugestão/.test(x.description ?? ''))) assert.equal(x.p, 0);
});

test('provisionamento: idempotente (mesma chave = duplicate; nova chave não recria serviços)', async () => {
  const db = await setup();
  await provision(db, OWNER_A, SALON_A, 'manicure', [], [], 'req-repetida1');
  const n1 = (await db.query('SELECT count(*)::int n FROM public.services WHERE salon_id=$1', [SALON_A])).rows[0].n;
  assert.equal((await provision(db, OWNER_A, SALON_A, 'manicure', [], [], 'req-repetida1')).status, 'duplicate');
  assert.equal((await provision(db, OWNER_A, SALON_A, 'manicure', [], [], 'req-outra-chave')).services_created, 0);
  assert.equal((await db.query('SELECT count(*)::int n FROM public.services WHERE salon_id=$1', [SALON_A])).rows[0].n, n1);
});

test('provisionamento: entradas inválidas rejeitadas sem efeito parcial', async () => {
  const db = await setup();
  for (const [args, re] of [
    [[SALON_A, 'nao_existe', [], {}, '[]', true, 'req-invalido1'], /invalid_segment/],
    [[SALON_A, 'barbearia', ['barbearia'], {}, '[]', true, 'req-invalido2'], /invalid_segment/],
    [[SALON_A, 'barbearia', [], {}, '[{"key":"agenda","enabled":false}]', true, 'req-invalido3'], /invalid_overrides/],
    [[SALON_A, 'barbearia', [], {}, '[]', true, 'curta'], /invalid_request_key/],
  ]) assert.match(await db.rejects(OWNER_A, 'SELECT public.provision_tenant($1,$2,$3,$4,$5,$6,$7)', args), re);
  assert.equal((await db.query('SELECT count(*)::int n FROM public.tenant_settings')).rows[0].n, 0);
});

test('paridade SQL = TS para todos os 25 segmentos com overrides padrão', async () => {
  const db = await setup();
  for (const s of SEGMENTS) {
    const ov = defaultOverrides(s);
    await provision(db, OWNER_B, SALON_B, s.key, [], ov, `req-${s.key}`.padEnd(12, '0'), false);
    const sql = (await db.as('service', `SELECT public.tenant_active_modules('${SALON_B}') m`)).rows[0].m;
    const ts = [...activeModules({ primarySegment: s.key, secondarySegments: [], moduleOverrides: ov })].sort();
    assert.deepEqual([...sql].sort(), ts, s.key);
    await db.query('DELETE FROM public.tenant_modules WHERE salon_id=$1', [SALON_B]);
  }
});

test('regulado: odontologia não ativa cupons/galeria; módulo restrito não pode ser ligado', async () => {
  const db = await setup();
  await provision(db, OWNER_B, SALON_B, 'odontologia', [], defaultOverrides(SEGMENT_BY_KEY.odontologia));
  const p = await rpc(db, OWNER_B, 'get_tenant_profile($1)', [SALON_B]);
  assert(!p.active_modules.includes('cupons') && !p.active_modules.includes('prontuario'));
  assert.equal(p.primary_segment, 'odontologia');
  assert.match(await db.rejects(OWNER_B, `SELECT public.set_tenant_module($1,'prontuario',true)`, [SALON_B]), /module_unavailable/);
  assert.match(await db.rejects(OWNER_B, `SELECT public.set_tenant_module($1,'agenda',false)`, [SALON_B]), /invalid_module/);
});

test('isolamento: perfil e linhas de outro salão invisíveis; super admin lê', async () => {
  const db = await setup();
  await provision(db, OWNER_A, SALON_A, 'salao_beleza');
  await provision(db, OWNER_B, SALON_B, 'psicologia', [], [], 'req-psico-001');
  assert.match(await db.rejects(OWNER_B, 'SELECT public.get_tenant_profile($1)', [SALON_A]), /forbidden/);
  assert.deepEqual((await db.as(OWNER_B, 'SELECT salon_id FROM public.tenant_settings')).rows.map(r => r.salon_id), [SALON_B]);
  assert.equal((await db.as(OWNER_B, 'SELECT count(*)::int n FROM public.tenant_segments')).rows[0].n, 1);
  // super admin: função real (tabela super_admins) substitui o stub do fixture
  assert.equal((await db.as(SUPER, 'SELECT count(*)::int n FROM public.tenant_settings')).rows[0].n, 2);
  assert.match(await db.rejects(OWNER_A, `UPDATE public.tenant_settings SET primary_segment='oficina'`), /permission denied/);
});

test('progresso do onboarding: salva, nunca regride a etapa e mescla perfil', async () => {
  const db = await setup();
  await rpc(db, OWNER_A, 'save_onboarding_progress($1,$2,$3,$4)', [SALON_A, 2, { team: true }, false]);
  await rpc(db, OWNER_A, 'save_onboarding_progress($1,$2,$3,$4)', [SALON_A, 1, { physical: true }, false]);
  const p = await rpc(db, OWNER_A, 'get_tenant_profile($1)', [SALON_A]);
  assert.equal(p.onboarding_step, 2);
  assert.deepEqual({ ...p.operational_profile }, { team: true, physical: true });
  assert.equal(p.primary_segment, null, 'progresso não provisiona');
});

test('concorrência: dois provisionamentos simultâneos não duplicam serviços', async () => {
  const db = await setup();
  // PGlite é uma conexão só: simula a corrida com chaves diferentes em sequência rápida; a trava + provisioned_at garantem 1 criação.
  const results = await Promise.all([
    provision(db, OWNER_A, SALON_A, 'pet_shop', [], [], 'req-corrida-1'),
    provision(db, OWNER_A, SALON_A, 'pet_shop', [], [], 'req-corrida-2'),
  ]);
  assert.equal(results.reduce((n, r) => n + r.services_created, 0), SEGMENT_BY_KEY.pet_shop.starterServices.length);
});

test('secundário regulado: salão de beleza + estética avançada desliga promoções (SQL = TS)', async () => {
  const db = await setup();
  await provision(db, OWNER_A, SALON_A, 'salao_beleza', ['estetica_avancada'], [], 'req-misto-0001', false);
  const sql = (await db.as('service', `SELECT public.tenant_active_modules('${SALON_A}') m`)).rows[0].m;
  for (const k of ['cupons', 'fidelidade', 'marketing', 'galeria']) assert(!sql.includes(k), k);
  const ts = [...activeModules({ primarySegment: 'salao_beleza', secondarySegments: ['estetica_avancada'], moduleOverrides: [] })].sort();
  assert.deepEqual([...sql].sort(), ts);
});
