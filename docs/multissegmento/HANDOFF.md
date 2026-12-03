# HANDOFF — como continuar

**Atualizado:** 02/12/2026, após a entrega da lista de espera inteligente.

## Estado
- Branch `feat/multissegmento`. Último commit = entrega da lista de espera (ver `git log -1`). Árvore limpa exceto `.claude/` (arquivos do agente, ignorar).
- Testes: `npm test` 370/370 · `npx playwright test` 62/62 · `tsc` ok · `training:check` ok · `npm run build` ok.
- Migrations novas (não aplicadas em nenhum banco real), nesta ordem: `20261202000100` … `0900`, `20261202001000` (turmas), `20261202001100` (recepção), `20261202001200` (lista de espera).

## Última tarefa concluída
Lista de espera inteligente: `supabase/migrations/20261202001200_waitlist_offers.sql` (tabela `waitlist_offers`; RPCs `waitlist_overview`, `offer_waitlist_slot`, `respond_waitlist_offer`, `set_waitlist_auto_offer`; trigger `appointments_waitlist_offer` só com `feature_flags waitlist.auto_offer` ligado), novo módulo `lista_espera` (sugerido em todos os segmentos via `base`/`health`; legado já recebe por ser available), tela `src/pages/admin/Waitlist.tsx` (reaproveita `RealWaitlistManager`), demo `src/features/training/demo/waitlist.ts`, tour/artigo `waitlist-offers`, `tests/db/waitlist-offers.test.cjs` (9), `tests/e2e/segments/waitlist.spec.ts`. Nenhuma mensagem é enviada: a oferta é registro para a equipe avisar o cliente.

## Próxima tarefa exata
`NEXT_TASKS.md` item 3 — **Reserva temporária com expiração**: segurar o horário por N minutos durante o checkout público. Começar por: ler `book_public_appointment` em `supabase/migrations/20261202000400_appointment_items.sql` e a cadeia `get_available_time_slots` → `filter_slots_by_*` (0700–1000); criar `supabase/migrations/20261202001300_slot_holds.sql` (tabela `slot_holds` com `expires_at`, RPC `hold_public_slot` idempotente por chave, novo envelope que remove horários segurados por outra chave, `book_public_appointment` consumindo o hold) + `tests/db/slot-holds.test.cjs`. Manter o mesmo contrato público das RPCs de grade.

## Como validar
Ver `CLAUDE.md`. Cada migration nova entra na lista de `setup()` dos testes de banco que dependem dela (ex.: `tests/db/reception.test.cjs` aplica todas até 1100).

## Cuidados
- Ao mudar `modules.ts`: `node scripts/gen-segment-seed.cjs` e `node scripts/gen-segment-matrix.cjs`.
- Teste de legado em `tests/segments/segments.test.cjs` usa a regra (planejado/restrito fora), não uma lista fixa.
- E2E dependente de "hoje" usa `page.clock.setFixedTime` (ver `reception.spec.ts`).
- Saída longa pode ser resumida pelo hook RTK: gravar em arquivo e ler.

## Dependências e bloqueios
`BLOCKERS.md` (nenhum impede desenvolvimento local).
