# Agenda Fácil 365 — instruções do projeto

## Antes de qualquer implementação (obrigatório)
Leia, nesta ordem: `docs/multissegmento/HANDOFF.md` → `PROGRESS.md` → `NEXT_TASKS.md` → `BLOCKERS.md`.
Consulte quando precisar: `MASTER_PLAN.md` (escopo da missão multissegmento), `ARCHITECTURE.md`, `ACCEPTANCE_CRITERIA.md`, as matrizes
(`SEGMENT_MATRIX.md`, `MODULE_MATRIX.md`, `AUTOMATION_MATRIX.md`, `SECURITY_MATRIX.md`, `TEST_MATRIX.md`) e `DOCUMENTACAO_SISTEMA_COMPLETA.md` (sistema atual).
Os ~150 `.md`/`.sql` soltos na raiz são histórico antigo — não usar como estado atual.

## Regras de trabalho
- Branch de desenvolvimento: `feat/multissegmento`. Commits locais pequenos; **sem push, merge, deploy ou migration remota** sem autorização explícita do dono.
- Produção (Supabase `ocbwsaydgkiseeardjga`) tem 10 estabelecimentos reais: nada pode mudar o comportamento atual deles. Salão sem segmento = modo legado.
- Migrations novas: aditivas, idempotentes, com rollback comentado; testar em `tests/db` (PGlite = Postgres real em memória) antes de commitar.
- Regras de negócio e segurança no banco (RLS + RPC SECURITY DEFINER com `tenant_can_manage`/`tenant_has_module`); o front só reflete.
- Toda disponibilidade vem das RPCs oficiais (`get_available_time_slots`, `get_available_slots_multi`); nunca calcular horário no navegador.
- Módulos clínicos (`prontuario`, `odontograma`, `convenios`) ficam `restricted` até validação regulatória.
- Nunca copiar segredos de transcrições; nunca enviar mensagem, cobrança ou e-mail reais em teste; demo usa `src/features/training/demo`.
- Status honesto: template ou tela não é "implementado"; "testado" exige teste executado; "homologado" exige ambiente real.

## Validação antes de cada commit
`npm test` (Node + PGlite) · `npx tsc -p tsconfig.app.json --noEmit` · `npm run training:check` · `npx playwright test` (demo) · `npm run build`.
No Windows: `git config core.autocrlf false` (CRLF quebra um teste de migration).

## Ao terminar uma entrega
Atualize `docs/multissegmento/PROGRESS.md` e `HANDOFF.md` (último commit, testes, próxima tarefa exata).
