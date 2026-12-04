# HANDOFF — como continuar

**Atualizado:** 03/12/2026, após o lote do CRM (campos, importação, cadastros) — local, não publicado.

## Estado
- Branch `feat/multissegmento`. Entrega local: tela CRM (ver `git log -1`).
- Testes locais: 423/423 Node + PGlite, 80/80 Playwright; TypeScript, treinamento, build e lint dos arquivos do CRM aprovados.
- **Publicado em produção em 03/12** (2ª vez ~07h): `main` = `0d2b9f5`. Novos commits ficam locais até novo pedido do dono.
- Migrations novas — **APLICADAS EM PRODUÇÃO em 03/12** (ver PROGRESS "Aplicação em produção"); novas a partir de 001500 ainda exigem autorização. Ordem: `20261202000100` … `0900`, `20261202001000` (turmas), `20261202001100` (recepção), `20261202001200` (lista de espera), `20261202001300` (reserva temporária; renomeia `book_public_appointment` para `book_public_appointment_base` e recria os envelopes de grade com `filter_slots_by_holds` por fora). `20261202001400` (CRM etiquetas e tarefas). `20261202001500` (linha do tempo) **aplicada em 03/12 ~07h**. **`20261202001600` (funil), `001700` (vínculos), `001800` (campos), `001900` (importação), `002000` (cadastros) criadas e testadas localmente, NÃO aplicadas** — aplicar só com autorização do dono, juntas e nessa ordem (1600 e 1700 recriam `crm_client_timeline` por patch acumulado). `tests/db/crm-batch-chain.test.cjs` prova a cadeia inteira e a reaplicação.

## Última tarefa concluída
Lote do CRM (frentes em paralelo via workflow, arquivos separados, integrado e validado aqui): campos personalizados (`supabase/migrations/20261202001800_crm_custom_fields.sql`, `src/features/crm/CustomFields.tsx`), importação (`20261202001900_crm_import.sql`, `src/features/crm/import/*`, demo `src/features/crm/import/demo.ts`), cadastros de animais/veículos (`20261202002000_crm_assets.sql`, `src/features/crm/ClientAssets.tsx`, ativação `src/features/crm/AssetModuleSettings.tsx` na aba Importar). Demo das RPCs novas em `src/features/training/demo/crmExtra.ts`. Teste de cadeia `tests/db/crm-batch-chain.test.cjs`. E2E `crm-custom-fields.spec.ts` (campos, cadastros, importação com confirmação) e `crm.spec.ts` com seleção de cliente estável no celular.

## Próxima tarefa exata
**Delegação verificada (vínculos com efeito real)** — a tentativa em subagente caiu por limite de uso (sem arquivos gerados). Escopo: `supabase/migrations/20261202002100_crm_delegations.sql` com concessão explícita por escopo (`book`, `notices`), revisada pelo gestor, com expiração e revogação conferidas a cada uso, ligada a uma conta autenticada cuja identidade o servidor comprova (nunca telefone, `user_id` declarado ou o vínculo sozinho); RPC de agendamento em nome do dependente reusando `get_available_time_slots`/`book_public_appointment`; avisos só para caixa interna (sem envio real); sem financeiro, documentos ou prontuário. Tela de revisão `src/features/crm/DelegationReview.tsx` e área do responsável `src/features/crm/DelegatedAgenda.tsx` em `src/pages/client/ClientProfile.tsx`. Testes PGlite + E2E. Falhar fechado se faltar prova de identidade. Depois: fusão auditável de cadastros e cadastro de empresas; então a fila de `NEXT_TASKS.md` (Operação Master).

## Como validar
Ver `CLAUDE.md`. Cada migration nova entra na lista de `setup()` dos testes de banco que dependem dela (ex.: `tests/db/reception.test.cjs` aplica todas até 1100).

## Cuidados
- Ao mudar `modules.ts`: `node scripts/gen-segment-seed.cjs` e `node scripts/gen-segment-matrix.cjs`.
- Teste de legado em `tests/segments/segments.test.cjs` usa a regra (planejado/restrito fora), não uma lista fixa.
- E2E dependente de "hoje" usa `page.clock.setFixedTime` (ver `reception.spec.ts`).
- Saída longa pode ser resumida pelo hook RTK: gravar em arquivo e ler.

## Dependências e bloqueios
`BLOCKERS.md` (nenhum impede desenvolvimento local).
