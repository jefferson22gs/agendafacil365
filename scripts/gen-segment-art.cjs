// Ilustrações próprias dos slides de segmento (public/segments/<slug>.svg). Sem fotos de terceiros nem dados reais:
// fundo navy da marca, anéis e brilho na cor da família e o ícone Lucide do segmento (lucide-react, licença ISC).
// Não desenha telas do sistema (nada que pareça prova de funcionalidade). Determinístico: mesmo slug = mesmo arquivo.
// Uso: node scripts/gen-segment-art.cjs [--check]
const fs = require('node:fs'), path = require('node:path');
const { loadTs } = require('../tests/segments/load-ts.cjs');
const root = path.resolve(__dirname, '..');
const { SEGMENT_PAGES } = loadTs('src/features/marketing/segmentPages.ts');
const { SEGMENT_BY_KEY } = loadTs('src/features/segments/catalog.ts');

// Paleta controlada: base navy igual para todos, um acento por família.
const ACCENT = { dental: '#38BDF8', health: '#2DD4BF', beauty: '#F9A8D4', pet: '#FBBF24', fitness: '#A78BFA', auto: '#93C5FD', business: '#CBD5E1' };

const kebab = (n) => n.replace(/([a-z])([A-Z0-9])/g, '$1-$2').replace(/([0-9])([A-Z])/g, '$1-$2').toLowerCase();
function iconNode(name) {
  const file = path.join(root, 'node_modules/lucide-react/dist/esm/icons', `${kebab(name)}.js`);
  const src = fs.readFileSync(file, 'utf8');
  const start = src.indexOf('[', src.indexOf('createLucideIcon('));
  const end = src.lastIndexOf(']);');
  // Arquivo do pacote instalado (lucide-react): literal de array com elementos SVG.
  return new Function(`return ${src.slice(start, end + 1)}`)();
}
const attrs = (o) => Object.entries(o).filter(([k]) => k !== 'key').map(([k, v]) => `${k}="${String(v).replace(/"/g, '&quot;')}"`).join(' ');
// Pequenas variações determinísticas por slug (posição dos pontos), para o conjunto não ficar repetitivo.
function hash(s) { let h = 2166136261; for (const c of s) { h ^= c.charCodeAt(0); h = Math.imul(h, 16777619); } return h >>> 0; }

function art(slug, family, icon) {
  const a = ACCENT[family] ?? ACCENT.business, h = hash(slug);
  const dots = [0, 1, 2].map((i) => {
    const ang = ((h >> (i * 7)) % 360) * Math.PI / 180, r = 250 + ((h >> (i * 5)) % 90);
    return `<circle cx="${(600 + Math.cos(ang) * r).toFixed(0)}" cy="${(400 + Math.sin(ang) * r * 0.8).toFixed(0)}" r="${8 + i * 4}" fill="${a}" opacity="${0.5 - i * 0.12}"/>`;
  }).join('');
  const glyph = iconNode(icon).map(([tag, at]) => `<${tag} ${attrs(at)}/>`).join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1200 800" width="1200" height="800" preserveAspectRatio="xMidYMid slice">
<defs><linearGradient id="b" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#14213D"/><stop offset="1" stop-color="#1E3A8A"/></linearGradient>
<radialGradient id="g" cx="50%" cy="50%" r="50%"><stop offset="0" stop-color="${a}" stop-opacity=".35"/><stop offset="1" stop-color="${a}" stop-opacity="0"/></radialGradient>
<pattern id="p" width="40" height="40" patternUnits="userSpaceOnUse"><circle cx="2" cy="2" r="1.5" fill="#F4F8FF" opacity=".08"/></pattern></defs>
<rect width="1200" height="800" fill="url(#b)"/><rect width="1200" height="800" fill="url(#p)"/><circle cx="600" cy="400" r="360" fill="url(#g)"/>
<g fill="none" stroke="${a}"><circle cx="600" cy="400" r="170" opacity=".35"/><circle cx="600" cy="400" r="250" opacity=".2"/><circle cx="600" cy="400" r="330" opacity=".1"/></g>${dots}
<rect x="490" y="290" width="220" height="220" rx="56" fill="#F4F8FF" fill-opacity=".08" stroke="#F4F8FF" stroke-opacity=".18"/>
<g transform="translate(528 328) scale(6)" fill="none" stroke="#F4F8FF" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round">${glyph}</g>
</svg>
`;
}

const outDir = path.join(root, 'public/segments');
fs.mkdirSync(outDir, { recursive: true });
let stale = [];
for (const p of SEGMENT_PAGES) {
  const s = SEGMENT_BY_KEY[p.segment];
  const svg = art(p.slug, s.family, s.icon);
  const file = path.join(outDir, `${p.slug}.svg`);
  if (process.argv.includes('--check')) { if (!fs.existsSync(file) || fs.readFileSync(file, 'utf8') !== svg) stale.push(p.slug); }
  else fs.writeFileSync(file, svg);
}
if (stale.length) { console.error(`ilustrações desatualizadas: ${stale.join(', ')} — rode node scripts/gen-segment-art.cjs`); process.exit(1); }
