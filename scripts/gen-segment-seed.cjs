// Gera supabase/migrations/20261202000300_multisegment_seed.sql a partir de src/features/segments (fonte única).
// Uso: node scripts/gen-segment-seed.cjs [--check]  (--check falha se o arquivo estiver desatualizado; usado no teste)
const fs = require('node:fs'), path = require('node:path');
const { loadTs, root } = require('../tests/segments/load-ts.cjs');
const { MODULES: CURRENT } = loadTs('src/features/segments/modules.ts');

// O seed 0300 já está aplicado em produção e não pode mudar. Módulos liberados DEPOIS dele mudam de status por migration
// própria (UPDATE em business_modules); aqui o seed continua gerando o estado de quando foi aplicado.
const RELEASED_LATER = {
  // 20261202002600_client_documents.sql
  documentos: { status: 'planned', paths: [], description: 'Modelos, termos, recibos e assinatura.' },
  // 20261202002700_quotes_work_orders.sql
  orcamentos: { status: 'planned', paths: [], description: 'Propostas com itens, versões e aprovação.' },
  ordens_servico: { status: 'planned', paths: [], description: 'Execução, checklist e entrega.' },
  // 20261202002800_finance_v2.sql
  financeiro_completo: { status: 'planned', paths: [], description: 'Contas a pagar/receber, caixa e razão.' },
  // 20261202003100_memberships.sql
  matriculas: { status: 'planned', paths: [], description: 'Planos recorrentes, frequência e acesso.' },
  // 20261202002900_inventory.sql
  estoque: { status: 'planned', paths: [], description: 'Insumos, lotes, validade e fichas técnicas.' },
};
// Módulos que NÃO existiam no seed: criados (e sugeridos aos segmentos) pela própria migration. Ficam fora do seed.
const ADDED_LATER = new Set([
  'comandas', // 20261202003600_tabs.sql
]);
const MODULES = CURRENT.filter((m) => !ADDED_LATER.has(m.key)).map((m) => (RELEASED_LATER[m.key] ? { ...m, ...RELEASED_LATER[m.key] } : m));
const { SEGMENTS: ALL_SEGMENTS } = loadTs('src/features/segments/catalog.ts');
const SEGMENTS = ALL_SEGMENTS.map((s) => ({ ...s, modules: s.modules.filter((k) => !ADDED_LATER.has(k)) }));

const q = (s) => `'${String(s).replace(/'/g, "''")}'`;
const arr = (a) => `ARRAY[${a.map(q).join(',')}]::text[]`;
const json = (o) => `${q(JSON.stringify(o))}::jsonb`;

const lines = [
  '-- GERADO por scripts/gen-segment-seed.cjs a partir de src/features/segments. Não editar à mão.',
  '-- Seed do catálogo multissegmento. Idempotente: upsert de catálogo; não toca dados de salões.',
  'BEGIN;',
  '',
  '-- Módulos',
  ...MODULES.map((m) => `INSERT INTO public.business_modules(key,label,description,status,is_core,sensitive,paths) VALUES (${q(m.key)},${q(m.label)},${q(m.description)},${q(m.status)},${!!m.core},${!!m.sensitive},${arr(m.paths)})
  ON CONFLICT (key) DO UPDATE SET label=excluded.label,description=excluded.description,status=excluded.status,is_core=excluded.is_core,sensitive=excluded.sensitive,paths=excluded.paths,updated_at=now();`),
  '',
  '-- Dependências (recriadas do catálogo)',
  `DELETE FROM public.module_dependencies WHERE module_key IN (${MODULES.map((m) => q(m.key)).join(',')});`,
  ...MODULES.flatMap((m) => m.requires.map((r) => `INSERT INTO public.module_dependencies(module_key,requires_key) VALUES (${q(m.key)},${q(r)}) ON CONFLICT DO NOTHING;`)),
  '',
  '-- Segmentos',
  ...SEGMENTS.map((s, i) => {
    const config = { terms: s.terms ?? {}, questions: s.questions, starter_services: s.starterServices };
    return `INSERT INTO public.business_segments(key,family,label,description,icon,keywords,regulated,config,sort_order) VALUES (${q(s.key)},${q(s.family)},${q(s.label)},${q(s.description)},${q(s.icon)},${q(s.keywords)},${!!s.regulated},${json(config)},${i + 1})
  ON CONFLICT (key) DO UPDATE SET family=excluded.family,label=excluded.label,description=excluded.description,icon=excluded.icon,keywords=excluded.keywords,regulated=excluded.regulated,config=excluded.config,sort_order=excluded.sort_order,updated_at=now(),
  version=CASE WHEN business_segments.config IS DISTINCT FROM excluded.config THEN business_segments.version+1 ELSE business_segments.version END;`;
  }),
  '',
  '-- Módulos sugeridos por segmento (recriados do catálogo)',
  `DELETE FROM public.segment_modules WHERE segment_key IN (${SEGMENTS.map((s) => q(s.key)).join(',')});`,
  ...SEGMENTS.flatMap((s) => [...new Set(s.modules)].map((m) => `INSERT INTO public.segment_modules(segment_key,module_key) VALUES (${q(s.key)},${q(m)}) ON CONFLICT DO NOTHING;`)),
  '',
  'COMMIT;',
  '',
];
const out = lines.join('\n');
const target = path.join(root, 'supabase/migrations/20261202000300_multisegment_seed.sql');
if (process.argv.includes('--check')) {
  const cur = fs.existsSync(target) ? fs.readFileSync(target, 'utf8') : '';
  if (cur !== out) { console.error('seed desatualizado: rode node scripts/gen-segment-seed.cjs'); process.exit(1); }
  console.log('seed em dia');
} else {
  fs.writeFileSync(target, out);
  console.log(`gerado: ${MODULES.length} módulos, ${SEGMENTS.length} segmentos`);
}
