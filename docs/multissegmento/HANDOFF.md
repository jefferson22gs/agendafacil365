# HANDOFF — como continuar

**Atualizado:** 03/12/2026, retomada das 03:00, após a linha do tempo do CRM.

## Estado
- Branch `feat/multissegmento`. Entrega local: tela CRM (ver `git log -1`).
- Testes locais: 391/391 Node + PGlite, 70/70 Playwright; TypeScript, treinamento, build e lint dos arquivos novos aprovados.
- **Publicado em produção em 03/12** (2ª vez ~07h): `main` = `0d2b9f5`. Novos commits ficam locais até novo pedido do dono.
- Migrations novas — **APLICADAS EM PRODUÇÃO em 03/12** (ver PROGRESS "Aplicação em produção"); novas a partir de 001500 ainda exigem autorização. Ordem: `20261202000100` … `0900`, `20261202001000` (turmas), `20261202001100` (recepção), `20261202001200` (lista de espera), `20261202001300` (reserva temporária; renomeia `book_public_appointment` para `book_public_appointment_base` e recria os envelopes de grade com `filter_slots_by_holds` por fora). `20261202001400` (CRM etiquetas e tarefas). `20261202001500` (linha do tempo) **aplicada em 03/12 ~07h**. Próximas (1600+) exigem nova autorização; podem ser agrupadas para homologação.

## Última tarefa concluída
Linha do tempo do cliente: `supabase/migrations/20261202001500_crm_client_timeline.sql` (RPC `crm_client_timeline(p_salon, p_client, p_limit)`, só leitura, equipe do salão; agendamentos por `client_id` ou, se ausente, pelos últimos 11 dígitos do telefone com mínimo de 10; recepção, lista de espera e ofertas, tarefas, etiquetas, cadastro), `src/features/crm/ClientTimeline.tsx` na aba Histórico de `/admin/crm`, demo `src/features/training/demo/crm.ts`, tour/artigo v2, `tests/db/crm-timeline.test.cjs` (4), E2E em `crm.spec.ts`.

## Próxima tarefa exata
CRM — **funil Kanban configurável**: `supabase/migrations/20261202001600_crm_pipeline.sql` com `crm_pipeline_stages` (salão, nome, posição, cor, ganho/perdido) e `crm_deals` (salão, cliente opcional, título, valor, etapa, responsável, origem, fechado_em), RLS igual a 1400 (equipe lê/cria/move; dono configura etapas e apaga), trigger de mesmo salão, RPC `crm_move_deal` validando etapa do mesmo salão e registrando evento; entrar na linha do tempo (kind `deal`). Tela: aba Funil em `/admin/crm` com colunas por etapa e mover por botões acessíveis (sem depender só de arrastar). Depois: dependentes/responsáveis do cliente; então a fila de `NEXT_TASKS.md` (seção Operação Master).

## Como validar
Ver `CLAUDE.md`. Cada migration nova entra na lista de `setup()` dos testes de banco que dependem dela (ex.: `tests/db/reception.test.cjs` aplica todas até 1100).

## Cuidados
- Ao mudar `modules.ts`: `node scripts/gen-segment-seed.cjs` e `node scripts/gen-segment-matrix.cjs`.
- Teste de legado em `tests/segments/segments.test.cjs` usa a regra (planejado/restrito fora), não uma lista fixa.
- E2E dependente de "hoje" usa `page.clock.setFixedTime` (ver `reception.spec.ts`).
- Saída longa pode ser resumida pelo hook RTK: gravar em arquivo e ler.

## Dependências e bloqueios
`BLOCKERS.md` (nenhum impede desenvolvimento local).
