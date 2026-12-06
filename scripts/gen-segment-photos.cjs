// Gera as imagens de marketing dos segmentos (carrossel e páginas) pelo gateway 9Router, modelo GPT Image 2.
// Imagens 100% geradas: sem fotos de terceiros, sem pessoas reais, sem dados de clientes, sem telas de sistema nem texto.
// Saída bruta em .claude/tmp/segment-photos/<slug>.png; depois scripts/optimize-segment-photos.py gera os WebP públicos.
// Credenciais só por variável de ambiente (NINEROUTER_URL, NINEROUTER_KEY); nunca impressas.
// Uso: node scripts/gen-segment-photos.cjs [slug ...]   (sem argumentos: todos os que ainda não existem)
const fs = require('node:fs'), path = require('node:path');
const root = path.resolve(__dirname, '..');
const OUT = path.join(root, '.claude/tmp/segment-photos');
const MODEL = 'cx/gpt-image-2';

// Acento por família = mesma paleta das ilustrações e do painel (scripts/gen-segment-art.cjs).
const FAMILY = {
  beauty: ['#F9A8D4', 'soft blush pink'], dental: ['#38BDF8', 'clean sky blue'], health: ['#2DD4BF', 'calm teal'],
  pet: ['#FBBF24', 'warm amber'], fitness: ['#A78BFA', 'soft violet'], auto: ['#93C5FD', 'cool steel blue'], business: ['#CBD5E1', 'neutral silver'],
};

// Cena por página (slug), escrita à mão para cada rotina. Sem procedimento invasivo, sem sofrimento, sem menor em destaque.
const SCENES = {
  'salao-de-beleza': ['beauty', 'an elegant modern hair salon, a hairstylist finishing a glossy blow-dry on a smiling client in a styling chair, large round mirror, styling products on a minimal shelf'],
  'barbearia': ['beauty', 'a refined contemporary barbershop, a barber carefully trimming a client beard with a straight razor line-up, leather barber chair, warm wood and dark walls'],
  'estetica': ['beauty', 'a serene high-end aesthetic clinic treatment room, an esthetician preparing a facial skincare treatment for a relaxed client lying on a padded treatment bed, soft towels, minimal equipment'],
  'manicure': ['beauty', 'close-up of a nail designer applying glossy gel polish to a client hand on a clean marble table, neatly arranged polish bottles, soft daylight'],
  'tatuagem': ['beauty', 'a clean professional tattoo studio, a tattoo artist with black nitrile gloves working on a fine-line forearm tattoo, sterile setup, artistic but tidy atmosphere'],
  'odontologia': ['dental', 'a bright modern dental clinic operatory, a friendly dentist in scrubs talking with a calm seated patient before the appointment, contemporary dental chair, no instruments in the mouth'],
  'clinicas': ['health', 'a calm modern medical clinic reception and consultation area, a doctor welcoming a patient with a handshake, clean architecture, plants, natural light'],
  'psicologia': ['health', 'a cozy, private psychotherapy office with two comfortable armchairs facing each other, a small side table with a water glass and a plant, soft lamp light, no people, sense of safety and calm'],
  'fisioterapia': ['health', 'a modern physiotherapy studio, a physiotherapist guiding a patient through a gentle knee mobility exercise on a treatment table, resistance bands and equipment in the background'],
  'nutricao': ['health', 'a bright nutrition consultation office, a nutritionist and client reviewing a meal plan on paper at a desk with a bowl of fresh colorful fruits and vegetables'],
  'podologia': ['health', 'a clean podiatry care room with a padded podiatry chair, neatly organized sterile instruments tray and soft lighting, no people'],
  'massoterapia': ['health', 'a tranquil massage therapy room, a therapist giving a relaxing back massage to a client draped with a white towel, warm candles and folded towels'],
  'veterinaria': ['pet', 'a modern veterinary clinic exam room, a gentle veterinarian with a stethoscope examining a calm golden retriever on an exam table while the owner smiles'],
  'petshop': ['pet', 'a bright premium pet grooming salon, a groomer drying a happy fluffy white dog after a bath on a grooming table, neat shelves of pet products'],
  'pilates': ['fitness', 'a sunlit boutique pilates studio, an instructor assisting a student on a reformer machine, wooden floor, large windows, minimalist'],
  'fitness': ['fitness', 'a premium boutique gym group class, a small group doing a functional training session with kettlebells, energetic but clean, coach in front'],
  'personal-trainer': ['fitness', 'a personal trainer coaching one client through a dumbbell exercise in a modern private training studio, attentive one-on-one moment'],
  'estetica-automotiva': ['auto', 'a premium car detailing studio, a detailer polishing the glossy hood of a dark luxury car under bright LED panel lights, reflections, spotless floor'],
  'oficina-mecanica': ['auto', 'a clean modern auto repair workshop, a mechanic in a uniform inspecting a car engine bay with the hood open, organized tools on the wall'],
  'consultoria': ['business', 'a modern consulting meeting room, a consultant presenting to two clients around a table with printed charts and a laptop seen from behind, glass walls'],
  'professor-particular': ['business', 'a private tutoring session at a bright desk, a tutor explaining an exercise in a notebook to an adult student, books and a small plant'],
  'fotografo': ['business', 'a professional photography studio, a photographer shooting a portrait session with softbox lights and a seamless backdrop, camera in hand'],
  'prestador-de-servicos': ['business', 'a friendly home services professional in a clean uniform arriving at a modern home entrance with a toolbox, greeting the homeowner at the door'],
  'locacao-de-espacos': ['business', 'a stylish flexible meeting room ready for rent, long table with chairs, natural light, plants, coffee set, nobody in the room'],
};

const STYLE = (accent, accentName) => [
  'Premium editorial marketing photograph for a modern scheduling software brand, photorealistic, shot on a full-frame camera with a 35mm lens,',
  'shallow depth of field, soft cinematic lighting, high-end commercial look, natural and authentic people with relaxed expressions.',
  'Cohesive brand color grading across the whole image: deep navy blue shadows (#14213D), royal blue (#2563EB) and sky blue (#38BDF8)',
  `in the environment, props and lighting, off-white (#F4F8FF) highlights, with a subtle ${accentName} accent (${accent}).`,
  'Clean, uncluttered, aspirational composition with the main subject centered and comfortable margins on all sides so it can be cropped',
  'to 16:10 and 4:5. Absolutely no text, no letters, no numbers, no logos, no watermarks, no brand names,',
  'no computer or phone screens showing an interface.',
].join(' ');

async function generate(slug) {
  const [family, scene] = SCENES[slug];
  const [accent, accentName] = FAMILY[family];
  const prompt = `${scene}. ${STYLE(accent, accentName)}`;
  const url = `${process.env.NINEROUTER_URL.replace(/\/$/, '')}/v1/images/generations?response_format=binary`;
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const r = await fetch(url, {
        method: 'POST',
        headers: { Authorization: `Bearer ${process.env.NINEROUTER_KEY ?? ''}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ model: MODEL, prompt, size: '1536x1024', quality: 'high', output_format: 'png' }),
        signal: AbortSignal.timeout(300_000),
      });
      const buf = Buffer.from(await r.arrayBuffer());
      if (!r.ok || buf.length < 50_000) throw new Error(`HTTP ${r.status}: ${buf.toString('utf8', 0, 160)}`);
      fs.writeFileSync(path.join(OUT, `${slug}.png`), buf);
      fs.writeFileSync(path.join(OUT, `${slug}.prompt.txt`), `${MODEL}\n${prompt}\n`);
      return `${slug} ok (${Math.round(buf.length / 1024)} KB)`;
    } catch (e) {
      if (attempt === 3) return `${slug} FALHOU: ${String(e.message).replace(/(sk-|sbp_|eyJ)[A-Za-z0-9_.-]+/g, '[R]')}`;
      await new Promise((res) => setTimeout(res, 5000 * attempt));
    }
  }
}

(async () => {
  if (!process.env.NINEROUTER_URL) { console.error('NINEROUTER_URL ausente'); process.exit(1); }
  fs.mkdirSync(OUT, { recursive: true });
  const wanted = process.argv.slice(2);
  const todo = (wanted.length ? wanted : Object.keys(SCENES)).filter((s) => wanted.length || !fs.existsSync(path.join(OUT, `${s}.png`)));
  const unknown = todo.filter((s) => !SCENES[s]);
  if (unknown.length) { console.error(`sem cena: ${unknown.join(', ')}`); process.exit(1); }
  const queue = [...todo], results = [];
  await Promise.all(Array.from({ length: 3 }, async () => { while (queue.length) results.push(await generate(queue.shift())); }));
  console.log(results.join('\n'));
  if (results.some((r) => r.includes('FALHOU'))) process.exit(1);
})();

module.exports = { SCENES };
