# HANDOFF — como continuar

**Atualizado:** 03/12/2026, após vínculos do CRM (local, não publicado).

## Estado
- Branch `feat/multissegmento`. Entrega local: tela CRM (ver `git log -1`).
- Testes locais: 401/401 Node + PGlite, 74/74 Playwright; TypeScript, treinamento, build e lint dos arquivos novos aprovados.
- **Publicado em produção em 03/12** (2ª vez ~07h): `main` = `0d2b9f5`. Novos commits ficam locais até novo pedido do dono.
- Migrations novas — **APLICADAS EM PRODUÇÃO em 03/12** (ver PROGRESS "Aplicação em produção"); novas a partir de 001500 ainda exigem autorização. Ordem: `20261202000100` … `0900`, `20261202001000` (turmas), `20261202001100` (recepção), `20261202001200` (lista de espera), `20261202001300` (reserva temporária; renomeia `book_public_appointment` para `book_public_appointment_base` e recria os envelopes de grade com `filter_slots_by_holds` por fora). `20261202001400` (CRM etiquetas e tarefas). `20261202001500` (linha do tempo) **aplicada em 03/12 ~07h**. **`20261202001600` (funil) e `20261202001700` (vínculos) criadas e testadas localmente, NÃO aplicadas** — exigem nova autorização do dono (aplicar juntas, nessa ordem; ambas recriam `crm_client_timeline` por patch acumulado).

## Última tarefa concluída
Vínculos entre clientes: `supabase/migrations/20261202001700_crm_relationships.sql` (tabela `client_relationships` com tipo, `can_book`, `receives_notices`; gatilho de mesmo salão e imutabilidade dos clientes; RLS como 1400; linha do tempo com evento `relationship` dos dois lados), `src/features/crm/ClientRelationships.tsx` dentro da aba Histórico, demo e treinamento v4, `tests/db/crm-relationships.test.cjs` (4), E2E em `crm.spec.ts`.

## Próxima tarefa exata
CRM — **campos personalizados**: `supabase/migrations/20261202001800_crm_custom_fields.sql` com `crm_custom_fields` (salão, chave, rótulo, tipo text/number/date/boolean/select, opções, obrigatório, posição; só dono configura) e `crm_client_field_values` (cliente, campo, valor jsonb) com validação de tipo e opções no banco (gatilho), RLS como 1400; seção "Informações adicionais" na ficha (aba Histórico); E2E. Depois: importação CSV/XLSX/VCF com pré-visualização e detecção de duplicidade por `portal_phone_key`/e-mail (sem gravar antes da confirmação); cadastros de animais (pets) e veículos como módulos especializados ligados ao cliente. Então a fila de `NEXT_TASKS.md` (Operação Master).

## Como validar
Ver `CLAUDE.md`. Cada migration nova entra na lista de `setup()` dos testes de banco que dependem dela (ex.: `tests/db/reception.test.cjs` aplica todas até 1100).

## Cuidados
- Ao mudar `modules.ts`: `node scripts/gen-segment-seed.cjs` e `node scripts/gen-segment-matrix.cjs`.
- Teste de legado em `tests/segments/segments.test.cjs` usa a regra (planejado/restrito fora), não uma lista fixa.
- E2E dependente de "hoje" usa `page.clock.setFixedTime` (ver `reception.spec.ts`).
- Saída longa pode ser resumida pelo hook RTK: gravar em arquivo e ler.

## Dependências e bloqueios
`BLOCKERS.md` (nenhum impede desenvolvimento local).
