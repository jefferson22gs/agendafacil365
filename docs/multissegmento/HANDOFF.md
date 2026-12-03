# HANDOFF — como continuar

**Atualizado:** 02/12/2026, após a entrega da reserva temporária.

## Estado
- Branch `feat/multissegmento`. Último commit = entrega da reserva temporária (ver `git log -1`). Árvore limpa exceto `.claude/` (arquivos do agente, ignorar).
- Testes: `npm test` 380/380 · `npx playwright test` 66/66 · `tsc` ok · `training:check` ok · `npm run build` ok.
- Migrations novas (não aplicadas em nenhum banco real), nesta ordem: `20261202000100` … `0900`, `20261202001000` (turmas), `20261202001100` (recepção), `20261202001200` (lista de espera), `20261202001300` (reserva temporária; renomeia `book_public_appointment` para `book_public_appointment_base` e recria os envelopes de grade com `filter_slots_by_holds` por fora).

## Última tarefa concluída
Reserva temporária: `supabase/migrations/20261202001300_slot_holds.sql` (tabela `slot_holds`; `hold_public_slot`, `release_public_slot`, `set_slot_hold`; cadeia de grade agora `filter_slots_by_holds` → groups → blocks → resource → base; `book_public_appointment` consome a reserva da chave), `src/features/agenda/useSlotHold.ts` + `holdSlot`/`releaseSlot` em `multiBooking.ts`, integração em `BookingFlow.tsx` e `PublicSalon.tsx` (caminho antigo libera antes de gravar), interruptor `SlotHoldSetting` em Configurações → Agendamento, artigo `slot-hold`, `tests/db/slot-holds.test.cjs` (9), `tests/e2e/segments/slot-hold.spec.ts`.

## Próxima tarefa exata
`NEXT_TASKS.md` item 4 — **CRM 2.0**: tags, tarefas, linha do tempo unificada, funil Kanban configurável, dependentes/responsáveis. Começar por: ler o cadastro legado (`src/pages/admin/Clients.tsx`, tabela `clients` em `src/integrations/supabase/types.ts`, migrations que criam `clients`/tags se houver) e o módulo `crm`/`clientes` em `modules.ts`; fatiar em entregas pequenas, começando por `supabase/migrations/20261202001400_crm_tags_tasks.sql` (tags por salão + vínculo cliente-tag + tarefas com responsável e prazo, RLS por `salon_staff_can_read`/`tenant_can_manage` e módulo) + `tests/db/crm.test.cjs`.

## Como validar
Ver `CLAUDE.md`. Cada migration nova entra na lista de `setup()` dos testes de banco que dependem dela (ex.: `tests/db/reception.test.cjs` aplica todas até 1100).

## Cuidados
- Ao mudar `modules.ts`: `node scripts/gen-segment-seed.cjs` e `node scripts/gen-segment-matrix.cjs`.
- Teste de legado em `tests/segments/segments.test.cjs` usa a regra (planejado/restrito fora), não uma lista fixa.
- E2E dependente de "hoje" usa `page.clock.setFixedTime` (ver `reception.spec.ts`).
- Saída longa pode ser resumida pelo hook RTK: gravar em arquivo e ler.

## Dependências e bloqueios
`BLOCKERS.md` (nenhum impede desenvolvimento local).
