# PROGRESS

Histórico de entregas na branch `feat/multissegmento` (base `main@97933e7`). Só local: sem push, deploy ou migration remota.

| Data | Commit | Entrega | Testes | Migrations |
|---|---|---|---|---|
| 02/12 | `d2bfc04` | Fase 0: super admin pela tabela, remoção de JWT antigo, harness PGlite, diagnóstico | 288/288 | 0100 |
| 02/12 | `a3aafbd` | Núcleo: catálogo 25 segmentos/7 famílias/34 módulos, perfil do tenant, menu dinâmico | 311/311 | 0200, 0300 |
| 02/12 | `3b09dd4` | Onboarding por segmento, demo, treinamento | 311 + E2E 50/50 | — |
| 02/12 | `b9a0703` | Grade de 1 serviço só no servidor | 313/313 | — |
| 02/12 | `dd0bb6a` | Vários serviços: duração somada, itens, reserva atômica | 325 + E2E 52 | 0400 |
| 02/12 | `ead3f88` | Remarcação preservando duração e validando grade | 330 | 0500 |
| 02/12 | `7072425` | Trava de escrita por módulo | 336 | 0600 |
| 02/12 | `a0dbc5e` | Salas, equipamentos, recursos | 342 + E2E 54 | 0700 |
| 02/12 | `8d96d7e` | Recursos para todos os serviços do agendamento | 343 | 0800 |
| 02/12 | `e7892a8` | Bloqueios: feriados, férias, folgas, manutenção | 348 + E2E 56 | 0900 |
| 02/12 | `2500f15` | Docs de progresso | — | — |
| 02/12 | `29b7dbe` | **Turmas com vagas e recorrência semanal** (`/admin/groups`) | 355 + E2E 58 | 1000 |
| 02/12 | `08aacca` | Memória persistente: 12 docs + `CLAUDE.md` + matriz gerada | — | — |
| 02/12 | `9a10398` | **Recepção e check-in**: fila do dia, etapas, tempo de espera/atraso, painel de chamada com iniciais (`/admin/reception`) | 361 + E2E 60 | 1100 |
| 02/12 | `c3cd7a8` | **Lista de espera inteligente**: vaga cancelada oferecida ao próximo compatível (prioridade, antiguidade, grade oficial), prazo de resposta, aceite cria agendamento, recusa/expiração passam adiante, automático opt-in (`/admin/waitlist`) | 370 + E2E 62 | 1200 |
| 02/12 | `022ab5c` | **Reserva temporária**: horário escolhido no link fica segurado 10 min e some da grade de todos os canais; reserva pública consome; opt-in em Configurações → Agendamento | 380 + E2E 66 | 1300 |
| 03/12 | `e0eae69` | **CRM 2.0 parte 1 (só banco)**: etiquetas de clientes e tarefas com responsável/prazo, RLS por papel e módulo | 385 | 1400 |
| 03/12 | local | **Tela CRM** `/admin/crm`: tarefas, etiquetas, vínculo com clientes, demo e treinamento. Sem deploy. | 385 + E2E 68 | — |
| 03/12 | `a0f84e8` | **CRM linha do tempo**: aba Histórico em `/admin/crm` com agendamentos, recepção, lista de espera, tarefas e etiquetas (RPC só leitura) | 389 + E2E 70 | 1500 |
| 03/12 | `927c55e` | **CRM funil Kanban**: aba Funil em `/admin/crm` com etapas configuráveis, negócios, mover com histórico e motivo de perda; eventos no histórico do cliente | 397 + E2E 72 | 1600 (não aplicada) |
| 03/12 | `af66913` | **CRM vínculos**: responsáveis legais, dependentes, cônjuges e contatos na aba Histórico, com permissões de agendar/receber avisos | 401 + E2E 74 | 1700 (não aplicada) |
| 03/12 | `ee93105` | **CRM lote**: campos personalizados, importação CSV/XLSX/VCF com prévia, cadastros de animais e veículos com ativação por salão; teste de cadeia completa; E2E do histórico estabilizado no celular | 423 + E2E 80 | 1800, 1900, 2000 (não aplicadas) |
| 04/12 | `43ca62a` | **Delegação verificada**: autorização para agir em nome (agendar / receber avisos) com pedido, revisão, código de uso único, aceite pela conta, revogação e auditoria; área "Pessoas que você representa" no perfil do cliente | 430 + E2E 82 | 2100 (não aplicada) |

## Aplicação em produção (03/12, ~00h35–00h45, autorizada pelo dono)
- Backup lógico completo antes (Management API, sem pg_dump/Docker): 99 tabelas / 10.819 linhas com contagem conferida, 223 funções, 56 triggers, 180 políticas, grants, cron (17), índices, constraints — em `C:UsersJefferson Santosackupsagendafacil3656-12-03T03-35-32` (fora do repositório). Não há backups diários no plano (API: lista vazia, PITR desligado).
- Pré-checagem: as 5 funções que as migrations substituem eram idênticas às do repositório (sem divergência de produção); tabelas novas inexistentes; `super_admins` com 1 linha ainda sem `user_id` e conta confirmada (a 0100 vinculou).
- Aplicadas uma a uma, todas OK: `20261202000100`…`20261202001400` (14).
- Pós-checagem: grade oficial dos próximos 7 dias de todos os salões × profissionais × serviços **idêntica** antes/depois (8.331 horários, hash por salão igual); 100 agendamentos inalterados; 10/10 salões em modo legado com cupons/produtos/pacotes/fidelidade/galeria/retornos ativos; nenhuma flag ligada (lista de espera automática e reserva temporária desligadas); super admin vinculado (1); funções internas sem acesso anon; fila do pg_net vazia.
- **Publicação do front (03/12, autorizada pelo dono):** branch enviada ao GitHub; pré-visualização Vercel OK; `main` avançada por fast-forward de `97933e7` para `3603e7f` (sem merge commit); deploy de produção Vercel OK; `agendafacil365.com.br` e `demo.agendafacil365.com.br/admin` respondem 200 com o bundle novo; grade oficial idêntica e 100 agendamentos inalterados após o deploy. Antes: npm test 385/385, Playwright 66/66, tsc, training:check, build ok; lint geral com 168 erros já existentes na main (arquivos novos da branch sem erro).
- Rollback do front: na Vercel, "Promote" do deploy anterior (`97933e7`) ou `git revert` na main. Rollback do banco: comentários no fim de cada migration.

## Segunda aplicação e publicação (03/12 ~07h, autorizada pelo dono: "aplicar e publicar")
- Correção antes de aplicar (`0d2b9f5`): vínculo de registros antigos pelo telefone só quando a chave normalizada de produção (`portal_phone_key`) pertence a UM único cliente do salão; telefone compartilhado (7 casos em produção) não associa e gera aviso de conferência; nunca cruza salões. Testes 6/6.
- Backup lógico novo: 122 tabelas / 11.155 linhas, 280 funções, sem falha — `C:\Users\Jefferson Santos\backups\agendafacil365\2026-12-03T10-08-18\`.
- Aplicada só `20261202001500` (função de leitura). Grade oficial idêntica antes/depois (8.331 horários), 100 agendamentos inalterados, anon sem acesso à função.
- Validação local antes do envio: npm test 391/391, Playwright 70/70, tsc, training:check, build, lint dos arquivos do CRM; varredura de segredos no diff: 0.
- Publicação: `main` avançada por fast-forward de `3603e7f` para `0d2b9f5` (Vercel publica a partir da main).

## Auditoria de retomada (02/12, 22 h)
Conferido no checkout: branch `feat/multissegmento`, HEAD `2500f15`, árvore limpa (só `.claude/`), 9 migrations `202612020001..0900`, 348/348 antes desta retomada. Fluxos reauditados por teste executado: motor de segmentos, onboarding, menu/terminologia, trava de módulo, super admin, agenda (1 e vários serviços), remarcação, recursos, bloqueios — todos verdes na suíte completa.

## Estado por área
Ver `MODULE_MATRIX.md` (módulos), `SEGMENT_MATRIX.md` (25 × 21), `SECURITY_MATRIX.md`, `TEST_MATRIX.md`. Nenhum segmento concluído pelos critérios de `ACCEPTANCE_CRITERIA.md`.
