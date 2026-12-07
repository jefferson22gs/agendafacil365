# SEGMENT_MATRIX — cobertura por segmento

> GERADO por `scripts/gen-segment-matrix.cjs` a partir do catálogo real. Não editar à mão: altere o script com evidência.

Legenda: **T** = TESTADO (teste automatizado local verde) · **P** = PENDENTE · **B** = BLOQUEADO · **NA** = NÃO APLICÁVEL · **L** = recurso LEGADO do sistema atual (existe e funciona para salões, sem versão especializada para o segmento; não conta como entregue).
Nenhuma coluna está HOMOLOGADO: nada foi aplicado em ambiente real (migrations 2200–3500 só locais). Nenhum segmento está concluído pelos critérios de `ACCEPTANCE_CRITERIA.md`.

**Atualizado em 06/12:** Dashboard = rotina de hoje com indicadores reais por módulo (3200); Financeiro = contas, caixa e comissões (2800); Documentos = termos com aceite (2600); WhatsApp = atendimento por atividade (3500); Estoque = compras, lotes, ficha técnica (2900/2910, opt-in); Fluxo/Módulos = OS com entrada e retirada (2700/3000), matrículas e chamada (3100). Landing = 24 páginas de segmento publicadas.

**O que cada T significa hoje:** Onboarding = assistente com o segmento (E2E 25 × 2 telas); Menu = menu/terminologia por segmento (testes de menu e paridade SQL/TS); Agenda = motor único com vários serviços, recursos, bloqueios, turmas e remarcação (testes PGlite + E2E); Testes = paridade de módulos e onboarding do segmento; Segurança = isolamento entre salões, trava de módulo, promoções desligadas em saúde.

| Segmento | Família | Onboarding | Dashboard | Menu | Agenda | Cadastro especializado | Fluxo operacional | Módulos específicos | Financeiro | Estoque | Documentos | WhatsApp | IA | Automações | PWA | Relatórios | Landing page | Demonstração | Tour guiado | Testes | Segurança | Homologação |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| Odontologia | 365 Dental | T | T | T | T | P | P | B | T | T | T | T | L | L | L | L | T | P | P | T | T | B |
| Clínicas médicas | 365 Health | T | T | T | T | P | P | B | T | NA | T | T | L | L | L | L | T | P | P | T | T | B |
| Estética avançada | 365 Beauty | T | T | T | T | P | P | B | T | T | T | T | L | L | L | L | T | P | P | T | T | B |
| Psicologia | 365 Health | T | T | T | T | P | P | B | T | NA | T | T | L | L | L | L | T | P | P | T | T | B |
| Fisioterapia | 365 Health | T | T | T | T | P | P | B | T | NA | T | T | L | L | L | L | T | P | P | T | T | B |
| Nutrição | 365 Health | T | T | T | T | P | P | B | T | NA | T | T | L | L | L | L | T | P | P | T | T | B |
| Podologia | 365 Health | T | T | T | T | P | P | B | T | T | T | T | L | L | L | L | T | P | P | T | T | B |
| Massoterapia | 365 Health | T | T | T | T | P | P | P | T | T | T | T | L | L | L | L | T | P | P | T | T | B |
| Veterinária | 365 Pet | T | T | T | T | T | P | B | T | T | T | T | L | L | L | L | T | P | P | T | T | B |
| Pet shop | 365 Pet | T | T | T | T | T | P | P | T | T | NA | T | L | L | L | L | T | P | P | T | T | B |
| Salão de beleza | 365 Beauty | T | T | T | T | P | P | P | T | T | NA | T | L | L | L | L | T | P | P | T | T | B |
| Barbearia | 365 Beauty | T | T | T | T | P | T | T | T | T | NA | T | L | L | L | L | T | T | T | T | T | B |
| Manicure e nail designer | 365 Beauty | T | T | T | T | P | P | P | T | T | NA | T | L | L | L | L | T | P | P | T | T | B |
| Tatuagem e piercing | 365 Beauty | T | T | T | T | P | T | P | T | T | T | T | L | L | L | L | T | P | P | T | T | B |
| Personal trainer | 365 Fitness | T | T | T | T | P | T | T | T | NA | T | T | L | L | L | L | T | T | T | T | T | B |
| Pilates | 365 Fitness | T | T | T | T | P | T | T | T | NA | T | T | L | L | L | L | T | T | T | T | T | B |
| Academia | 365 Fitness | T | T | T | T | P | T | T | T | T | T | T | L | L | L | L | T | T | T | T | T | B |
| Estética automotiva | 365 Auto | T | T | T | T | T | T | T | T | T | T | T | L | L | L | L | T | T | T | T | T | B |
| Oficina mecânica | 365 Auto | T | T | T | T | T | T | T | T | T | T | T | L | L | L | L | T | T | T | T | T | B |
| Consultoria | 365 Business | T | T | T | T | P | T | P | T | NA | T | T | L | L | L | L | T | P | P | T | T | B |
| Professores particulares | 365 Business | T | T | T | T | P | T | T | T | NA | T | T | L | L | L | L | T | T | T | T | T | B |
| Fotógrafos | 365 Business | T | T | T | T | P | T | P | T | NA | T | T | L | L | L | L | T | P | P | T | T | B |
| Prestadores de serviços | 365 Business | T | T | T | T | P | T | T | T | T | T | T | L | L | L | L | T | T | T | T | T | B |
| Locação de espaços | 365 Business | T | T | T | T | P | P | P | T | NA | T | T | L | L | L | L | T | P | P | T | T | B |
| Outros serviços | 365 Business | T | T | T | T | P | P | P | T | NA | T | T | L | L | L | L | T | P | P | T | T | B |

## Bloqueios por coluna
- **Homologação:** sem ambiente de staging e sem autorização para aplicar migrations (ver `BLOCKERS.md`).
- **Módulos específicos (saúde regulada):** prontuário, odontograma e convênios ficam `restricted` até validação profissional/jurídica.
- **Pendentes de código:** demonstração e tour próprios por segmento (hoje por módulo); fluxos de beleza (comanda, fila de encaixe), tatuagem (sinal), serviços gerais (projetos); relatórios e automações novos (legado). Ver `docs/PLANO_MULTISSEGMENTOS.md`.
