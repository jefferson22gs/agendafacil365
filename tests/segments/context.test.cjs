// Contexto operacional (empresa com mais de um segmento). Rodar: node --test tests/segments/context.test.cjs
const test = require('node:test'), assert = require('node:assert/strict');
const { loadTs } = require('./load-ts.cjs');
const { activeModules, pathAllowed, LEGACY_PROFILE } = loadTs('src/features/segments/resolve.ts');
const { contextOptions, normalizeContext, contextModules } = loadTs('src/features/segments/context.ts');

const beautyPet = { primarySegment: 'salao_beleza', secondarySegments: ['pet_shop'], moduleOverrides: [] };

test('seletor só aparece com dois ou mais segmentos; legado e segmento único não têm seletor', () => {
  assert.deepEqual([...contextOptions(LEGACY_PROFILE)], []);
  assert.deepEqual([...contextOptions({ ...beautyPet, secondarySegments: [] })], []);
  assert.deepEqual([...contextOptions(beautyPet).map((o) => o.key)], ['all', 'salao_beleza', 'pet_shop']);
});

test('salão mostra rotinas de beleza; pet shop mostra pets; visão geral mostra tudo; compartilhados nos dois', () => {
  const active = activeModules(beautyPet);
  const beauty = contextModules(beautyPet, active, 'salao_beleza');
  const pet = contextModules(beautyPet, active, 'pet_shop');
  assert.ok(beauty.has('galeria') && !beauty.has('pets'), 'beleza sem pets');
  assert.ok(pet.has('pets') || !active.has('pets'), 'pet shop com pets quando a empresa tem');
  assert.ok(!pet.has('galeria'), 'pet shop sem galeria de beleza');
  for (const k of ['agenda', 'clientes', 'financeiro', 'whatsapp']) assert.ok(beauty.has(k) && pet.has(k), `${k} nos dois`);
  assert.deepEqual([...contextModules(beautyPet, active, 'all')].sort(), [...active].sort());
  for (const ctx of ['salao_beleza', 'pet_shop']) for (const k of contextModules(beautyPet, active, ctx)) assert.ok(active.has(k), `contexto nunca concede ${k}`);
  assert.ok(pathAllowed('/admin/gallery', beauty) && !pathAllowed('/admin/gallery', pet));
});

test('segmento revogado volta para a visão geral; contexto desconhecido também', () => {
  assert.equal(normalizeContext({ ...beautyPet, secondarySegments: [] }, 'pet_shop'), 'all');
  assert.equal(normalizeContext(beautyPet, 'odontologia'), 'all');
  assert.equal(normalizeContext(beautyPet, null), 'all');
  assert.equal(normalizeContext(beautyPet, 'pet_shop'), 'pet_shop');
});

test('liberação explícita da empresa aparece em qualquer contexto', () => {
  const p = { ...beautyPet, moduleOverrides: [{ key: 'orcamentos', enabled: true }] };
  const active = activeModules(p);
  assert.ok(active.has('orcamentos'));
  assert.ok(contextModules(p, active, 'pet_shop').has('orcamentos'));
});
