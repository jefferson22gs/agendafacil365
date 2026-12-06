// Páginas comerciais por segmento: SEO próprio, conteúdo não duplicado e nada prometido além do catálogo de módulos.
// Rodar: node --test tests/segments/segment-pages.test.cjs
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path');
const { execFileSync } = require('node:child_process');
const { loadTs, root } = require('./load-ts.cjs');
const { SEGMENT_PAGES, featureState } = loadTs('src/features/marketing/segmentPages.ts');
const { SEGMENTS } = loadTs('src/features/segments/catalog.ts');
const { MODULE_BY_KEY } = loadTs('src/features/segments/modules.ts');

const PRIORITY = ['odontologia', 'clinicas', 'estetica', 'salao-de-beleza', 'barbearia', 'psicologia', 'fisioterapia', 'nutricao',
  'veterinaria', 'petshop', 'pilates', 'fitness', 'estetica-automotiva'];

test('todas as páginas prioritárias existem e todos os 24 segmentos (menos "Outros") têm página', () => {
  const slugs = SEGMENT_PAGES.map((p) => p.slug);
  for (const s of PRIORITY) assert.ok(slugs.includes(s), s);
  const covered = new Set(SEGMENT_PAGES.map((p) => p.segment));
  for (const s of SEGMENTS.filter((x) => x.key !== 'outros')) assert.ok(covered.has(s.key), `sem página: ${s.key}`);
});

test('slug único, sem colidir com rotas existentes; SEO dentro dos limites', () => {
  const app = fs.readFileSync(path.join(root, 'src/App.tsx'), 'utf8');
  const reserved = [...app.matchAll(/path="\/([a-z0-9-]+)"/g)].map((m) => m[1]);
  const seen = new Set();
  for (const p of SEGMENT_PAGES) {
    assert.match(p.slug, /^[a-z0-9-]+$/);
    assert.ok(!seen.has(p.slug), `slug repetido: ${p.slug}`); seen.add(p.slug);
    assert.ok(!reserved.includes(p.slug), `colide com rota existente: ${p.slug}`);
    assert.ok(p.seoTitle.length <= 70, `title longo: ${p.slug}`);
    assert.ok(p.seoDescription.length >= 50 && p.seoDescription.length <= 160, `description: ${p.slug}`);
    assert.ok(p.faq.length >= 1 && p.routine.length >= 3 && p.benefits.length >= 2, `conteúdo mínimo: ${p.slug}`);
  }
});

test('conteúdo próprio: títulos, descrições e textos de abertura não se repetem', () => {
  for (const field of ['title', 'seoTitle', 'seoDescription', 'lead']) {
    const v = SEGMENT_PAGES.map((p) => p[field]);
    assert.equal(new Set(v).size, v.length, `${field} repetido`);
  }
});

test('promessa honesta: benefício só cita módulo do catálogo; clínico nunca aparece como disponível', () => {
  for (const p of SEGMENT_PAGES) for (const b of p.benefits) {
    assert.ok(MODULE_BY_KEY[b.module], `${p.slug}: módulo inexistente ${b.module}`);
    if (MODULE_BY_KEY[b.module].status === 'restricted') assert.equal(featureState(b.module), 'review', `${p.slug}: ${b.module}`);
    if (MODULE_BY_KEY[b.module].status === 'planned') assert.equal(featureState(b.module), 'soon', `${p.slug}: ${b.module}`);
  }
});

test('preços vigentes preservados na landing (R$ 39,90 mensal e R$ 400 anual)', () => {
  const pricing = fs.readFileSync(path.join(root, 'src/components/landing/PricingSection.tsx'), 'utf8');
  assert.match(pricing, /price: "39"/);
  assert.match(pricing, /price: "400"/);
  const pages = fs.readFileSync(path.join(root, 'src/features/marketing/segmentPages.ts'), 'utf8');
  assert.doesNotMatch(pages, /R\$\s*\d/, 'páginas de segmento não citam preço');
});

test('sitemap em dia com as páginas', () => {
  execFileSync(process.execPath, [path.join(root, 'scripts/gen-sitemap.cjs'), '--check'], { stdio: 'pipe' });
});
