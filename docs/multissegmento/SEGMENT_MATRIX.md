# SEGMENT_MATRIX — cobertura por segmento

> GERADO por `scripts/gen-segment-matrix.cjs` a partir do catálogo real. Não editar à mão: altere o script com evidência.

Legenda: **T** = TESTADO (teste automatizado local verde) · **P** = PENDENTE · **B** = BLOQUEADO · **NA** = NÃO APLICÁVEL · **L** = recurso LEGADO do sistema atual (existe e funciona para salões, sem versão especializada para o segmento; não conta como entregue).
Nenhuma coluna está HOMOLOGADO: nada foi aplicado em ambiente real. Nenhum segmento está concluído pelos critérios de `ACCEPTANCE_CRITERIA.md`.

**O que cada T significa hoje:** Onboarding = assistente com o segmento (E2E 25 × 2 telas); Menu = menu/terminologia por segmento (testes de menu e paridade SQL/TS); Agenda = motor único com vários serviços, recursos, bloqueios, turmas e remarcação (testes PGlite + E2E); Testes = paridade de módulos e onboarding do segmento; Segurança = isolamento entre salões, trava de módulo, promoções desligadas em saúde.

| Segmento | Família | Onboarding | Dashboard | Menu | Agenda | Cadastro especializado | Fluxo operacional | Módulos específicos | Financeiro | Estoque | Documentos | WhatsApp | IA | Automações | PWA | Relatórios | Landing page | Demonstração | Tour guiado | Testes | Segurança | Homologação |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| Odontologia | 365 Dental | T | P | T | T | P | P | B | L | P | P | L | L | L | L | L | P | P | P | T | T | B |
| Clínicas médicas | 365 Health | T | P | T | T | P | P | B | L | NA | P | L | L | L | L | L | P | P | P | T | T | B |
| Estética avançada | 365 Beauty | T | P | T | T | P | P | B | L | P | P | L | L | L | L | L | P | P | P | T | T | B |
| Psicologia | 365 Health | T | P | T | T | P | P | B | L | NA | P | L | L | L | L | L | P | P | P | T | T | B |
| Fisioterapia | 365 Health | T | P | T | T | P | P | B | L | NA | P | L | L | L | L | L | P | P | P | T | T | B |
| Nutrição | 365 Health | T | P | T | T | P | P | B | L | NA | P | L | L | L | L | L | P | P | P | T | T | B |
| Podologia | 365 Health | T | P | T | T | P | P | B | L | P | P | L | L | L | L | L | P | P | P | T | T | B |
| Massoterapia | 365 Health | T | P | T | T | P | P | P | L | P | P | L | L | L | L | L | P | P | P | T | T | B |
| Veterinária | 365 Pet | T | P | T | T | P | P | B | L | P | P | L | L | L | L | L | P | P | P | T | T | B |
| Pet shop | 365 Pet | T | P | T | T | P | P | P | L | P | NA | L | L | L | L | L | P | P | P | T | T | B |
| Salão de beleza | 365 Beauty | T | P | T | T | P | P | P | L | P | NA | L | L | L | L | L | P | P | P | T | T | B |
| Barbearia | 365 Beauty | T | P | T | T | P | P | P | L | P | NA | L | L | L | L | L | P | P | P | T | T | B |
| Manicure e nail designer | 365 Beauty | T | P | T | T | P | P | P | L | P | NA | L | L | L | L | L | P | P | P | T | T | B |
| Tatuagem e piercing | 365 Beauty | T | P | T | T | P | P | P | L | P | P | L | L | L | L | L | P | P | P | T | T | B |
| Personal trainer | 365 Fitness | T | P | T | T | P | P | P | L | NA | P | L | L | L | L | L | P | P | P | T | T | B |
| Pilates | 365 Fitness | T | P | T | T | P | P | P | L | NA | P | L | L | L | L | L | P | P | P | T | T | B |
| Academia | 365 Fitness | T | P | T | T | P | P | P | L | P | P | L | L | L | L | L | P | P | P | T | T | B |
| Estética automotiva | 365 Auto | T | P | T | T | P | P | P | L | P | P | L | L | L | L | L | P | P | P | T | T | B |
| Oficina mecânica | 365 Auto | T | P | T | T | P | P | P | L | P | P | L | L | L | L | L | P | P | P | T | T | B |
| Consultoria | 365 Business | T | P | T | T | P | P | P | L | NA | P | L | L | L | L | L | P | P | P | T | T | B |
| Professores particulares | 365 Business | T | P | T | T | P | P | P | L | NA | P | L | L | L | L | L | P | P | P | T | T | B |
| Fotógrafos | 365 Business | T | P | T | T | P | P | P | L | NA | P | L | L | L | L | L | P | P | P | T | T | B |
| Prestadores de serviços | 365 Business | T | P | T | T | P | P | P | L | P | P | L | L | L | L | L | P | P | P | T | T | B |
| Locação de espaços | 365 Business | T | P | T | T | P | P | P | L | NA | P | L | L | L | L | L | P | P | P | T | T | B |
| Outros serviços | 365 Business | T | P | T | T | P | P | P | L | NA | P | L | L | L | L | L | P | P | P | T | T | B |

## Bloqueios por coluna
- **Homologação:** sem ambiente de staging e sem autorização para aplicar migrations (ver `BLOCKERS.md`).
- **Módulos específicos (saúde regulada):** prontuário, odontograma e convênios ficam `restricted` até validação profissional/jurídica.
- **Dashboard, cadastro especializado, fluxo, documentos, estoque, landing, demonstração por segmento:** ainda não implementados (ver `NEXT_TASKS.md`).
