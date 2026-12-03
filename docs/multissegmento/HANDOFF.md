# HANDOFF — como continuar

**Atualizado:** 02/12/2026, após a entrega de recepção e check-in.

## Estado
- Branch `feat/multissegmento`. Último commit = entrega de recepção (ver `git log -1`). Árvore limpa exceto `.claude/` (arquivos do agente, ignorar).
- Testes: `npm test` 361/361 · `npx playwright test` 60/60 · `tsc` ok · `training:check` ok · `npm run build` ok.
- Migrations novas (não aplicadas em nenhum banco real), nesta ordem: `20261202000100` … `0900`, `20261202001000` (turmas), `20261202001100` (recepção).

## Última tarefa concluída
Recepção e check-in: `supabase/migrations/20261202001100_reception.sql` (tabela `appointment_checkins` + eventos; RPCs `advance_reception`, `reception_queue`, `reception_call_board`), `src/pages/admin/Reception.tsx`, demo `src/features/training/demo/reception.ts`, `tests/db/reception.test.cjs`, `tests/e2e/segments/reception.spec.ts`. Não altera o enum legado; "finalizado" vira `completed`, "faltou" vira `no_show`, check-in de pendente confirma.

## Próxima tarefa exata
`NEXT_TASKS.md` item 2 — **Lista de espera inteligente**: ao cancelar agendamento ou turma, registrar oferta da vaga para a fila de espera (tabela de ofertas com expiração e status), sem envio real; reaproveitar a tabela legada `waitlist` e `src/components/admin/RealWaitlistManager.tsx`.
Começar por: ler `supabase/migrations/*` que criaram `waitlist` (procurar "CREATE TABLE.*waitlist") e `src/services/waitlistService.ts`; criar `supabase/migrations/20261202001200_waitlist_offers.sql` + `tests/db/waitlist-offers.test.cjs`.

## Como validar
Ver `CLAUDE.md`. Cada migration nova entra na lista de `setup()` dos testes de banco que dependem dela (ex.: `tests/db/reception.test.cjs` aplica todas até 1100).

## Cuidados
- Ao mudar `modules.ts`: `node scripts/gen-segment-seed.cjs` e `node scripts/gen-segment-matrix.cjs`.
- Teste de legado em `tests/segments/segments.test.cjs` usa a regra (planejado/restrito fora), não uma lista fixa.
- E2E dependente de "hoje" usa `page.clock.setFixedTime` (ver `reception.spec.ts`).
- Saída longa pode ser resumida pelo hook RTK: gravar em arquivo e ler.

## Dependências e bloqueios
`BLOCKERS.md` (nenhum impede desenvolvimento local).
