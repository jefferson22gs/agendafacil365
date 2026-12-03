# HANDOFF — como continuar

**Atualizado:** 03/12/2026, após o funil Kanban do CRM (local, não publicado).

## Estado
- Branch `feat/multissegmento`. Entrega local: tela CRM (ver `git log -1`).
- Testes locais: 397/397 Node + PGlite, 72/72 Playwright; TypeScript, treinamento, build e lint dos arquivos novos aprovados.
- **Publicado em produção em 03/12** (2ª vez ~07h): `main` = `0d2b9f5`. Novos commits ficam locais até novo pedido do dono.
- Migrations novas — **APLICADAS EM PRODUÇÃO em 03/12** (ver PROGRESS "Aplicação em produção"); novas a partir de 001500 ainda exigem autorização. Ordem: `20261202000100` … `0900`, `20261202001000` (turmas), `20261202001100` (recepção), `20261202001200` (lista de espera), `20261202001300` (reserva temporária; renomeia `book_public_appointment` para `book_public_appointment_base` e recria os envelopes de grade com `filter_slots_by_holds` por fora). `20261202001400` (CRM etiquetas e tarefas). `20261202001500` (linha do tempo) **aplicada em 03/12 ~07h**. **`20261202001600` (funil) criada e testada localmente, NÃO aplicada** — exige nova autorização do dono; agrupar com as próximas do CRM.

## Última tarefa concluída
Funil Kanban: `supabase/migrations/20261202001600_crm_pipeline.sql` (tabelas `crm_pipeline_stages`, `crm_deals`, `crm_deal_events`; RPCs `crm_pipeline_ensure` e `crm_move_deal`; gatilho que bloqueia troca de etapa fora da RPC; etapa com negócio não pode ser apagada; `crm_client_timeline` recriada com eventos `deal`/`deal_moved` via patch idempotente da definição em produção), `src/features/crm/PipelineBoard.tsx` na aba Funil, demo em `src/features/training/demo/crm.ts`, tour/artigo v3, `tests/db/crm-pipeline.test.cjs` (6), E2E em `crm.spec.ts`.

## Próxima tarefa exata
CRM — **dependentes e responsáveis legais**: `supabase/migrations/20261202001700_crm_relationships.sql` com `client_relationships` (salão, cliente, cliente relacionado, tipo: responsável legal/dependente/cônjuge/contato de emergência/outro, pode_agendar, pode_receber_avisos) com RLS como 1400, vínculo dos dois lados no mesmo salão, sem duplicata, sem autovínculo; seção "Vínculos" no Histórico/ficha do cliente; evento na linha do tempo; testes PGlite + E2E. Depois: campos personalizados por salão (tipos validados no banco) e importação CSV/XLSX/VCF com detecção de duplicidade (pré-visualização antes de gravar). Agrupar 1600+1700(+1800) para uma só autorização de produção.

## Como validar
Ver `CLAUDE.md`. Cada migration nova entra na lista de `setup()` dos testes de banco que dependem dela (ex.: `tests/db/reception.test.cjs` aplica todas até 1100).

## Cuidados
- Ao mudar `modules.ts`: `node scripts/gen-segment-seed.cjs` e `node scripts/gen-segment-matrix.cjs`.
- Teste de legado em `tests/segments/segments.test.cjs` usa a regra (planejado/restrito fora), não uma lista fixa.
- E2E dependente de "hoje" usa `page.clock.setFixedTime` (ver `reception.spec.ts`).
- Saída longa pode ser resumida pelo hook RTK: gravar em arquivo e ler.

## Dependências e bloqueios
`BLOCKERS.md` (nenhum impede desenvolvimento local).
