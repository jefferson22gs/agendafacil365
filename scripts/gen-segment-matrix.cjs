// Gera docs/multissegmento/SEGMENT_MATRIX.md a partir do catálogo real + estado verificado das capacidades.
// Atualize CAPS quando uma capacidade mudar de status (com evidência). Uso: node scripts/gen-segment-matrix.cjs
const fs = require('node:fs'), path = require('node:path');
const { loadTs, root } = require('../tests/segments/load-ts.cjs');
const { SEGMENTS, FAMILIES } = loadTs('src/features/segments/catalog.ts');
const { MODULE_BY_KEY } = loadTs('src/features/segments/modules.ts');

const COLS = ['Onboarding', 'Dashboard', 'Menu', 'Agenda', 'Cadastro especializado', 'Fluxo operacional', 'Módulos específicos', 'Financeiro',
  'Estoque', 'Documentos', 'WhatsApp', 'IA', 'Automações', 'PWA', 'Relatórios', 'Landing page', 'Demonstração', 'Tour guiado', 'Testes', 'Segurança', 'Homologação'];

// Estado comum verificado em 06/12 (evidências em PROGRESS.md: testes Node/PGlite + Playwright locais). Abreviações na legenda.
const base = {
  'Onboarding': 'T', 'Dashboard': 'T', 'Menu': 'T', 'Agenda': 'T', 'Cadastro especializado': 'P', 'Fluxo operacional': 'P',
  'Módulos específicos': 'P', 'Financeiro': 'T', 'Estoque': 'P', 'Documentos': 'T', 'WhatsApp': 'T', 'IA': 'L', 'Automações': 'L',
  'PWA': 'L', 'Relatórios': 'L', 'Landing page': 'T', 'Demonstração': 'P', 'Tour guiado': 'P', 'Testes': 'T', 'Segurança': 'T', 'Homologação': 'B',
};
const NEEDS_STOCK = new Set(['odontologia', 'estetica_avancada', 'podologia', 'massoterapia', 'veterinaria', 'pet_shop', 'salao_beleza', 'barbearia',
  'manicure', 'tatuagem', 'estetica_automotiva', 'oficina', 'prestador_servicos', 'academia']);
const NO_DOCS = new Set(['salao_beleza', 'barbearia', 'manicure', 'pet_shop']);

function row(s) {
  const c = { ...base };
  if (!NEEDS_STOCK.has(s.key)) c['Estoque'] = 'NA';
  if (NO_DOCS.has(s.key)) c['Documentos'] = 'NA';
  // Estoque testado (2900/2910): opt-in pela plataforma; vale para quem precisa de insumos/revenda.
  if (NEEDS_STOCK.has(s.key)) c['Estoque'] = 'T';
  // Cadastro especializado / fluxo: módulo próprio do segmento já testado (OS+entrada, matrículas, orçamentos, documentos).
  const has = (k) => s.modules.includes(k);
  if (has('veiculos') || has('pets')) c['Cadastro especializado'] = 'T'; // crm_assets (2000) + vínculo na OS/orçamento
  if (has('ordens_servico') || has('matriculas') || (has('orcamentos') && !s.regulated)) c['Fluxo operacional'] = 'T';
  if (has('ordens_servico') || has('matriculas') || has('turmas')) c['Módulos específicos'] = 'T';
  // Demonstração/tour existem para os módulos testados (OS, matrículas, estoque); não há demo própria por segmento.
  if (has('ordens_servico') || has('matriculas')) { c['Demonstração'] = 'T'; c['Tour guiado'] = 'T'; }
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
  'Nenhuma coluna está HOMOLOGADO: nada foi aplicado em ambiente real (migrations 2200–3500 só locais). Nenhum segmento está concluído pelos critérios de `ACCEPTANCE_CRITERIA.md`.',
  '',
  '**Atualizado em 06/12:** Dashboard = rotina de hoje com indicadores reais por módulo (3200); Financeiro = contas, caixa e comissões (2800); Documentos = termos com aceite (2600); WhatsApp = atendimento por atividade (3500); Estoque = compras, lotes, ficha técnica (2900/2910, opt-in); Fluxo/Módulos = OS com entrada e retirada (2700/3000), matrículas e chamada (3100). Landing = 24 páginas de segmento publicadas.',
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
  '- **Pendentes de código:** demonstração e tour próprios por segmento (hoje por módulo); fluxos de beleza (comanda, fila de encaixe), tatuagem (sinal), serviços gerais (projetos); relatórios e automações novos (legado). Ver `docs/PLANO_MULTISSEGMENTOS.md`.',
  '',
];
const out = path.join(root, 'docs/multissegmento/SEGMENT_MATRIX.md');
fs.writeFileSync(out, lines.join('\n'));
console.log(`matriz: ${SEGMENTS.length} segmentos × ${COLS.length} critérios`);
