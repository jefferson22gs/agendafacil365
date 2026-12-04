# HANDOFF — como continuar

**Atualizado:** 04/12/2026, após a fusão auditável (local, não publicada). Controles: `docs/EXECUCAO_INTEGRAL.md` e `docs/PLANO_MULTISSEGMENTOS.md`.

## Estado
- Branch `feat/multissegmento`. Entrega local: tela CRM (ver `git log -1`).
- Testes locais (04/12): 439/439 Node + PGlite, 84/84 Playwright; TypeScript, treinamento, build ok; eslint dos arquivos alterados sem erro.
- **Publicado em produção em 04/12** (3ª vez ~09h): `main` = `7cc09f4` (Vercel). Novos commits ficam locais até novo pedido do dono.
- Migrations novas — **APLICADAS EM PRODUÇÃO em 03/12** (ver PROGRESS "Aplicação em produção"); novas a partir de 001500 ainda exigem autorização. Ordem: `20261202000100` … `0900`, `20261202001000` (turmas), `20261202001100` (recepção), `20261202001200` (lista de espera), `20261202001300` (reserva temporária; renomeia `book_public_appointment` para `book_public_appointment_base` e recria os envelopes de grade com `filter_slots_by_holds` por fora). `20261202001400` (CRM etiquetas e tarefas). `20261202001500` (linha do tempo) **aplicada em 03/12 ~07h**. `20261202001600`…`002100` (funil, vínculos, campos, importação, cadastros, delegação) **aplicadas em produção em 04/12** (ver PROGRESS "Terceira aplicação"). **`20261202002200` (fusão) criada e testada localmente, NÃO aplicada** — exige nova autorização do dono.

## Última tarefa concluída
Fusão auditável: `supabase/migrations/20261202002200_crm_client_merge.sql` (colunas `clients.merged_into/merged_at`, tabela `crm_client_merges` com snapshot, mapa `crm_merge_reference_map` × FKs reais `crm_merge_live_references`, RPCs `crm_merge_candidates/preview/clients/history`, política restritiva `clients_hide_merged`, gatilhos de aviso/retorno ignoram a troca de dono via flag `crm.merging`), `src/features/crm/ClientMerge.tsx` (aba Duplicados), demo `src/features/training/demo/merge.ts` (+1 cliente duplicado fictício; mock esconde absorvidos), treinamento v7, `tests/db/crm-merge.test.cjs` (9), E2E.

## Próxima tarefa exata
**Empresas (CNPJ)**: `supabase/migrations/20261202002300_crm_companies.sql` com `crm_companies` (salão, razão social, nome fantasia, CNPJ como TEXTO de 14 posições aceitando letras A–Z nas 12 primeiras e dígitos verificadores numéricos — formato alfanumérico da Receita a partir de 2026; validação do DV com valores ASCII−48; única por salão; validar formato não comprova situação cadastral) e `crm_company_people` (empresa, cliente, papel: contratante/pessoa atendida/contato operacional/financeiro, início/fim). RLS como 1400 + módulo crm; papéis comerciais não concedem acesso. Importação e exportação preservam zeros e letras. Tela: seção Empresa na ficha + aba Empresas. Testes PGlite (CNPJ numérico e alfanumérico válidos/ inválidos, isolamento) + E2E. Depois: preferências de comunicação → documentos → ver ordem em `docs/PLANO_MULTISSEGMENTOS.md`.

## Como validar
Ver `CLAUDE.md`. Cada migration nova entra na lista de `setup()` dos testes de banco que dependem dela (ex.: `tests/db/reception.test.cjs` aplica todas até 1100).

## Cuidados
- Ao mudar `modules.ts`: `node scripts/gen-segment-seed.cjs` e `node scripts/gen-segment-matrix.cjs`.
- Teste de legado em `tests/segments/segments.test.cjs` usa a regra (planejado/restrito fora), não uma lista fixa.
- E2E dependente de "hoje" usa `page.clock.setFixedTime` (ver `reception.spec.ts`).
- Saída longa pode ser resumida pelo hook RTK: gravar em arquivo e ler.

## Dependências e bloqueios
`BLOCKERS.md` (nenhum impede desenvolvimento local).
