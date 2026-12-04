# TEST_MATRIX

Resultados reais da última execução (02/12/2026, após a linha do tempo do CRM). Todos locais; nenhum contra produção.

| Suíte | Comando | Resultado |
|---|---|---|
| Unitários + banco (PGlite) | `npm test` | **445/445** |
| E2E Playwright (demo isolada, Chromium, desktop 1366×900 e celular 390×844) | `npx playwright test` | **86/86** |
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
| `tests/db/crm.test.cjs` | 5 | etiquetas (dono cria, equipe aplica), tarefas (responsável da equipe, carimbo de conclusão, só dono apaga), isolamento, módulo |
| `tests/db/crm-timeline.test.cjs` | 6 | eventos de todas as fontes, vínculo antigo por telefone só quando inequívoco (chave de produção, dono único; compartilhado gera aviso), DDI/máscara, ordem decrescente e limite, só equipe, cliente de outro salão recusado |
| `tests/db/crm-pipeline.test.cjs` | 6 | etapas padrão idempotentes, mover com histórico, ganho/perdido carimbam fechamento, motivo obrigatório, etapa só muda pela RPC, só dono configura e apaga etapa vazia, isolamento de etapa/cliente/responsável, linha do tempo, módulo |
| `tests/db/crm-relationships.test.cjs` | 4 | vínculo pela equipe, sem duplicata/autovínculo, isolamento entre salões, clientes do vínculo imutáveis, só dono apaga, linha do tempo dos dois lados (patch acumulado 1600+1700), módulo |
| `tests/db/crm-custom-fields.test.cjs` | 4 | cinco tipos, obrigatório, só dono define, opções, isolamento, módulo |
| `tests/db/crm-import.test.cjs` + `tests/segments/crm-import.test.cjs` | 5 + 6 | prévia sem gravar, novo/existente/ambíguo/conflito/repetido/inválido, reclassificação na confirmação, idempotência, sem consentimento, permissões; leitura CSV/XLSX/VCF |
| `tests/db/crm-assets.test.cjs` | 4 | ativação desligada por padrão, só dono/admin configura, placa, isolamento, módulo |
| `tests/db/crm-batch-chain.test.cjs` | 3 | cadeia completa 0100→2000 na ordem e reaplicada; fluxo integrado (importação, campo, cadastro, vínculo, funil, linha do tempo); isolamento |
| `tests/db/crm-delegations.test.cjs` | 7 | ciclo completo; pendente/aprovada/rejeitada/vencida/revogada não agem (tela aberta); vínculo conferido a cada uso; só a conta que aceitou age (telefone igual não identifica; e-mail não confirmado não aceita); finalidade e IDs não ampliam; outro salão; avisos sem preço; limites de pedido e de tentativas de código |
| `tests/db/crm-merge.test.cjs` | 9 | candidatos sem unir; fusão move histórico sem alterar fatos, soma pontos, consolida etiquetas, snapshot; repetição e prévia desatualizada; falha no meio sem fusão parcial; opt-out vence e consentimento não é criado; delegações vivas revogadas, entre os dois bloqueia; isolamento; mapa de FKs completo; absorvido oculto |
| `tests/db/crm-companies.test.cjs` + `tests/segments/cnpj.test.cjs` | 5 + 1 | CNPJ numérico, alfanumérico (exemplo oficial 12ABC34501DE35) e com zeros; DV errado e sequências; normalização; único por salão; papéis e período; isolamento; módulo; fusão leva o vínculo; mesma regra no navegador |
| `tests/db/slot-holds.test.cjs` | 9 | desligado não muda a grade, horário segurado some (1/vários serviços, "qualquer"), outra chave não reserva, consumo pela reserva pública, caminho antigo libera antes, expiração, equipe não bloqueada, limite por salão, só dono configura |

## E2E
`onboarding.spec.ts` (25 segmentos × 2), `multi-service.spec.ts`, `resources.spec.ts`, `schedule-blocks.spec.ts`, `group-sessions.spec.ts`, `reception.spec.ts`, `waitlist.spec.ts`, `slot-hold.spec.ts` e `crm.spec.ts` (desktop e celular).

## Lacunas conhecidas
- Concorrência real com 2 conexões (PGlite tem 1). Travas existem (`pg_advisory_xact_lock`), não provadas sob disputa real.
- iOS/Safari, PWA instalado, push físico.
- Nenhum E2E de jornada profissional completa por segmento (faltam os módulos).
- Integrações (WhatsApp, pagamentos, IA) não testadas com provedores reais nesta branch.
