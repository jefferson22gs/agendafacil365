# HANDOFF — como continuar

**Atualizado:** 03/12/2026, após validar a tela do CRM localmente.

## Estado
- Branch `feat/multissegmento`. Entrega local: tela CRM (ver `git log -1`).
- Testes locais: 385/385 Node + PGlite, 68/68 Playwright; TypeScript, treinamento e build aprovados.
- **Publicado em produção em 03/12**: `main` = `3603e7f` (Vercel). Novos commits ficam locais até novo pedido do dono.
- Migrations novas — **APLICADAS EM PRODUÇÃO em 03/12** (ver PROGRESS "Aplicação em produção"); novas a partir de 001500 ainda exigem autorização. Ordem: `20261202000100` … `0900`, `20261202001000` (turmas), `20261202001100` (recepção), `20261202001200` (lista de espera), `20261202001300` (reserva temporária; renomeia `book_public_appointment` para `book_public_appointment_base` e recria os envelopes de grade com `filter_slots_by_holds` por fora). `20261202001400` (CRM etiquetas e tarefas).

## Última tarefa concluída
Tela `/admin/crm`: tarefas com responsável, cliente, prioridade e prazo; conclusão e reabertura; criação e edição de etiquetas e vínculo com clientes. Demo, tour, artigo e E2E em desktop/celular. Banco: migration 1400 existente. A tela não foi publicada.

## Próxima tarefa exata
Linha do tempo por cliente: identificar eventos existentes em agendamentos e tarefas, consultar por estabelecimento e cliente sob RLS, integrar ao CRM e testar isolamento e ordenação. Em seguida: funil Kanban e dependentes.

## Como validar
Ver `CLAUDE.md`. Cada migration nova entra na lista de `setup()` dos testes de banco que dependem dela (ex.: `tests/db/reception.test.cjs` aplica todas até 1100).

## Cuidados
- Ao mudar `modules.ts`: `node scripts/gen-segment-seed.cjs` e `node scripts/gen-segment-matrix.cjs`.
- Teste de legado em `tests/segments/segments.test.cjs` usa a regra (planejado/restrito fora), não uma lista fixa.
- E2E dependente de "hoje" usa `page.clock.setFixedTime` (ver `reception.spec.ts`).
- Saída longa pode ser resumida pelo hook RTK: gravar em arquivo e ler.

## Dependências e bloqueios
`BLOCKERS.md` (nenhum impede desenvolvimento local).
