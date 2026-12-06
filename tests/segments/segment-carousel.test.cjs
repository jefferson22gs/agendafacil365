// Carrossel de segmentos: elegibilidade, destaques honestos, destino dos CTAs, ordem estável por sessão e ilustrações.
// Rodar: node --test tests/segments/segment-carousel.test.cjs
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path');
const { execFileSync } = require('node:child_process');
const { loadTs, root } = require('./load-ts.cjs');
const { SEGMENT_PAGES, PUBLIC_SEGMENT_PAGES, availableHighlights, segmentImage, segmentPhoto, PHOTO_WIDTHS } = loadTs('src/features/marketing/segmentPages.ts');
const { SEGMENTS, SEGMENT_BY_KEY } = loadTs('src/features/segments/catalog.ts');
const { MODULE_BY_KEY } = loadTs('src/features/segments/modules.ts');
const { sessionOrder, shuffle, ORDER_KEY } = loadTs('src/features/marketing/carouselOrder.ts');

const memStorage = () => { const m = new Map(); return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v)), m }; };
// Gerador determinístico para o teste (LCG), nunca Math.random.
const seeded = (seed) => (n) => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed % n; };

test('elegíveis: todo segmento com página aparece exatamente uma vez; "Outros" fica fora (sem página)', () => {
  const slugs = PUBLIC_SEGMENT_PAGES.map((p) => p.slug);
  assert.equal(new Set(slugs).size, slugs.length);
  assert.equal(PUBLIC_SEGMENT_PAGES.length, SEGMENT_PAGES.length);
  const withPage = new Set(SEGMENT_PAGES.map((p) => p.segment));
  assert.deepEqual([...SEGMENTS.filter((s) => !withPage.has(s.key)).map((s) => s.key)], ['outros']);
});

test('destaques: 2 ou 3 por slide, só módulos disponíveis hoje; clínico/planejado nunca aparece', () => {
  for (const p of PUBLIC_SEGMENT_PAGES) {
    const h = availableHighlights(p);
    assert.ok(h.length >= 2 && h.length <= 3, `${p.slug}: ${h.length}`);
    for (const b of h) assert.ok(['available', 'beta'].includes(MODULE_BY_KEY[b.module].status), `${p.slug}: ${b.module}`);
  }
  // Pet shop não anuncia prontuário; odontologia não anuncia odontograma nem convênios no carrossel.
  const mods = (slug) => availableHighlights(PUBLIC_SEGMENT_PAGES.find((p) => p.slug === slug)).map((b) => b.module);
  assert.ok(!mods('petshop').includes('prontuario'));
  for (const k of ['prontuario', 'odontograma', 'convenios', 'orcamentos']) assert.ok(!mods('odontologia').includes(k), k);
});

test('CTAs: página existente e cadastro com o identificador do catálogo (não o slug)', () => {
  const app = fs.readFileSync(path.join(root, 'src/App.tsx'), 'utf8');
  assert.match(app, /SEGMENT_PAGES\.map\(\(p\) => <Route key=\{p\.slug\} path=\{`\/\$\{p\.slug\}`\}/);
  const src = fs.readFileSync(path.join(root, 'src/components/landing/SegmentCarousel.tsx'), 'utf8');
  assert.match(src, /to=\{`\/register\?segmento=\$\{encodeURIComponent\(seg\.key\)\}`\}/);
  assert.match(src, /to=\{`\/\$\{page\.slug\}`\}/);
  // Slug e chave diferem em vários segmentos: usar o slug quebraria a pré-seleção.
  const differs = PUBLIC_SEGMENT_PAGES.filter((p) => p.slug !== p.segment).map((p) => p.slug);
  assert.ok(differs.includes('petshop') && differs.includes('salao-de-beleza'));
  for (const p of PUBLIC_SEGMENT_PAGES) assert.ok(SEGMENT_BY_KEY[p.segment], `${p.slug}: chave ${p.segment} fora do catálogo`);
});

test('ordem: sorteada uma vez por sessão, estável nas leituras seguintes, permutação completa', () => {
  const keys = PUBLIC_SEGMENT_PAGES.map((p) => p.slug);
  const st = memStorage();
  const first = sessionOrder(keys, st, seeded(7));
  assert.deepEqual([...first].sort(), [...keys].sort());
  assert.notDeepEqual(first, keys, 'sorteio deve mudar a ordem do catálogo');
  for (let i = 0; i < 5; i++) assert.deepEqual(sessionOrder(keys, st, seeded(100 + i)), first, 'nova leitura não re-embaralha');
  // Outra sessão (armazenamento novo) pode ter outra ordem.
  assert.notDeepEqual(sessionOrder(keys, memStorage(), seeded(99)), first);
});

test('ordem: catálogo mudou ou valor corrompido sorteia de novo; sem armazenamento usa ordem do catálogo', () => {
  const keys = ['a', 'b', 'c', 'd'];
  const st = memStorage();
  st.setItem(ORDER_KEY, JSON.stringify(['a', 'b', 'c']));
  assert.deepEqual([...sessionOrder(keys, st, seeded(3))].sort(), keys);
  st.setItem(ORDER_KEY, '{quebrado');
  assert.deepEqual([...sessionOrder(keys, st, seeded(3))].sort(), keys);
  st.setItem(ORDER_KEY, JSON.stringify(['a', 'a', 'b', 'c']));
  assert.deepEqual([...sessionOrder(keys, st, seeded(3))].sort(), keys);
  assert.deepEqual([...sessionOrder(keys, null)], keys);
  const throwing = { getItem() { throw new Error('bloqueado'); }, setItem() { throw new Error('bloqueado'); } };
  assert.deepEqual([...sessionOrder(keys, throwing)], keys);
  assert.deepEqual([...shuffle(keys, seeded(1))].sort(), keys);
});

test('ilustrações: uma por slide, próprias, leves e em dia com o gerador', () => {
  for (const p of PUBLIC_SEGMENT_PAGES) {
    const file = path.join(root, 'public', segmentImage(p));
    assert.ok(fs.existsSync(file), p.slug);
    const svg = fs.readFileSync(file, 'utf8');
    assert.ok(svg.length < 12000, `${p.slug}: ${svg.length} bytes`);
    assert.doesNotMatch(svg, /<image|href="http|<script/i, `${p.slug}: só vetor próprio`);
  }
  execFileSync(process.execPath, [path.join(root, 'scripts/gen-segment-art.cjs'), '--check'], { stdio: 'pipe' });
});

test("fotos: três larguras WebP por slide, leves, e srcset apontando para elas", () => {
  for (const p of PUBLIC_SEGMENT_PAGES) {
    const { src, srcSet } = segmentPhoto(p);
    assert.equal(src, `/segments/${p.slug}-1200.webp`);
    for (const w of PHOTO_WIDTHS) {
      const file = path.join(root, "public", "segments", `${p.slug}-${w}.webp`);
      assert.ok(fs.existsSync(file), `${p.slug}-${w}`);
      assert.ok(fs.statSync(file).size < (w === 1200 ? 160 : 80) * 1024, `${p.slug}-${w} pesado`);
      assert.ok(srcSet.includes(`/segments/${p.slug}-${w}.webp ${w}w`));
      assert.equal(fs.readFileSync(file).subarray(8, 12).toString(), "WEBP", `${p.slug}-${w} não é WebP`);
    }
  }
});
