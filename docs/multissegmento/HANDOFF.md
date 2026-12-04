# HANDOFF — como continuar

**Atualizado:** 04/12/2026, após a delegação verificada (local, não publicada). Controle geral do escopo: `docs/EXECUCAO_INTEGRAL.md`.

## Estado
- Branch `feat/multissegmento`. Entrega local: tela CRM (ver `git log -1`).
- Testes locais (04/12): 430/430 Node + PGlite, 82/82 Playwright; TypeScript, treinamento, build ok; eslint dos arquivos alterados sem erro.
- **Publicado em produção em 03/12** (2ª vez ~07h): `main` = `0d2b9f5`. Novos commits ficam locais até novo pedido do dono.
- Migrations novas — **APLICADAS EM PRODUÇÃO em 03/12** (ver PROGRESS "Aplicação em produção"); novas a partir de 001500 ainda exigem autorização. Ordem: `20261202000100` … `0900`, `20261202001000` (turmas), `20261202001100` (recepção), `20261202001200` (lista de espera), `20261202001300` (reserva temporária; renomeia `book_public_appointment` para `book_public_appointment_base` e recria os envelopes de grade com `filter_slots_by_holds` por fora). `20261202001400` (CRM etiquetas e tarefas). `20261202001500` (linha do tempo) **aplicada em 03/12 ~07h**. **`20261202001600` (funil), `001700` (vínculos), `001800` (campos), `001900` (importação), `002000` (cadastros), `002100` (delegação) criadas e testadas localmente, NÃO aplicadas** (conferido em produção em 04/12) — aplicar só com autorização do dono, juntas e nessa ordem (1600 e 1700 recriam `crm_client_timeline` por patch acumulado). `tests/db/crm-batch-chain.test.cjs` prova a cadeia inteira e a reaplicação.

## Última tarefa concluída
Delegação verificada: `supabase/migrations/20261202002100_crm_delegations.sql` (tabelas `crm_delegations`, `crm_delegation_events`, `crm_delegation_notices`, `crm_delegation_accept_attempts`; RPCs `crm_delegation_request/review/revoke`, `crm_delegations_for_client`, `crm_delegation_accept`, `my_delegations`, `delegated_services/slots/book/upcoming/notices`; gatilho de avisos que nunca bloqueia agendamento), `src/features/crm/DelegationReview.tsx` (ficha, aba Histórico), `src/features/crm/DelegatedAgenda.tsx` (em `/profile`), demo `src/features/training/demo/delegations.ts`, treinamento v6, `tests/db/crm-delegations.test.cjs` (7), E2E em `crm-custom-fields.spec.ts`.

## Próxima tarefa exata
**Fusão auditável de cadastros**: `supabase/migrations/20261202002200_crm_merge.sql` com RPC de candidatos (mesmo salão; telefone por `portal_phone_key`, e-mail normalizado, nome — só sugestão, nunca une sozinha), comparação lado a lado, e RPC `crm_merge_clients(p_salon, p_keep, p_merge, p_request_key)` em transação com trava por salão e idempotência: move agendamentos, lista de espera, tarefas, etiquetas, negócios, vínculos (sem criar autovínculo/duplicata), campos (mantém o do principal em conflito, registra o outro), animais/veículos; **não** move/une delegações ativas (revoga as do cadastro absorvido com motivo) e **não** cria consentimento de marketing (fica o mais restritivo: opt-out vence); registra antes/depois em tabela de auditoria; cadastro absorvido marcado como fundido (sem apagar). Recusar se houver conteúdo clínico (tabelas de prontuário, quando existirem). Tela na aba Histórico (só dono). Testes PGlite + E2E. Depois: empresas (CNPJ alfanumérico), preferências de comunicação, documentos, integração com WhatsApp/automações; então as demais frentes de `docs/EXECUCAO_INTEGRAL.md`.

## Como validar
Ver `CLAUDE.md`. Cada migration nova entra na lista de `setup()` dos testes de banco que dependem dela (ex.: `tests/db/reception.test.cjs` aplica todas até 1100).

## Cuidados
- Ao mudar `modules.ts`: `node scripts/gen-segment-seed.cjs` e `node scripts/gen-segment-matrix.cjs`.
- Teste de legado em `tests/segments/segments.test.cjs` usa a regra (planejado/restrito fora), não uma lista fixa.
- E2E dependente de "hoje" usa `page.clock.setFixedTime` (ver `reception.spec.ts`).
- Saída longa pode ser resumida pelo hook RTK: gravar em arquivo e ler.

## Dependências e bloqueios
`BLOCKERS.md` (nenhum impede desenvolvimento local).
