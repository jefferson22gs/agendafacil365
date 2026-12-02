# Implementação Multissegmento 2.0 — documento de progresso

Fonte de requisitos: prompt mestre "MISSÃO PRINCIPAL — AGENDA FÁCIL 365 MULTISSEGMENTO 2.0" (02/12/2026).
Branch local: `feat/multissegmento` (base `main@97933e7`). **Sem push, deploy ou migration aplicada em produção.**
Produção (lida em 02/12): projeto Supabase `ocbwsaydgkiseeardjga`, 10 salões, 2.208 clientes, 13 assinaturas.

> **Como retomar:** leia "Estado atual" e "Próxima ação". Nada é marcado VALIDADO sem teste executado; "validado" aqui significa testado localmente (PGlite/Node/Playwright na demo), não homologado em produção.

## Classificação de status (§32 da missão)
`VALIDADO` implementado e testado localmente · `AG_HOMOLOG` implementado e testado, aguardando aplicação/homologação · `AG_INTEGRACAO` aguardando credencial/provedor · `BLOQUEADO` · `EM_DEV` · `PLANEJADO`

## Escala e premissa honesta
A missão descreve o equivalente a vários produtos (ERP clínico com prontuário/TISS, ERP de oficina, academia com catraca, financeiro com razão e NFS-e, construtor de automações, 24 especializações). É trabalho de muitos meses de equipe. Estratégia: **núcleo compartilhado primeiro** (segmentos, módulos, agenda única no servidor), depois módulos universais, depois especialização — incrementos pequenos, testados, reversíveis e compatíveis com os 10 salões em produção. Módulos clínicos ficam **desabilitados para uso real** (`restricted`) até validação regulatória (§24).

## Bloqueios (detalhes em `PENDENCIAS_E_BLOQUEIOS.md`)
| ID | Bloqueio | Impacto | Quem resolve |
|---|---|---|---|
| B1 | Sem acesso de DDL ao banco (a chave `sb_secret` só lê/escreve dados; não aplica migration) | 9 migrations novas testadas em PGlite, **não aplicadas** | Dono: aplicar via painel/CLI com backup, ou fornecer acesso por canal seguro (não pelo chat) |
| B2 | Repositório **público** com credenciais e 2.131 contatos no histórico | Risco LGPD/segurança | Dono: tornar privado e revogar as chaves (ver `RELATORIO_SEGURANCA.md`) |
| B3 | Credenciais coladas no chat nesta sessão | Seguem válidas até revogação | Dono: revogar PAT GitHub, chave `sb_secret`, tokens/segredo da Meta |
| B4 | Sem projeto de homologação | Validação de banco só local | Dono: criar staging (opcional) |
| B5 | Validação regulatória (CFO/CFM/CFP/COFFITO/CFN/CFMV, LGPD saúde, TISS) | Módulos clínicos não vão para uso real | Especialista |

## Progresso por fase

### Fase 0 — Diagnóstico e proteção
| Item | Status | Evidência |
|---|---|---|
| Inventário do código e do banco real | VALIDADO | leitura REST de produção 02/12 |
| Pasta local alinhada ao GitHub (estava 2 semanas atrasada) | VALIDADO | 68 arquivos conferidos no histórico antes de substituir |
| Baseline de testes | VALIDADO | 282/282 no início |
| Varredura de segredos no histórico público | VALIDADO | `RELATORIO_SEGURANCA.md` |
| Scripts com JWT do projeto antigo removidos | VALIDADO | `d2bfc04` |
| Super admin pela tabela `super_admins` (fim do e-mail fixo; `admin@syshair.com` perde acesso) | AG_HOMOLOG | `20261202000100`, 6 testes PGlite |
| Backup verificável / staging | BLOQUEADO | B1, B4 |

### Fase 1 — Núcleo multissegmento
| Item | Status | Evidência |
|---|---|---|
| Catálogo único: 7 famílias, 24 segmentos + Outros, 34 módulos com dependências e estado | AG_HOMOLOG | `src/features/segments`, seed gerado `20261202000300` |
| Tabelas de segmento/módulo/perfil do tenant + RLS, `provision_tenant` transacional e idempotente | AG_HOMOLOG | `20261202000200`, 13 testes PGlite (paridade SQL=TS nos 25 segmentos) |
| Salões sem segmento = experiência atual inalterada | AG_HOMOLOG | testes de legado (menu completo, todos os módulos) |
| Menu dinâmico por módulo + terminologia (Pacientes, Dentistas, Consultas...) | AG_HOMOLOG | testes de menu |
| Trava de escrita no banco para módulo desligado (não só esconder menu) | AG_HOMOLOG | `20261202000600`, 5 testes PGlite |
| Segmento de saúde desliga cupons/fidelidade/marketing/galeria (também como secundário) | AG_HOMOLOG | testes SQL e TS |
| Assistente de configuração por segmento com progresso salvo | AG_HOMOLOG | `/admin/onboarding`, E2E 25 segmentos × desktop/celular |
| Identidade (etapa 3) | Mantida no cadastro atual em Configurações | — |
| Segmentos editáveis pelo Super Admin sem código | PLANEJADO | tabelas prontas; falta a tela |
| RBAC granular (recepcionista, financeiro, profissional de saúde...) | PLANEJADO | — |

### Fase 2 — Módulos universais
| Item | Status | Evidência |
|---|---|---|
| Grade de um serviço só no servidor (fim do cálculo divergente no navegador) | AG_HOMOLOG | `b9a0703`, testes do adaptador |
| Vários serviços: duração somada, itens por agendamento, reserva atômica e idempotente | AG_HOMOLOG | `20261202000400`, 9 testes PGlite, E2E página pública |
| Remarcação pelo link preserva duração, valida grade e usa fuso do salão | AG_HOMOLOG | `20261202000500`, 5 testes PGlite |
| Salas/equipamentos/recursos com capacidade e higienização (um ou vários serviços) | AG_HOMOLOG | `20261202000700/0800`, 7 testes PGlite, tela `/admin/resources` + E2E |
| Bloqueios: feriados, férias, folgas, manutenção de recurso | AG_HOMOLOG | `20261202000900`, 5 testes PGlite, tela `/admin/blocks` + E2E |
| Recorrência, turmas/capacidade por aula, reserva temporária com expiração, histórico de alterações | PLANEJADO | — |
| Prova de concorrência com duas sessões PostgreSQL independentes | PLANEJADO | PGlite tem uma conexão; locks já existem (`pg_advisory_xact_lock`) |
| Recepção/fila, CRM 2.0, formulários, documentos, financeiro 2.0, estoque, orçamentos/OS, motor de automações | PLANEJADO | — |

### Fases 3–7
Especialização dos 24 segmentos (odontograma, prontuário, pets, veículos...), IA/WhatsApp por segmento, PWAs por perfil, Super Admin 2.0, landing pages/SEO, demos por segmento, homologação e publicação. **PLANEJADO.** Nenhum segmento cumpre ainda os critérios completos da §32; a matriz `MATRIZ_SEGMENTOS_MODULOS.md` descreve o catálogo, não a entrega das especializações.

## Estado atual (02/12/2026)
- Testes locais: **348/348** (`npm test`: Node + Postgres real em PGlite), **56/56** E2E Playwright na demo isolada (Chromium, desktop 1366×900 e celular 390×844), `tsc` sem erros, `npm run build` e `build:demo` OK.
- Ordem de aplicação das migrations novas: `20261202000100` → `0200` → `0300` → `0400` → `0500` → `0600` → `0700` → `0800` → `0900`. Todas aditivas, com rollback comentado; o front cai no comportamento atual se a RPC nova não existir.
- Limites: sem homologação no banco real, sem prova multi-conexão, celular emulado (não valida iOS/Safari), cupom/crédito/produtos no fluxo de vários serviços seguem pelo caminho antigo.

## Próxima ação
1. (Dono) Resolver B2/B3 e decidir a aplicação das migrations em staging/produção com backup.
2. (Desenvolvimento) Agenda: recorrência e turmas com capacidade; depois Recepção/check-in.

## Registro de commits (branch `feat/multissegmento`)
| Commit | Conteúdo |
|---|---|
| `d2bfc04` | Fase 0: super admin pela tabela, remoção de JWT antigo, harness PGlite, docs |
| `a3aafbd` | Núcleo: catálogo, módulos, perfil do tenant, menu dinâmico |
| `3b09dd4` | Onboarding por segmento, demo e treinamento |
| `b9a0703` | Grade de um serviço no servidor |
| `e19d669` | Matriz, bloqueios e progresso |
| `dd0bb6a` | Vários serviços com duração somada e reserva atômica |
| `ead3f88` | Remarcação preservando duração e validando a grade |
| `7072425` | Trava de escrita por módulo no banco |
| `a0dbc5e` | Salas, equipamentos e recursos |
| `8d96d7e` | Recursos para todos os serviços do agendamento |
| `e7892a8` | Bloqueios: feriados, férias, folgas, manutenção |
