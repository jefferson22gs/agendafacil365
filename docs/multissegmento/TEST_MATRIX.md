# TEST_MATRIX

Resultados reais da última execução (02/12/2026, após a entrega da lista de espera). Todos locais; nenhum contra produção.

| Suíte | Comando | Resultado |
|---|---|---|
| Unitários + banco (PGlite) | `npm test` | **370/370** |
| E2E Playwright (demo isolada, Chromium, desktop 1366×900 e celular 390×844) | `npx playwright test` | **62/62** |
| Tipos | `npx tsc -p tsconfig.app.json --noEmit` | sem erros |
| Treinamento | `npm run training:check` | verde |
| Build | `npm run build` | ok (avisos pré-existentes de `@import` e tamanho de chunk) |

## Testes de banco novos (Postgres real em memória, todas as migrations na ordem de produção)
| Arquivo | Casos | Cobre |
|---|---|---|
| `tests/db/super-admin.test.cjs` | 6 | acesso por tabela, revogação, idempotência |
| `tests/db/multisegment.test.cjs` | 13 | catálogo, provisionamento, legado, paridade SQL=TS, isolamento, regulado |
| `tests/db/module-guard.test.cjs` | 5 | escrita bloqueada com módulo desligado |
| `tests/db/appointment-items.test.cjs` | 9 | vários serviços, preço, idempotência, conflito |
| `tests/db/reschedule.test.cjs` | 5 | duração preservada, grade, 24 h, legado |
| `tests/db/resources.test.cjs` | 12 | recursos, capacidade, higienização, bloqueios |
| `tests/db/group-sessions.test.cjs` | 7 | série atômica, ocupação em todos os canais, vagas, segurança |
| `tests/db/reception.test.cjs` | 6 | etapas, reflexo no status legado, idempotência, fila, painel com iniciais, permissões, módulo |
| `tests/db/waitlist-offers.test.cjs` | 9 | ordem por prioridade/antiguidade, compatibilidade com grade oficial, aceite idempotente sem duplo agendamento, recusa→próximo, expiração, automático opt-in, isolamento, módulo |

## E2E
`onboarding.spec.ts` (25 segmentos × 2), `multi-service.spec.ts`, `resources.spec.ts`, `schedule-blocks.spec.ts`, `group-sessions.spec.ts`, `reception.spec.ts`, `waitlist.spec.ts` (× 2 cada).

## Lacunas conhecidas
- Concorrência real com 2 conexões (PGlite tem 1). Travas existem (`pg_advisory_xact_lock`), não provadas sob disputa real.
- iOS/Safari, PWA instalado, push físico.
- Nenhum E2E de jornada profissional completa por segmento (faltam os módulos).
- Integrações (WhatsApp, pagamentos, IA) não testadas com provedores reais nesta branch.
