// Catálogo de segmentos e regras de módulos. Rodar: node --test tests/segments/segments.test.cjs
const test = require('node:test'), assert = require('node:assert/strict');
const { loadTs } = require('./load-ts.cjs');
const { MODULES, MODULE_BY_KEY, withDependencies, CORE_MODULES } = loadTs('src/features/segments/modules.ts');
const { SEGMENTS, FAMILIES, SEGMENT_BY_KEY, searchSegments, termsFor } = loadTs('src/features/segments/catalog.ts');
const { activeModules, pathAllowed, LEGACY_PROFILE, defaultOverrides, suggestedModules } = loadTs('src/features/segments/resolve.ts');

const REQUIRED_24 = ['odontologia', 'clinica_medica', 'estetica_avancada', 'psicologia', 'fisioterapia', 'nutricao', 'podologia', 'massoterapia', 'veterinaria', 'pet_shop', 'salao_beleza', 'barbearia', 'manicure', 'tatuagem', 'personal_trainer', 'pilates', 'academia', 'estetica_automotiva', 'oficina', 'consultoria', 'professor', 'fotografo', 'prestador_servicos', 'locacao_espacos'];

test('catálogo: os 24 segmentos da missão + Outros, 7 famílias, chaves únicas', () => {
  const keys = SEGMENTS.map(s => s.key);
  assert.equal(new Set(keys).size, keys.length);
  for (const k of REQUIRED_24) assert(SEGMENT_BY_KEY[k], `falta ${k}`);
  assert(SEGMENT_BY_KEY.outros);
  assert.equal(SEGMENTS.length, 25);
  assert.deepEqual([...FAMILIES.map(f => f.label)], ['365 Dental', '365 Health', '365 Beauty', '365 Pet', '365 Fitness', '365 Auto', '365 Business']);
  for (const s of SEGMENTS) assert(FAMILIES.some(f => f.key === s.family), `${s.key}: família inválida`);
});

test('catálogo: todo módulo citado existe; dependências sem ciclo', () => {
  for (const s of SEGMENTS) for (const m of s.modules) assert(MODULE_BY_KEY[m], `${s.key} cita módulo inexistente ${m}`);
  for (const m of MODULES) assert.doesNotThrow(() => withDependencies([m.key]), m.key);
  const order = withDependencies(['odontograma']);
  assert(order.indexOf('prontuario') < order.indexOf('odontograma'), 'dependência antes de quem depende');
  assert.throws(() => withDependencies(['nao_existe']), /desconhecido/);
});

test('catálogo: serviços iniciais são sugestões sem preço inventado', () => {
  for (const s of SEGMENTS) for (const sv of s.starterServices) {
    assert(!('price' in sv), `${s.key}/${sv.name} não pode trazer preço`);
    assert(sv.duration > 0 && sv.duration <= 480, `${s.key}/${sv.name}: duração`);
  }
});

test('legado: salão sem segmento continua com todos os módulos de hoje', () => {
  const on = activeModules(LEGACY_PROFILE);
  for (const k of ['agenda', 'clientes', 'financeiro', 'whatsapp', 'cupons', 'fidelidade', 'galeria', 'marketing', 'produtos', 'multiunidades', 'retornos', 'pacotes', 'avaliacoes']) assert(on.has(k), k);
  for (const p of ['/admin', '/admin/coupons', '/admin/whatsapp', '/admin/advanced', '/admin/gallery', '/admin/training/abc']) assert(pathAllowed(p, on), p);
  // Planejados e restritos nunca liberam rota, nem no legado.
  // Regra, não lista fixa: nenhum módulo planejado/restrito libera rota, nem no legado (os módulos mudam de status ao serem entregues).
  for (const m of MODULES.filter(x => x.status === 'planned' || x.status === 'restricted')) assert(!on.has(m.key), m.key);
  assert(!on.has('prontuario'), 'clínico restrito');
  // Módulo novo e disponível (recursos) aparece também no legado: sem cadastro, a agenda não muda.
  assert(on.has('recursos'));
});

test('legado: desligamento explícito vale, mas núcleo não desliga', () => {
  const on = activeModules({ ...LEGACY_PROFILE, moduleOverrides: [{ key: 'cupons', enabled: false }, { key: 'agenda', enabled: false }] });
  assert(!on.has('cupons') && on.has('agenda'));
  assert(!pathAllowed('/admin/coupons', on));
});

test('segmento: odontologia não vê cupons/galeria; oficina não vê fidelidade de salão', () => {
  const dental = SEGMENT_BY_KEY.odontologia;
  const on = activeModules({ primarySegment: 'odontologia', secondarySegments: [], moduleOverrides: defaultOverrides(dental) });
  assert(on.has('agenda') && on.has('financeiro') && on.has('whatsapp'));
  assert(!on.has('cupons') && !on.has('galeria') && !on.has('fidelidade'));
  assert(!pathAllowed('/admin/coupons', on) && !pathAllowed('/admin/gallery', on));
  assert(!on.has('odontograma'), 'restrito até validação regulatória');
  const oficina = activeModules({ primarySegment: 'oficina', secondarySegments: [], moduleOverrides: [] });
  assert(!oficina.has('fidelidade') && !oficina.has('galeria'));
});

test('segmento: secundário soma módulos; override liga com dependências e desliga dependentes', () => {
  const barber = activeModules({ primarySegment: 'barbearia', secondarySegments: ['tatuagem'], moduleOverrides: [] });
  assert(barber.has('cupons') && barber.has('galeria'));
  const semFin = activeModules({ primarySegment: 'salao_beleza', secondarySegments: [], moduleOverrides: [{ key: 'financeiro', enabled: false }] });
  assert(!semFin.has('financeiro') && !pathAllowed('/admin/financial', semFin));
  const comMulti = activeModules({ primarySegment: 'psicologia', secondarySegments: [], moduleOverrides: [{ key: 'multiunidades', enabled: true }] });
  assert(comMulti.has('multiunidades'));
});

test('regulados: promoções desligadas por padrão em todo segmento de saúde', () => {
  for (const s of SEGMENTS.filter(x => x.regulated)) {
    const on = activeModules({ primarySegment: s.key, secondarySegments: [], moduleOverrides: defaultOverrides(s) });
    for (const k of ['cupons', 'fidelidade', 'marketing', 'galeria']) assert(!on.has(k), `${s.key} expõe ${k}`);
  }
});

test('terminologia e busca', () => {
  assert.equal(termsFor('odontologia').client, 'Paciente');
  assert.equal(termsFor('odontologia').professional, 'Dentista');
  assert.equal(termsFor(null).client, 'Cliente');
  assert.equal(termsFor('salao_beleza').appointment, 'Agendamento');
  assert.equal(searchSegments('dentista')[0].key, 'odontologia');
  assert(searchSegments('MECÂNICO').some(s => s.key === 'oficina'));
  assert.equal(searchSegments('').length, 25);
  assert.deepEqual([...CORE_MODULES].sort(),['agenda', 'clientes', 'configuracoes', 'equipe', 'servicos']);
  assert(suggestedModules(['outros']).includes('agenda'));
});

const { overridesFromProfile } = loadTs('src/features/segments/profile.ts');
const nav = loadTs('src/components/layouts/adminNav.ts');

test('perfil operacional: respostas viram overrides; regulado mantém promoções desligadas', () => {
  const ov = (seg, p) => Object.fromEntries(overridesFromProfile(SEGMENT_BY_KEY[seg], p).map(o => [o.key, o.enabled]));
  assert.equal(ov('barbearia', { multi_unit: true }).multiunidades, true);
  assert.equal(ov('salao_beleza', { sells_products: false }).produtos, false);
  assert.equal(ov('psicologia', { billing_model: 'pacotes' }).pacotes, true);
  const dental = ov('odontologia', { insurance: true, records: true });
  assert.notEqual(dental.cupons, true, 'nunca liga promoção em regulado'); assert.equal(dental.convenios, true); assert.equal(dental.prontuario, true);
  const estetica = ov('estetica_avancada', {});
  assert.equal(estetica.cupons, false, 'estética sugere cupons, mas regulado desliga por padrão');
  // prontuário ligado pelo dono continua inativo enquanto estiver "restricted"
  const on = activeModules({ primarySegment: 'odontologia', secondarySegments: [], moduleOverrides: overridesFromProfile(SEGMENT_BY_KEY.odontologia, { records: true }) });
  assert(!on.has('prontuario'));
});

test('menu: módulos desligados somem e terminologia troca rótulos (legado intacto)', () => {
  const legacy = activeModules(LEGACY_PROFILE);
  const full = nav.navForModules(nav.NAV_GROUPS, p => pathAllowed(p, legacy));
  // Legado: menu completo de hoje. Exceção única e intencional: módulos opt-in (estoque) só com liberação da plataforma.
  const optInPaths = MODULES.filter(m => m.optIn).flatMap(m => m.paths);
  assert.ok(optInPaths.length > 0);
  const expected = nav.NAV_ITEMS.filter(i => !optInPaths.includes(i.path));
  assert.deepEqual(full.flatMap(g => g.items).map(i => i.path).sort(), expected.map(i => i.path).sort(), 'legado: menu completo de hoje');
  const granted = activeModules({ ...LEGACY_PROFILE, moduleOverrides: [{ key: 'estoque', enabled: true, grantedByPlatform: true }] });
  assert.equal(nav.navForModules(nav.NAV_GROUPS, p => pathAllowed(p, granted)).flatMap(g => g.items).length, nav.NAV_ITEMS.length, 'liberado pela plataforma: menu inteiro');
  const ownerOnly = activeModules({ ...LEGACY_PROFILE, moduleOverrides: [{ key: 'estoque', enabled: true }] });
  assert.ok(!ownerOnly.has('estoque'), 'sem liberação da plataforma, não liga');
  const dental = activeModules({ primarySegment: 'odontologia', secondarySegments: [], moduleOverrides: defaultOverrides(SEGMENT_BY_KEY.odontologia) });
  const items = nav.navWithTerms(nav.navForModules(nav.NAV_GROUPS, p => pathAllowed(p, dental)), termsFor('odontologia')).flatMap(g => g.items).map(i => i.label);
  assert(items.includes('Pacientes') && items.includes('Dentistas') && items.includes('Consultas'));
  for (const gone of ['Cupons', 'Galeria', 'Marketing', 'Recursos Avançados', 'Clientes']) assert(!items.includes(gone), gone);
});
