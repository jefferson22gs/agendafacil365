# HANDOFF — como continuar

**Atualizado:** 02/12/2026, após a entrega de turmas.

## Estado
- Branch `feat/multissegmento`, último commit de código `29b7dbe` (turmas). Árvore limpa exceto `.claude/` (arquivos do agente, ignorar).
- Testes: `npm test` 355/355 · `npx playwright test` 58/58 · `tsc` ok · `training:check` ok · `npm run build` ok.
- Migrations novas (não aplicadas em nenhum banco real): `20261202000100` → `0200` → `0300` → `0400` → `0500` → `0600` → `0700` → `0800` → `0900` → `1000`.

## Última tarefa concluída
Turmas com vagas e recorrência semanal: `supabase/migrations/20261202001000_group_sessions.sql`, `src/pages/admin/GroupSessions.tsx`, `tests/db/group-sessions.test.cjs`, `tests/e2e/segments/group-sessions.spec.ts`, demo `src/features/training/demo/groups.ts`.

## Próxima tarefa exata
`NEXT_TASKS.md` item 1 — **Recepção e check-in**. Começar por `supabase/migrations/20261202001100_reception.sql` + `tests/db/reception.test.cjs`, depois `src/pages/admin/Reception.tsx` (rota `/admin/reception`, módulo `recepcao` → `available` em `src/features/segments/modules.ts` e regenerar seed com `node scripts/gen-segment-seed.cjs`).
Arquivos a revisar antes: `src/components/admin/QRCheckIn.tsx` (check-in legado), `src/pages/admin/Appointments.tsx` (status atuais), `supabase/migrations/20261009000800_whatsapp_booking_domain.sql` (trigger de validação).

## Como validar
Ver `CLAUDE.md` (seção Validação). Testes de banco aplicam todas as migrations em ordem; ao criar migration nova, acrescente-a à lista nos `setup()` dos testes de agenda que dependem dela.

## Cuidados
- Ao mudar `modules.ts`, regenerar o seed e a matriz (`node scripts/gen-segment-matrix.cjs`).
- Grade de horários: passo = duração do serviço (1 serviço) ou 30 min (vários); testes devem usar horários reais da grade.
- Playwright: título da página aparece no layout e no `main` — usar `getByRole('main')`.
- Saída de comandos longa pode ser resumida pelo hook RTK: gravar em arquivo e ler.

## Dependências e bloqueios
`BLOCKERS.md` (nenhum impede desenvolvimento local).
