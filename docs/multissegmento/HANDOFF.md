# HANDOFF — como continuar

**Atualizado:** 03/12/2026 ~00h, CRM parte 1 (banco) commitada; retomada agendada às 03:00 (cron só vale com esta sessão aberta).

## Estado
- Branch `feat/multissegmento`. Último commit = CRM parte 1 (ver `git log -1`). Árvore limpa exceto `.claude/`.
- Testes: `npm test` 385/385 · `npx playwright test` 66/66 (última execução antes do CRM; CRM ainda sem tela) · `tsc` ok.
- **Publicado em produção em 03/12**: `main` = `3603e7f` (Vercel). Novos commits ficam locais até novo pedido do dono.
- Migrations novas — **APLICADAS EM PRODUÇÃO em 03/12** (ver PROGRESS "Aplicação em produção"); novas a partir de 001500 ainda exigem autorização. Ordem: `20261202000100` … `0900`, `20261202001000` (turmas), `20261202001100` (recepção), `20261202001200` (lista de espera), `20261202001300` (reserva temporária; renomeia `book_public_appointment` para `book_public_appointment_base` e recria os envelopes de grade com `filter_slots_by_holds` por fora). `20261202001400` (CRM etiquetas e tarefas).

## Última tarefa concluída
Reserva temporária: `supabase/migrations/20261202001300_slot_holds.sql` (tabela `slot_holds`; `hold_public_slot`, `release_public_slot`, `set_slot_hold`; cadeia de grade agora `filter_slots_by_holds` → groups → blocks → resource → base; `book_public_appointment` consome a reserva da chave), `src/features/agenda/useSlotHold.ts` + `holdSlot`/`releaseSlot` em `multiBooking.ts`, integração em `BookingFlow.tsx` e `PublicSalon.tsx` (caminho antigo libera antes de gravar), interruptor `SlotHoldSetting` em Configurações → Agendamento, artigo `slot-hold`, `tests/db/slot-holds.test.cjs` (9), `tests/e2e/segments/slot-hold.spec.ts`.

## Próxima tarefa exata
CRM parte 1 — **tela** `src/pages/admin/Crm.tsx` em `/admin/crm` (rota em `App.tsx` com lazy + ProtectedRoute; item no menu `adminNav.ts` grupo Operação; `routeContext.ts`): aba Tarefas (lista abertas por prazo, criar com cliente/responsável/prazo/prioridade, concluir) e aba Etiquetas (dono cria/edita; aplicar a clientes). Acesso direto às tabelas `crm_tags`, `crm_client_tags`, `crm_tasks` via supabase-js (RLS já testada; tabelas ainda fora de `types.ts`: usar cast local tipado, sem `any`). Depois: demo em `src/features/training/demo` (fixtures `crm_tags`/`crm_tasks`; o mock já faz insert/update genéricos), tour/artigo `crm`, E2E `tests/e2e/segments/crm.spec.ts`, validação completa e commit. Em seguida: linha do tempo do cliente, funil Kanban configurável, dependentes/responsáveis; então a fila de `NEXT_TASKS.md` incluindo a seção Operação Master.

## Como validar
Ver `CLAUDE.md`. Cada migration nova entra na lista de `setup()` dos testes de banco que dependem dela (ex.: `tests/db/reception.test.cjs` aplica todas até 1100).

## Cuidados
- Ao mudar `modules.ts`: `node scripts/gen-segment-seed.cjs` e `node scripts/gen-segment-matrix.cjs`.
- Teste de legado em `tests/segments/segments.test.cjs` usa a regra (planejado/restrito fora), não uma lista fixa.
- E2E dependente de "hoje" usa `page.clock.setFixedTime` (ver `reception.spec.ts`).
- Saída longa pode ser resumida pelo hook RTK: gravar em arquivo e ler.

## Dependências e bloqueios
`BLOCKERS.md` (nenhum impede desenvolvimento local).
