// Seção de vídeo da landing: resumo de 1 min em destaque, apresentação completa preservada, nada baixa antes do play.
// Rodar: node --test tests/segments/landing-video.test.cjs
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path');
const root = path.resolve(__dirname, '../..');
const src = fs.readFileSync(path.join(root, 'src/components/landing/VideoSection.tsx'), 'utf8');

test('vídeos referenciados existem em public/ e o resumo é MP4 com início rápido', () => {
  const refs = [...src.matchAll(/(?:src|poster)="(\/video\/[^"]+)"/g)].map((m) => m[1]);
  assert.ok(refs.includes('/video/resumo-60s-1080x1920.mp4'));
  assert.ok(refs.includes('/video/apresentacao-1920x1080.mp4'), 'apresentação completa preservada');
  for (const r of refs) assert.ok(fs.existsSync(path.join(root, 'public', r)), r);
  const buf = fs.readFileSync(path.join(root, 'public/video/resumo-60s-1080x1920.mp4'));
  assert.equal(buf.subarray(4, 8).toString(), 'ftyp');
  assert.ok(buf.indexOf('moov') < buf.indexOf('mdat'), 'moov antes de mdat: começa a tocar sem baixar tudo');
  assert.ok(fs.statSync(path.join(root, 'public/video/resumo-60s-poster.webp')).size < 60 * 1024, 'capa leve');
});

test('nenhum vídeo baixa antes do play nem toca sozinho', () => {
  // Abertura de cada <video> até o fechamento (o atributo aria-label={...} contém ">" dentro de chaves).
  // Só elementos JSX (`<video` seguido de quebra de linha); o comentário do topo também cita "<video>".
  const videos = src.split(/<video\s*\n/).slice(1).map((v) => v.slice(0, v.indexOf('</video>')));
  assert.equal(videos.length, 3);
  for (const v of videos) {
    assert.match(v, /preload="none"/);
    assert.match(v, /controls/);
    assert.match(v, /playsInline/);
    assert.doesNotMatch(v, /autoPlay/);
  }
});

test('a pasta de origem demo_videos não vai para o repositório', () => {
  const ignore = fs.readFileSync(path.join(root, '.gitignore'), 'utf8');
  assert.match(ignore, /^\/?demo_videos\/?$/m);
});
