// Gera docs/multissegmento/SEGMENT_MATRIX.md a partir do catálogo real + estado verificado das capacidades.
// Atualize CAPS quando uma capacidade mudar de status (com evidência). Uso: node scripts/gen-segment-matrix.cjs
const fs = require('node:fs'), path = require('node:path');
const { loadTs, root } = require('../tests/segments/load-ts.cjs');
const { SEGMENTS, FAMILIES } = loadTs('src/features/segments/catalog.ts');
const { MODULE_BY_KEY } = loadTs('src/features/segments/modules.ts');

const COLS = ['Onboarding', 'Dashboard', 'Menu', 'Agenda', 'Cadastro especializado', 'Fluxo operacional', 'Módulos específicos', 'Financeiro',
  'Estoque', 'Documentos', 'WhatsApp', 'IA', 'Automações', 'PWA', 'Relatórios', 'Landing page', 'Demonstração', 'Tour guiado', 'Testes', 'Segurança', 'Homologação'];

// Estado comum verificado em 02/12 (evidências em PROGRESS.md / TEST_MATRIX.md). Abreviações na legenda.
const base = {
  'Onboarding': 'T', 'Dashboard': 'P', 'Menu': 'T', 'Agenda': 'T', 'Cadastro especializado': 'P', 'Fluxo operacional': 'P',
  'Módulos específicos': 'P', 'Financeiro': 'L', 'Estoque': 'P', 'Documentos': 'P', 'WhatsApp': 'L', 'IA': 'L', 'Automações': 'L',
  'PWA': 'L', 'Relatórios': 'L', 'Landing page': 'P', 'Demonstração': 'P', 'Tour guiado': 'P', 'Testes': 'T', 'Segurança': 'T', 'Homologação': 'B',
};
const NEEDS_STOCK = new Set(['odontologia', 'estetica_avancada', 'podologia', 'massoterapia', 'veterinaria', 'pet_shop', 'salao_beleza', 'barbearia',
  'manicure', 'tatuagem', 'estetica_automotiva', 'oficina', 'prestador_servicos', 'academia']);
const NO_DOCS = new Set(['salao_beleza', 'barbearia', 'manicure', 'pet_shop']);

function row(s) {
  const c = { ...base };
  if (!NEEDS_STOCK.has(s.key)) c['Estoque'] = 'NA';
  if (NO_DOCS.has(s.key)) c['Documentos'] = 'NA';
  // Agenda: turmas TESTADAS valem para quem usa aula em grupo; demais segmentos usam a agenda individual + recursos + bloqueios (TESTADO).
  // Clínicos: módulos específicos dependem de prontuário/odontograma restritos => BLOQUEADO (validação regulatória).
  if (s.regulated && s.modules.some(k => MODULE_BY_KEY[k]?.status === 'restricted')) c['Módulos específicos'] = 'B';
  return c;
}

const LEG = { T: 'TESTADO', P: 'PENDENTE', B: 'BLOQUEADO', NA: 'NÃO APLICÁVEL', L: 'LEGADO' };
const fam = Object.fromEntries(FAMILIES.map(f => [f.key, f.label]));
const lines = [
  '# SEGMENT_MATRIX — cobertura por segmento',
  '',
  '> GERADO por `scripts/gen-segment-matrix.cjs` a partir do catálogo real. Não editar à mão: altere o script com evidência.',
  '',
  'Legenda: **T** = TESTADO (teste automatizado local verde) · **P** = PENDENTE · **B** = BLOQUEADO · **NA** = NÃO APLICÁVEL · **L** = recurso LEGADO do sistema atual (existe e funciona para salões, sem versão especializada para o segmento; não conta como entregue).',
  'Nenhuma coluna está HOMOLOGADO: nada foi aplicado em ambiente real. Nenhum segmento está concluído pelos critérios de `ACCEPTANCE_CRITERIA.md`.',
  '',
  '**O que cada T significa hoje:** Onboarding = assistente com o segmento (E2E 25 × 2 telas); Menu = menu/terminologia por segmento (testes de menu e paridade SQL/TS); Agenda = motor único com vários serviços, recursos, bloqueios, turmas e remarcação (testes PGlite + E2E); Testes = paridade de módulos e onboarding do segmento; Segurança = isolamento entre salões, trava de módulo, promoções desligadas em saúde.',
  '',
  `| Segmento | Família | ${COLS.join(' | ')} |`,
  `|---|---|${COLS.map(() => '---').join('|')}|`,
  ...SEGMENTS.map(s => { const c = row(s); return `| ${s.label} | ${fam[s.family]} | ${COLS.map(k => c[k]).join(' | ')} |`; }),
  '',
  '## Bloqueios por coluna',
  '- **Homologação:** sem ambiente de staging e sem autorização para aplicar migrations (ver `BLOCKERS.md`).',
  '- **Módulos específicos (saúde regulada):** prontuário, odontograma e convênios ficam `restricted` até validação profissional/jurídica.',
  '- **Dashboard, cadastro especializado, fluxo, documentos, estoque, landing, demonstração por segmento:** ainda não implementados (ver `NEXT_TASKS.md`).',
  '',
];
const out = path.join(root, 'docs/multissegmento/SEGMENT_MATRIX.md');
fs.writeFileSync(out, lines.join('\n'));
console.log(`matriz: ${SEGMENTS.length} segmentos × ${COLS.length} critérios`);
