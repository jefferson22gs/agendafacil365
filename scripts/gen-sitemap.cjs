// Gera public/sitemap.xml com a home, páginas fixas e as páginas comerciais de segmento (src/features/marketing/segmentPages.ts).
// Uso: node scripts/gen-sitemap.cjs [--check]
const fs = require('node:fs'), path = require('node:path');
const { loadTs } = require('../tests/segments/load-ts.cjs');
const root = path.resolve(__dirname, '..');
const { SEGMENT_PAGES, SITE_URL } = loadTs('src/features/marketing/segmentPages.ts');
const fixed = [['/', 'weekly', '1.0'], ['/register', 'monthly', '0.6'], ['/install', 'monthly', '0.3'],
  ['/privacidade', 'yearly', '0.2'], ['/termos', 'yearly', '0.2'], ['/exclusao-de-dados', 'yearly', '0.2']];
const urls = [...fixed, ...SEGMENT_PAGES.map((p) => [`/${p.slug}`, 'monthly', '0.8'])]
  .map(([u, f, pr]) => `  <url><loc>${SITE_URL}${u}</loc><changefreq>${f}</changefreq><priority>${pr}</priority></url>`);
const xml = `<?xml version="1.0" encoding="UTF-8"?>\n<!-- Gerado por scripts/gen-sitemap.cjs. Páginas /s/:slug de estabelecimentos ficam fora. -->\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.join('\n')}\n</urlset>\n`;
const out = path.join(root, 'public/sitemap.xml');
if (process.argv.includes('--check')) { if (fs.readFileSync(out, 'utf8') !== xml) { console.error('sitemap desatualizado: node scripts/gen-sitemap.cjs'); process.exit(1); } }
else fs.writeFileSync(out, xml);
