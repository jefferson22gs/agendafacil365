# HANDOFF — como continuar

**Atualizado:** 06/12/2026, após documentos (2600) e orçamentos/OS (2700), locais e não publicados. Controles: `docs/EXECUCAO_INTEGRAL.md` e `docs/PLANO_MULTISSEGMENTOS.md`.

## Retomada de 06/12, 20h — estado atual
Financeiro 2.0 validado localmente após `d5db2b5`: 510/510 Node + PGlite; 140/140 Playwright; TypeScript, treinamento, build e build de demonstração aprovados. A palavra-chave duplicada `comissao` foi removida apenas do item novo do menu; o teste original passou sem alteração. A migration 2800 não foi aplicada em produção. Próxima tarefa: migration 2900 de estoque, fornecedores e compras, começando pelo recebimento idempotente por estabelecimento. Registros de pausa abaixo são históricos.

### Estoque profissional — validado localmente (06/12)
`46faf31` (2900: motor, compras, lotes, FEFO, ajustes, inventário, opt-in) + commit seguinte (2910: ficha técnica, consumo por atendimento/OS, compra → contas a pagar, tela `/admin/inventory`, demo, tour/artigos, E2E). 520/520 Node + PGlite; 148/148 Playwright; tsc, treinamento e builds ok. **Opt-in**: `business_modules.opt_in`; `tenant_active_modules` só inclui com `tenant_modules.enabled AND granted_by_platform`; `set_tenant_module`/`provision_tenant` recusam ligar (`module_requires_platform`). Para usar: Super Admin → aba Segmentos → liberar módulo Estoque com motivo. Pendências do estoque: venda no balcão baixando estoque; consumo a partir da agenda (hoje via OS ou RPC). Entrada da OS (3000) feita localmente: checklist congelado, fotos privadas, retirada autorizada (523/523; 150/150). Próxima tarefa: vínculo de animal/veículo na OS/orçamento e URL assinada das fotos; matrículas (3100) feitas localmente: planos, pacotes, chamada, reposição, mensalidades (527/527; 154/154). Seletor de atividade feito localmente (`src/features/segments/context.ts`, AdminLayout; 531/531; 158/158). Rotina de hoje por segmento feita (3200; 534/534; 162/162). Próxima tarefa: modo suporte feito (3300; 537/537; 166/166). Funções da equipe feitas (3400; 540/540; 168/168). Próxima tarefa: WhatsApp/IA por segmento (o atendente só oferece serviços de segmentos ativos e pergunta a atividade em empresa multissegmento), depois rotinas administrativas clínicas (recursos profissionais seguem bloqueados) e matriz dos 25 segmentos com evidência. Pendência: menu do profissional com função ainda não mostra as telas liberadas (servidor já autoriza; front usa só tenant.modules).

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
