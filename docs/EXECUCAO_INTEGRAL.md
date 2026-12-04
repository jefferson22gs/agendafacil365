# EXECUÇÃO INTEGRAL — controle do escopo completo

Controle pedido na "Continuação one-shot" (04/12/2026). Complementa `docs/multissegmento/` (HANDOFF, PROGRESS, matrizes).
Estados: **TESTADO** (teste automatizado executado nesta branch, local) · **PARCIAL** · **PENDENTE** · **BLOQUEADO** (depende de algo externo).
"Publicado" só quando confirmado no ambiente; "homologado" só com validação real/profissional. Números de testes abaixo são da execução registrada, não de relatórios anteriores.

## Ambiente e publicação (conferido em 04/12)
| Item | Estado | Evidência / próxima ação |
|---|---|---|
| Branch / último commit local | `feat/multissegmento` | ver `git log -1` |
| `main` no GitHub (produção Vercel) | `7cc09f4` | publicado e verificado em 04/12 (deploy OK, páginas 200, grade idêntica) |
| Migrations em produção | 0100…2100 aplicadas | lote 1600–2100 aplicado em 04/12 com backup e conferência (ver PROGRESS) |
| Token Supabase colado no chat | **ainda válido** (API respondeu 200 em 04/12, após a publicação) | dono: revogar em Supabase → Account → Access Tokens; depois apagar `C:\Users\Jefferson Santos\.config\agendafacil365\supabase.env` |
| Repositório GitHub | **público** (API em 04/12) | dono: tornar privado (não revoga credenciais já expostas) |
| Autorização de publicação | usada para 1600–2100 em 04/12 | próximas (2200+) exigem novo pedido do dono |

## CRM
| Requisito | Estado | Evidência |
|---|---|---|
| Etiquetas, tarefas, histórico, funil, vínculos | TESTADO | `crm*.test.cjs`, `crm.spec.ts` |
| Campos personalizados, importação CSV/XLSX/VCF, animais/veículos | TESTADO | `crm-custom-fields`, `crm-import`, `crm-assets`, `crm-batch-chain`, `crm-custom-fields.spec.ts` |
| **Delegação verificada** (pedido → revisão → código de uso único → aceite pela conta → uso; revogação/expiração conferidas a cada uso; vínculo conferido a cada uso; finalidade isolada; sem financeiro/documentos/prontuário; auditoria) | TESTADO | `20261202002100_crm_delegations.sql`, `tests/db/crm-delegations.test.cjs` (7), E2E "delegação" (desktop + celular) |
| Fusão auditável de cadastros | TESTADO (local) | `20261202002200`, `crm-merge.test.cjs` (9), E2E — migration não aplicada |
| Empresas (CNPJ numérico e alfanumérico) | TESTADO (local) | `20261202002300`, `crm-companies.test.cjs` (5), `cnpj.test.cjs`, E2E — migration não aplicada |
| Preferências de comunicação / opt-out por canal e finalidade | PENDENTE | |
| Documentos de clientes | PENDENTE | |
| Integração CRM ↔ WhatsApp/automações | PENDENTE | delegação já grava avisos em caixa interna; envio externo depende do motor de automações |

## Demais frentes (escopo do one-shot)
| Frente | Estado | Observação |
|---|---|---|
| Permissões por ação/papel (RBAC) | PENDENTE | hoje: dono/admin/profissional/cliente + `salon_staff_can_read`/`tenant_can_manage` |
| Super admin fonte única | PARCIAL | tabela `super_admins` (0100) aplicada; página ainda checa e-mail fixo no front |
| Agenda unificada | PARCIAL | grade única no servidor, vários serviços, recursos, bloqueios, turmas, reserva temporária; faltam recorrência individual, preparação/deslocamento, prova com 2 conexões |
| Financeiro 2.0 e assinaturas | PENDENTE | |
| Documentos, assinaturas e portal | PENDENTE | |
| WhatsApp, automações, IA por segmento | PENDENTE | |
| Base clínica e odontologia | BLOQUEADO (regulatório) para uso real; código PENDENTE | módulos `restricted` |
| Convênios TISS/TUSS | BLOQUEADO (credenciais/homologação) | |
| Segmentos especializados | PENDENTE | animais e veículos (cadastro) iniciados |
| Estoque e compras | PENDENTE | |
| Operação, backup e restauração | PARCIAL | backups lógicos locais de 03/12; restauração em ambiente isolado não testada (sem Docker/Postgres) |

## Testes desta execução (04/12, commit da delegação)
`npm test` 430/430 · `npx playwright test` 82/82 · `tsc -p tsconfig.app.json` ok · `training:check` ok · `npm run build` ok · eslint dos arquivos alterados: 0 erros (1 aviso pré-existente em `ClientProfile.tsx:60`).

## Próxima ação exata
Preferências de comunicação: ver `docs/multissegmento/HANDOFF.md`. Plano por segmento: `docs/PLANO_MULTISSEGMENTOS.md`.
