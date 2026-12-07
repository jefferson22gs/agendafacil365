# HANDOFF — como continuar

**Atualizado:** 07/12/2026, ~06h40. Controles: `docs/EXECUCAO_INTEGRAL.md` e `docs/PLANO_MULTISSEGMENTOS.md`.

## Estado atual (leia primeiro)
- **Publicado em 07/12 (autorizado):** `main` = `0a5f1a5`; migrations 2200–3600 aplicadas em produção (3600 comandas aplicada ~06h30, ver PROGRESS "Quinta aplicação"); Edge Functions do robô (`whatsapp-inbound-worker` v47, `whatsapp-chatbot` v43). Bundle no ar `index-C9DQ0Vse.js`. **Demonstração não publicada** (projeto Vercel separado; sem sessão da Vercel nesta máquina — B9).
- Novas migrations a partir de agora (3700+) exigem nova autorização do dono.
- Validação do commit publicado: `npm test` 552/552, Playwright 178/178, tsc, training:check, `build`, `build:demo`.
- Lint: 3 avisos preexistentes (AdminDashboard.tsx, guided.ts), nenhum novo.
- Migrations do lote (todas aplicadas): 2200 fusão · 2300 empresas · 2400 preferências · 2500 governança · 2600 documentos · 2700 orçamentos/OS · 2800 financeiro · 2900/2910 estoque · 3000 entrada da OS · 3100 matrículas · 3200 painel por segmento · 3300 modo suporte · 3400 funções da equipe · 3500 serviço por atividade (WhatsApp) · 3600 comandas.
- Comandas: os 10 salões são legado e têm Financeiro completo, então veem o item Comandas no menu (nenhum dado criado).
- Estoque está liberado no catálogo mas é opt-in: nenhuma empresa tem até o Super Admin liberar.
- **Local, não publicado:** `00c6346` fila de chegada (encaixe) na Recepção — migration `20261202003700_walkin_queue.sql` (não aplicada; exige nova autorização: backup + `apply.cjs 20261202003700 20261202003700` + pós-checagem: tabela `walkin_queue` com RLS e vazia, anônimo sem acesso às RPCs `walkin_*`, mapa de fusão com `walkin_queue`, grade idêntica). Validação: `npm test` 564/564, Playwright 182/182, tsc, training:check, `build`, `build:demo`.
- **Local, não publicado:** `d0e30ca` Super Admin → aba Métricas e ficha da empresa — migration `20261202003800_sa_metrics.sql` (não aplicada; só funções de leitura). Pós-checagem quando autorizado: `sa_platform_metrics`/`sa_company_sheet` negadas para anônimo e para dono; `sa_count` só service_role. `npm test` 567/567, Playwright 188/188.
- **Local, não publicado (só front):** `0e0ae69` seletor de segmento na demonstração e `897f653` botão "Ver demonstração" das páginas de segmento com `?segmento=`. Último commit: Playwright 188/188 (+2 do link), `npm test` 564/564, tsc, `build`.

## Entregue nesta rodada (06/12, locais)
| Módulo | Commit | Onde | Observação |
|---|---|---|---|
| Financeiro 2.0 | `56c47f4` | `/admin/finance` | contas, parcelas, caixa, estorno, comissões |
| Estoque | `46faf31`, `1fe2a3f` | `/admin/inventory` | **opt-in**: só com liberação do Super Admin (aba Segmentos) |
| Entrada da OS | `3075d88` | detalhe da OS | checklist congelado, fotos privadas, retirada autorizada |
| Matrículas | `7927eb1` | `/admin/memberships` | planos, pacotes, chamada, reposição, mensalidades |
| Seletor de atividade | `1f80165` | menu | empresa com 2+ segmentos |
| Rotina de hoje | `f147765` | painel inicial | indicadores reais por módulo ativo |
| Modo suporte | `e5d7539` | Super Admin → Suporte; Configurações → Notificações | consentimento, prazo, mascarado, auditoria |
| Funções da equipe | `ef10ab9` | Configurações → Notificações | gestor, recepção, financeiro, estoquista, atendente |
| WhatsApp por atividade | `816889c` | Serviços; robô | pergunta a atividade quando há 2+ |
| Animal/veículo no orçamento e na OS | `cac3730` | Orçamentos, OS | escolhe o cadastro do CRM |

## Próxima tarefa exata
0. Pendências do plano por ordem de valor/risco (feitos: fila de encaixe `00c6346`; seletor de segmento na demo `0e0ae69`/`897f653` — publicar a demo depende de B9; métricas e ficha no Super Admin `d0e30ca`): central de automações por segmento (eventos → outbox, idempotente); sinal da tatuagem (pagamento antecipado); projetos/horas (serviços gerais). Clínicos (prontuário, odontograma, convênios) seguem `restricted` — implementar só com revisão profissional/regulatória.
1. Rotinas administrativas dos segmentos clínicos sem liberar `prontuario`/`odontograma`/`convenios` (seguem `restricted`): termos de consentimento por modelo (já em Documentos), retorno, consultórios como recurso, orçamento odontológico comercial (Orçamentos já serve). Antes, conferir o que falta de fato por segmento em `docs/PLANO_MULTISSEGMENTOS.md`.
2. Matriz dos 25 segmentos com evidência (`scripts/gen-segment-matrix.cjs`).

## Pendências conhecidas
- Estoque: venda no balcão baixando estoque; consumo a partir da agenda (hoje via OS).
- OS/orçamento: ver fotos com URL assinada (vínculo de animal/veículo feito).
- Matrículas: check-in pelo aluno; limite de aulas por semana na inscrição.

## Estado anterior (2700)
- Branch `feat/multissegmento`. Entrega local: tela CRM (ver `git log -1`).
- Testes locais (06/12, após 2700): 503/503 Node + PGlite, 134/134 Playwright; TypeScript, treinamento, build ok; eslint dos arquivos novos sem erro (SuperAdmin.tsx mantém 6 erros `no-explicit-any` que já existiam no HEAD).
- **Publicado em produção em 04/12** (3ª vez ~09h): `main` = `7cc09f4` (Vercel). Novos commits ficam locais até novo pedido do dono.
- Migrations novas — **APLICADAS EM PRODUÇÃO em 03/12** (ver PROGRESS "Aplicação em produção"); novas a partir de 001500 ainda exigem autorização. Ordem: `20261202000100` … `0900`, `20261202001000` (turmas), `20261202001100` (recepção), `20261202001200` (lista de espera), `20261202001300` (reserva temporária; renomeia `book_public_appointment` para `book_public_appointment_base` e recria os envelopes de grade com `filter_slots_by_holds` por fora). `20261202001400` (CRM etiquetas e tarefas). `20261202001500` (linha do tempo) **aplicada em 03/12 ~07h**. `20261202001600`…`002100` (funil, vínculos, campos, importação, cadastros, delegação) **aplicadas em produção em 04/12** (ver PROGRESS "Terceira aplicação"). **`20261202002200` (fusão), `002300` (empresas), `002400` (preferências), `002500` (governança de segmentos), `002600` (documentos) e `002700` (orçamentos e OS) criadas e testadas localmente, NÃO aplicadas** — aplicar nessa ordem (2300 e 2400 alteram a fusão por patch; 2400 e 2500 alteram funções de produção por patch conferido que falha se a âncora sumir), com nova autorização do dono e backup antes.

## Landing: original preservada + carrossel e vídeo (06/12, PUBLICADA em produção: main 78c6bd0)
O redesenho com fundo azul-marinho (capa "Sua agenda em ordem") foi REJEITADO pelo dono. A referência aprovada é a landing publicada (`7cc09f4`, com vídeo). Capa, vídeo, seções comerciais, preços e FAQ voltaram exatamente a `7cc09f4`; a única novidade é a seção de segmentos logo após o vídeo (`SegmentsSection` + `SegmentCarousel`: cards compactos, 1/2/3 por tela, lista completa sob demanda). Backup do redesenho: `.claude/backup/landing-redesenho-20261206-151822/`. Avisos de `@import` no build são preexistentes (`src/index.css` idêntico ao publicado). Publicada em 06/12 com autorização do dono, só a landing (branch `release/landing-segmentos`). A `feat/multissegmento` continua à frente da `main` com o painel novo (CRM, governança), que só pode ir ao ar junto com as migrations 2200–2500, com nova autorização.

## Última tarefa concluída
- (local, commit seguinte a `28df6e6`) orçamentos e OS (2700): `quote_*`/`wo_*`; versão congelada com hash; aprovação parcial; desconto só no completo; OS leva só itens aprovados; entrega exige pronta + quem retirou. Telas `/admin/quotes`, `/admin/work-orders`, pública `/orcamento/:token` (noindex). Demo `src/features/training/demo/quotes.ts`, tours/artigos `quotes.ts`, E2E `tests/e2e/segments/quotes.spec.ts`. Bug corrigido: no modo legado, desligar `orcamentos` não desligava `ordens_servico` (agora cascata em `resolve.ts` e em `tenant_active_modules` da 2500).
- `28df6e6` documentos e termos (2600): modelos versionados, texto congelado + hash, aceite por link de uso único com nome completo.
- `c6c7a72` preferências de comunicação (2400): regra única `crm_can_contact`; opt-out legado e PARAR/SAIR sempre vencem; salão segmentado exige consentimento para marketing; legado igual; aplicada no enfileiramento (campanha, aniversário, Status, e-mails agendados, inserção direta) e revalidada no despacho (`whatsapp_begin_send`, `client_email_claim`).
- `9bcbd15` governança (2500): RPCs `sa_*` com motivo e histórico imutável; disponibilidade por plano (`business_modules.plans`, nula = todos); versão de template por empresa; catálogo editável; clínico não muda de estado sem revisão; aba "Segmentos" no `/super-admin`.
- `3e316fd` landing: hero e "como funciona" multissegmentos, seção "Escolha seu segmento", 24 páginas (`src/features/marketing/segmentPages.ts`, rotas fixas), sitemap gerado (`scripts/gen-sitemap.cjs`). Preços intactos.
- `a142a2d` onboarding pré-seleciona o segmento vindo de `/register?segmento=`.

## Pausa (06/12 17:51, retomada às 20:00)
Financeiro 2.0 (migration 2800, `/admin/finance`) implementado e **não commitado**: banco 7/7, E2E 6/6, Playwright completo 140/140, tsc/build ok. `npm test` 509/510 — falha "busca do menu: sem acento, palavra-chave e subitens" (provável efeito do novo item "Contas e caixa"); corrigir antes do commit. Não descartar as alterações.

## Próxima tarefa exata
**Financeiro 2.0** (migration 2800): contas a receber e a pagar, parcelas, caixa, estorno, comissões; OS entregue e orçamento aprovado geram título a receber (opt-in, sem cobrança real). Depois: estoque/fornecedores/compras → rotinas por segmento (checklist pet/veículo com fotos) → matrículas/mensalidades (ver `docs/PLANO_MULTISSEGMENTOS.md`). Ainda falta em orçamentos/OS: vínculo visível com animal/veículo na tela (o banco já aceita `p_asset`), fotos/checklist de entrada. Pendente da missão de segmentos: "modo suporte" (ver a experiência da empresa) não foi feito — exige acesso temporário auditável, desenhar antes.

## Como validar
Ver `CLAUDE.md`. Cada migration nova entra na lista de `setup()` dos testes de banco que dependem dela (ex.: `tests/db/reception.test.cjs` aplica todas até 1100).

## Cuidados
- Ao mudar `modules.ts`: `node scripts/gen-segment-seed.cjs` e `node scripts/gen-segment-matrix.cjs`.
- Teste de legado em `tests/segments/segments.test.cjs` usa a regra (planejado/restrito fora), não uma lista fixa.
- E2E dependente de "hoje" usa `page.clock.setFixedTime` (ver `reception.spec.ts`).
- Saída longa pode ser resumida pelo hook RTK: gravar em arquivo e ler.

## Dependências e bloqueios
`BLOCKERS.md` (nenhum impede desenvolvimento local).
