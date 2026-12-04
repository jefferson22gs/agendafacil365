# HANDOFF — como continuar

**Atualizado:** 04/12/2026, após empresas/CNPJ (local, não publicado). Controles: `docs/EXECUCAO_INTEGRAL.md` e `docs/PLANO_MULTISSEGMENTOS.md`.

## Estado
- Branch `feat/multissegmento`. Entrega local: tela CRM (ver `git log -1`).
- Testes locais (04/12): 445/445 Node + PGlite, 86/86 Playwright; TypeScript, treinamento, build ok; eslint dos arquivos alterados sem erro.
- **Publicado em produção em 04/12** (3ª vez ~09h): `main` = `7cc09f4` (Vercel). Novos commits ficam locais até novo pedido do dono.
- Migrations novas — **APLICADAS EM PRODUÇÃO em 03/12** (ver PROGRESS "Aplicação em produção"); novas a partir de 001500 ainda exigem autorização. Ordem: `20261202000100` … `0900`, `20261202001000` (turmas), `20261202001100` (recepção), `20261202001200` (lista de espera), `20261202001300` (reserva temporária; renomeia `book_public_appointment` para `book_public_appointment_base` e recria os envelopes de grade com `filter_slots_by_holds` por fora). `20261202001400` (CRM etiquetas e tarefas). `20261202001500` (linha do tempo) **aplicada em 03/12 ~07h**. `20261202001600`…`002100` (funil, vínculos, campos, importação, cadastros, delegação) **aplicadas em produção em 04/12** (ver PROGRESS "Terceira aplicação"). **`20261202002200` (fusão) e `002300` (empresas) criadas e testadas localmente, NÃO aplicadas** — aplicar juntas, nessa ordem (2300 atualiza o mapa e a função da fusão por patch), com nova autorização do dono.

## Última tarefa concluída
Empresas e CNPJ: `supabase/migrations/20261202002300_crm_companies.sql` (funções `cnpj_normalize/is_valid/format`, tabelas `crm_companies` e `crm_company_people` com gatilhos de normalização/salão/imutabilidade, patch na fusão para recriar o vínculo), `src/features/crm/cnpj.ts` (mesma regra no navegador), `src/features/crm/Companies.tsx` (aba Empresas), mock da demo valida CNPJ e duplicidade, treinamento v8, `tests/db/crm-companies.test.cjs` (5), `tests/segments/cnpj.test.cjs`, E2E.

## Próxima tarefa exata
**Preferências de comunicação**: `supabase/migrations/20261202002400_crm_contact_preferences.sql` com `crm_contact_preferences` (salão, cliente, canal whatsapp/email/sms/push, finalidade operational/marketing/reminders/third_party, estado allowed/blocked, fundamento consent/contract/legitimate_interest, origem, texto/versão aceito, data, revogação) + histórico imutável; regra única `crm_can_contact(salon, client, channel, purpose)` que considera opt-out legado (`marketing_opt_out`, PARAR/SAIR), e é chamada no enfileiramento do `whatsapp_outbox` (marketing) e revalidada no despacho; importação/fusão não criam autorização. Tela: seção Preferências na ficha. Testes PGlite (opt-out depois de enfileirar, marketing sem consentimento, operacional permitido, PARAR) + E2E. Depois: documentos de clientes → orçamentos/OS → financeiro 2.0 (ver `docs/PLANO_MULTISSEGMENTOS.md`).

## Como validar
Ver `CLAUDE.md`. Cada migration nova entra na lista de `setup()` dos testes de banco que dependem dela (ex.: `tests/db/reception.test.cjs` aplica todas até 1100).

## Cuidados
- Ao mudar `modules.ts`: `node scripts/gen-segment-seed.cjs` e `node scripts/gen-segment-matrix.cjs`.
- Teste de legado em `tests/segments/segments.test.cjs` usa a regra (planejado/restrito fora), não uma lista fixa.
- E2E dependente de "hoje" usa `page.clock.setFixedTime` (ver `reception.spec.ts`).
- Saída longa pode ser resumida pelo hook RTK: gravar em arquivo e ler.

## Dependências e bloqueios
`BLOCKERS.md` (nenhum impede desenvolvimento local).
