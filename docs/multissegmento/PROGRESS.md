# PROGRESS

Histórico de entregas na branch `feat/multissegmento` (base `main@97933e7`). Só local: sem push, deploy ou migration remota.

| Data | Commit | Entrega | Testes | Migrations |
|---|---|---|---|---|
| 02/12 | `d2bfc04` | Fase 0: super admin pela tabela, remoção de JWT antigo, harness PGlite, diagnóstico | 288/288 | 0100 |
| 02/12 | `a3aafbd` | Núcleo: catálogo 25 segmentos/7 famílias/34 módulos, perfil do tenant, menu dinâmico | 311/311 | 0200, 0300 |
| 02/12 | `3b09dd4` | Onboarding por segmento, demo, treinamento | 311 + E2E 50/50 | — |
| 02/12 | `b9a0703` | Grade de 1 serviço só no servidor | 313/313 | — |
| 02/12 | `dd0bb6a` | Vários serviços: duração somada, itens, reserva atômica | 325 + E2E 52 | 0400 |
| 02/12 | `ead3f88` | Remarcação preservando duração e validando grade | 330 | 0500 |
| 02/12 | `7072425` | Trava de escrita por módulo | 336 | 0600 |
| 02/12 | `a0dbc5e` | Salas, equipamentos, recursos | 342 + E2E 54 | 0700 |
| 02/12 | `8d96d7e` | Recursos para todos os serviços do agendamento | 343 | 0800 |
| 02/12 | `e7892a8` | Bloqueios: feriados, férias, folgas, manutenção | 348 + E2E 56 | 0900 |
| 02/12 | `2500f15` | Docs de progresso | — | — |
| 02/12 | `29b7dbe` | **Turmas com vagas e recorrência semanal** (`/admin/groups`) | 355 + E2E 58 | 1000 |
| 02/12 | `08aacca` | Memória persistente: 12 docs + `CLAUDE.md` + matriz gerada | — | — |
| 02/12 | `9a10398` | **Recepção e check-in**: fila do dia, etapas, tempo de espera/atraso, painel de chamada com iniciais (`/admin/reception`) | 361 + E2E 60 | 1100 |
| 02/12 | `c3cd7a8` | **Lista de espera inteligente**: vaga cancelada oferecida ao próximo compatível (prioridade, antiguidade, grade oficial), prazo de resposta, aceite cria agendamento, recusa/expiração passam adiante, automático opt-in (`/admin/waitlist`) | 370 + E2E 62 | 1200 |
| 02/12 | `022ab5c` | **Reserva temporária**: horário escolhido no link fica segurado 10 min e some da grade de todos os canais; reserva pública consome; opt-in em Configurações → Agendamento | 380 + E2E 66 | 1300 |
| 03/12 | `e0eae69` | **CRM 2.0 parte 1 (só banco)**: etiquetas de clientes e tarefas com responsável/prazo, RLS por papel e módulo | 385 | 1400 |
| 03/12 | local | **Tela CRM** `/admin/crm`: tarefas, etiquetas, vínculo com clientes, demo e treinamento. Sem deploy. | 385 + E2E 68 | — |
| 03/12 | `a0f84e8` | **CRM linha do tempo**: aba Histórico em `/admin/crm` com agendamentos, recepção, lista de espera, tarefas e etiquetas (RPC só leitura) | 389 + E2E 70 | 1500 |
| 03/12 | `927c55e` | **CRM funil Kanban**: aba Funil em `/admin/crm` com etapas configuráveis, negócios, mover com histórico e motivo de perda; eventos no histórico do cliente | 397 + E2E 72 | 1600 |
| 03/12 | `af66913` | **CRM vínculos**: responsáveis legais, dependentes, cônjuges e contatos na aba Histórico, com permissões de agendar/receber avisos | 401 + E2E 74 | 1700 |
| 03/12 | `ee93105` | **CRM lote**: campos personalizados, importação CSV/XLSX/VCF com prévia, cadastros de animais e veículos com ativação por salão; teste de cadeia completa; E2E do histórico estabilizado no celular | 423 + E2E 80 | 1800, 1900, 2000 |
| 04/12 | `43ca62a` | **Delegação verificada**: autorização para agir em nome (agendar / receber avisos) com pedido, revisão, código de uso único, aceite pela conta, revogação e auditoria; área "Pessoas que você representa" no perfil do cliente | 430 + E2E 82 | 2100 |
| 04/12 | `4119a17` | **Fusão auditável de duplicados** (aba Duplicados do CRM) + `docs/PLANO_MULTISSEGMENTOS.md` | 439 + E2E 84 | 2200 (não aplicada) |
| 04/12 | `bcd1b2e` | **Empresas e CNPJ alfanumérico** (aba Empresas do CRM) | 445 + E2E 86 | 2300 (não aplicada) |
| 06/12 | `c6c7a72` | **Preferências de comunicação** (seção na ficha do CRM) | 456 + E2E 90 | 2400 (não aplicada) |
| 06/12 | `9bcbd15` | **Super Admin: gestão de segmentos e módulos** | 466 + E2E 90 | 2500 (não aplicada) |
| 06/12 | `3e316fd` | **Landing multissegmentos + 24 páginas de segmento** | 472 + E2E 96 | — |
| 06/12 | `a142a2d` | Onboarding pré-seleciona o segmento da landing | 472 + E2E 100 | — |
| 06/12 | `28df6e6` | **Documentos e termos**: modelos versionados, emissão com texto congelado + hash, aceite por link de uso único (nome completo), cancelamento com motivo (`/admin/documents`, `/documento/:token`); fusão passa a mover referências por FK composta (`crm_assets`) | 492 + E2E 124 | 2600 (não aplicada) |
| 06/12 | local | **Orçamentos e ordens de serviço**: itens (serviço/produto/livre, opcionais), versão congelada com hash ao enviar, aprovação total/parcial/recusa pelo link ou registrada pela equipe com motivo, desconto só no aprovado completo; OS a partir do aprovado (só itens aprovados) ou avulsa, etapas, entrega exige pronta + quem retirou, travada após entregue/cancelada (`/admin/quotes`, `/admin/work-orders`, `/orcamento/:token`). Correção: desligar um módulo desliga os dependentes também no modo legado (TS + SQL da 2500) | 503 + E2E 134 | 2700 (não aplicada) |

| 06/12 | Financeiro 2.0 | `/admin/finance`: títulos a pagar/receber, parcelas, baixa parcial, estorno, abertura e fechamento de caixa, comissões e lançamento manual a partir de OS. Nenhuma cobrança externa. | 510/510 Node + PGlite; 140/140 Playwright | 2800 (não aplicada em produção) |
| 06/12 | `46faf31` + local | **Estoque profissional** (`/admin/inventory`): itens de revenda e insumo com unidade, mínimo e custo; fornecedores; pedidos com vários itens e recebimento parcial/integral com lote, validade e custo; saídas FEFO; ajustes e devoluções com motivo e responsável; inventário; histórico imutável; ficha técnica de serviços; consumo por atendimento concluído ou OS (uma vez por origem; reabrir não devolve); compra → conta a pagar uma vez por pedido. Módulo **opt-in**: só liga com liberação da plataforma (nem legado nem sugestão de segmento; dono não liga sozinho). | 520/520 Node + PGlite; 148/148 Playwright | 2900 + 2910 (não aplicadas) |
| 06/12 | local | **Entrada da OS** (pet shop, automotivo, oficina, prestadores): modelos de checklist versionados; checklist de entrada congelado e imutável por OS, com conferência do cliente; fotos privadas no bucket `work-order-photos` (caminho reservado pelo servidor, leitura só da equipe do salão); lista de quem pode retirar e entrega recusada para não autorizado (`pickup_not_authorized`). | 523/523 Node + PGlite; 150/150 Playwright | 3000 (não aplicada) |
| 06/12 | local | **Matrículas** (`/admin/memberships`, academia/pilates/personal/professor): planos mensais e pacotes de aulas com validade; matrícula única ativa por plano; chamada do dia sobre as turmas (1000) com crédito usado uma vez por presença (concorrência testada), reposição por falta avisada até o limite; pacote vencido encerra; mensalidade única por matrícula e mês, com conta a receber quando o Financeiro completo está ativo. | 527/527 Node + PGlite; 154/154 Playwright | 3100 (não aplicada) |
| 06/12 | local | **Seletor de atividade** (empresa com 2+ segmentos, ex.: salão + pet shop): Visão geral / um segmento; menu desktop e celular mostram só as rotinas do segmento escolhido + núcleo e módulos compartilhados; escolha guardada na sessão; segmento revogado volta para a visão geral; trocar invalida as consultas em cache. Só navegação: rota e banco continuam autorizando pelos módulos reais. | 531/531 Node + PGlite; 158/158 Playwright | — |
| 06/12 | local | **Rotina de hoje por segmento** no painel inicial: indicadores reais (agenda, OS abertas/prontas, orçamentos com o cliente, turmas e vagas, matrículas, recepção, itens para repor, a receber vencido), cada um só com o módulo ativo; dinheiro e estoque só para gestão; segue a atividade escolhida no menu. Lint: 2 avisos preexistentes em AdminDashboard.tsx. | 534/534 Node + PGlite; 162/162 Playwright | 3200 (não aplicada) |
| 06/12 | local | **Modo suporte do Super Admin**: pré-visualização (configuração, módulos e contagens, sem dado pessoal); sessão autorizada pela empresa (motivo, prazo 15 min–4 h, somente leitura, dados mascarados: iniciais e telefone parcial), revogável pelos dois lados, expira sozinha; auditoria imutável de pedido/aprovação/consulta/encerramento. Sem senha, token ou escrita em nome da empresa; nada clínico, financeiro ou documentos. Corrigido no teste: erro após expirar desfazia a expiração. Aba Suporte no Super Admin; cartão em Configurações → Notificações. | 537/537 Node + PGlite; 166/166 Playwright | 3300 (não aplicada) |
| 06/12 | local | **Funções da equipe** (permissões granulares): gestor, recepção, financeiro, estoquista, atendente sobre a equipe já existente; `tenant_can(salon, perm)` aplicada em contas/caixa, estoque e planos de matrícula; sem função = comportamento de antes; nenhuma função dá acesso clínico; histórico imutável de trocas; cartão em Configurações → Notificações. | 540/540 Node + PGlite; 168/168 Playwright | 3400 (não aplicada) |
| 06/12 | local | **WhatsApp por atividade**: serviço pode pertencer a um segmento da empresa (`services.segment_key`, só segmentos dela; remover o segmento devolve o serviço a geral). Atendente e fluxo guiado perguntam "Para qual atendimento?" quando há 2+ atividades com serviço próprio e só oferecem serviços dela; com 1 atividade, nada muda. Passo novo `SELECT_SEGMENT` incluído na CHECK das sessões (o banco recusaria salvar). Seletor de atividade por serviço em Serviços (só multissegmento). Lint: 1 aviso preexistente em guided.ts. | 544/544 Node + PGlite; 172/172 Playwright | 3500 (não aplicada) |
| 06/12 | local | **Animal/veículo no orçamento e na OS**: escolher o animal ou veículo do cliente (cadastro do CRM) ao criar orçamento e OS; aparece no detalhe; OS gerada do orçamento herda; banco já recusa ativo de outro cliente/salão (`qo_check_links`). | 544/544 Node + PGlite; 174/174 Playwright | — |

## Quarta aplicação e publicação (07/12 ~00h, autorizada pelo dono: "autorizado publicar")
- Conferência: produção em 2100 com nenhuma tabela/coluna do lote; funções-base iguais ao repositório (drift só em `crm_client_timeline`, que o lote não toca); 10 salões, 2.208 clientes, 100 agendamentos, 0 estoque negativo, 0 par (salon_id,id) duplicado.
- Ensaio local da atualização 2100 → 3500 sobre banco populado (`tests/db/upgrade-2200-3500.test.cjs`): aplica e reaplica sem falha; legado intacto; estoque não liga; nenhuma linha criada.
- Backup lógico: 135 tabelas / 11.243 linhas, 316 funções, 260 políticas, 17 crons, sem falha — `C:\Users\Jefferson Santos\backups\agendafacil365\2026-12-07T02-48-51\`.
- Aplicadas uma a uma, todas OK: 2200, 2300, 2400, 2500, 2600, 2700, 2800, 2900, 2910, 3000, 3100, 3200, 3300, 3400, 3500.
- Pós-checagem: 43 tabelas novas, todas com RLS e vazias; anônimo sem acesso a tabelas novas e só às RPCs públicas previstas (link de orçamento/documento e serviços por atividade); estoque `available` opt-in em 0 salões; prontuário/odontograma/convênios seguem `restricted` (0 salões); bucket de fotos privado; 0 serviços reclassificados; CHECK do robô aceita SELECT_SEGMENT; 17 crons; grade oficial idêntica antes/depois (8.331 horários, hash por salão igual); 100 agendamentos inalterados.
- Publicação: `main` mesclada na branch (conflito só em `App.tsx`; a versão da branch já continha as rotas da landing; landing sem diferença) e `main` avançada por fast-forward `fcec79c → 81fb127`; deploy de produção Vercel OK (bundle novo no ar). Edge Functions `whatsapp-inbound-worker` v47 e `whatsapp-chatbot` v43 publicadas, `verify_jwt` mantido.
- Conferido no site: `/`, páginas de segmento, `/login`, `/admin/*` novos, links públicos e sitemap 200; landing com 3 vídeos e carrossel de 24 segmentos avançando sozinho; 0 erro de JS em 390 e 1440 px.
- Validação do commit publicado: `npm test` 547/547, Playwright 174/174, tsc, training:check, `build`, `build:demo`.
- **Não publicado:** demonstração (`demo.agendafacil365.com.br`, projeto Vercel estático separado) — sem sessão da Vercel nesta máquina; segue com o build antigo (rotas novas mostram "Página não encontrada" na demo).
## Quinta aplicação e publicação (07/12 ~06h30, autorizada pelo dono: "autorizado publicar 3600")
- Pré-checagem: `tabs`/`tab_items` inexistentes, módulo `comandas` ausente, funções-base (`tenant_can`, `fin_insert_entry`, `fin_pay`, `inv_take`, `qo_next_number`) presentes, âncora do mapa de fusão presente; 10 salões, 100 agendamentos, 0 lançamentos financeiros, estoque somado 53.
- Backup lógico: 183 tabelas / 11.257 linhas, 480 funções, 309 políticas, 17 crons, sem falha — `C:\Users\Jefferson Santos\backups\agendafacil365\2026-12-07T09-32-41\`.
- Aplicada só `20261202003600` (OK, 1,9 s).
- Pós-checagem: `tabs` e `tab_items` com RLS e vazias; `comandas` `available`, depende de agenda + financeiro completo, sugerido para salão, barbearia, manicure e estética avançada; CHECK de origem aceita `tab`; fusão move `tabs.client_id`; anônimo sem acesso a tabelas e RPCs `tab_*`; 0 lançamentos criados; estoque 53 (inalterado); prontuário/odontograma/convênios `restricted`; 17 crons. Os 10 salões estão em modo legado e já tinham o Financeiro completo, então a tela Comandas aparece no menu deles (nenhum dado criado; nada muda até alguém abrir uma comanda).
- Grade oficial idêntica antes, depois da aplicação e depois do deploy (hash por salão igual); 100 agendamentos inalterados.
- Publicação: branch enviada; `main` por fast-forward `81fb127 → 0a5f1a5`; Vercel publicou o bundle `index-C9DQ0Vse.js`; `/`, `/login`, `/admin/tabs`, `/admin/finance`, `/admin/inventory`, `/super-admin` e sitemap 200. Sem mudança em Edge Functions (nenhum código do robô alterado desde a 3500).
- Validação do commit publicado: `npm test` 552/552, Playwright 178/178, tsc, training:check, `build`, `build:demo`.
- Demonstração segue sem deploy (B9).

| 07/12 | `09f1e0e` (publicado) | **Menu por função**: profissional com função vê atalhos na área dele e, no painel, só as telas da função; o painel acha o salão pelo vínculo de equipe. | 549/549; 174/174 | — |
| 07/12 | `418961c` (publicado) | **Comandas** (salão, barbearia, manicure, estética avançada): abrir pelo cliente ou pelo agendamento; serviços por profissional e produtos; fechar é atômico e único: baixa produtos (FEFO se o estoque estiver ativo, senão saldo simples), título a receber por profissional com comissão, desconto rateado, pagamento registrado, agendamento concluído. Sem saldo, nada é lançado. Recepção abre; fechar exige permissão financeira. Módulo novo `comandas` fora do seed (ADDED_LATER no gerador). | 552/552 Node + PGlite; 178/178 Playwright | 3600 (aplicada 07/12) |
| 07/12 | `00c6346` | **Fila de chegada (encaixe/walk-in)** — aba em Recepção: senha do dia por ordem de chegada (só nome, sem telefone; cliente cadastrado opcional), serviço e profissional preferido; lista com espera, quantos na frente e quem está livre agora. "Atender agora" decidido no servidor: ordem de chegada (passar na frente exige motivo registrado), profissional apto ao serviço, sem folga/bloqueio, sem atendimento em andamento e sem agendamento no intervalo; cria o agendamento confirmado de agora (sem telefone = sem WhatsApp) já "em atendimento"; finalizar segue pela Recepção. Idempotente (chave de pedido; repetir atender devolve o mesmo). Fusão de clientes move a senha. Recepção passou a achar o salão também para a equipe. | 564/564 Node + PGlite; 182/182 Playwright | 3700 (não aplicada) |

## Landing — original preservada + carrossel de segmentos (06/12, local)
Redesenho anterior rejeitado e desfeito (backup em `.claude/backup/landing-redesenho-20261206-151822/`). Capa, vídeo e seções comerciais idênticas a `7cc09f4` (publicado). Novo: seção de segmentos após o vídeo com carrossel de cards (24 segmentos, fotos WebP, 1/2/3 por tela, autoplay 7 s com pausas, lista completa sob demanda). `npm test` 479/479; Playwright 116/116; `build` e `build:demo` ok; capturas 360/390/768/1280/1440 sem overflow nem erro de console. Não publicado.

## Carrossel sempre automático (06/12, publicado: main fcec79c)
Pedido do dono: passar sozinho sem apertar play. A cada 5 s, inclusive com "reduzir movimento"; setas/seletor/arrastar seguram 8 s e retomam; só o botão Pausar para. Versão de publicação: 446/446, Playwright 110/110, builds ok. Conferido no site em 390 e 1440 px: 1 → 2 → 3 → 4 em ~17 s sem clicar, 0 erro JS.

## Publicação da landing (06/12, autorizada pelo dono: "pode subir em produção")
Só a landing, montada em cima de `7cc09f4` (branch `release/landing-segmentos`, commit `78c6bd0`); `main` avançada por fast-forward `7cc09f4..78c6bd0`; deploy de produção Vercel OK. No ar: capa e seções originais, vídeo de 1 min (1080x1920) com a apresentação de 2 min mantida, seção de segmentos após o vídeo (24 cards com fotos), 24 páginas de segmento, sitemap com 30 URLs, pré-seleção do segmento no cadastro. Validação da versão publicada: `npm test` 446/446, Playwright 110/110, `build` e `build:demo` ok. Conferido no site: rotas 200, vídeo toca (0 MP4 baixado antes do play), 24 cards, 0 erro JS em 390 e 1440 px. **Fora da publicação:** telas do painel que dependem das migrations 2200–2500 (não aplicadas). **Banco não alterado.**

## Aplicação em produção (03/12, ~00h35–00h45, autorizada pelo dono)
- Backup lógico completo antes (Management API, sem pg_dump/Docker): 99 tabelas / 10.819 linhas com contagem conferida, 223 funções, 56 triggers, 180 políticas, grants, cron (17), índices, constraints — em `C:UsersJefferson Santosackupsagendafacil3656-12-03T03-35-32` (fora do repositório). Não há backups diários no plano (API: lista vazia, PITR desligado).
- Pré-checagem: as 5 funções que as migrations substituem eram idênticas às do repositório (sem divergência de produção); tabelas novas inexistentes; `super_admins` com 1 linha ainda sem `user_id` e conta confirmada (a 0100 vinculou).
- Aplicadas uma a uma, todas OK: `20261202000100`…`20261202001400` (14).
- Pós-checagem: grade oficial dos próximos 7 dias de todos os salões × profissionais × serviços **idêntica** antes/depois (8.331 horários, hash por salão igual); 100 agendamentos inalterados; 10/10 salões em modo legado com cupons/produtos/pacotes/fidelidade/galeria/retornos ativos; nenhuma flag ligada (lista de espera automática e reserva temporária desligadas); super admin vinculado (1); funções internas sem acesso anon; fila do pg_net vazia.
- **Publicação do front (03/12, autorizada pelo dono):** branch enviada ao GitHub; pré-visualização Vercel OK; `main` avançada por fast-forward de `97933e7` para `3603e7f` (sem merge commit); deploy de produção Vercel OK; `agendafacil365.com.br` e `demo.agendafacil365.com.br/admin` respondem 200 com o bundle novo; grade oficial idêntica e 100 agendamentos inalterados após o deploy. Antes: npm test 385/385, Playwright 66/66, tsc, training:check, build ok; lint geral com 168 erros já existentes na main (arquivos novos da branch sem erro).
- Rollback do front: na Vercel, "Promote" do deploy anterior (`97933e7`) ou `git revert` na main. Rollback do banco: comentários no fim de cada migration.

## Segunda aplicação e publicação (03/12 ~07h, autorizada pelo dono: "aplicar e publicar")
- Correção antes de aplicar (`0d2b9f5`): vínculo de registros antigos pelo telefone só quando a chave normalizada de produção (`portal_phone_key`) pertence a UM único cliente do salão; telefone compartilhado (7 casos em produção) não associa e gera aviso de conferência; nunca cruza salões. Testes 6/6.
- Backup lógico novo: 122 tabelas / 11.155 linhas, 280 funções, sem falha — `C:\Users\Jefferson Santos\backups\agendafacil365\2026-12-03T10-08-18\`.
- Aplicada só `20261202001500` (função de leitura). Grade oficial idêntica antes/depois (8.331 horários), 100 agendamentos inalterados, anon sem acesso à função.
- Validação local antes do envio: npm test 391/391, Playwright 70/70, tsc, training:check, build, lint dos arquivos do CRM; varredura de segredos no diff: 0.
- Publicação: `main` avançada por fast-forward de `3603e7f` para `0d2b9f5` (Vercel publica a partir da main).

## Terceira aplicação e publicação (04/12 ~09h, autorizada pelo dono: "aplicar e publicar")
- Conferência: só as 6 migrations novas no diff (`001600`…`002100`), nenhuma aplicada alterada; varredura de segredos no diff (4.233 linhas novas): 0; seed em dia.
- Pré-checagem em produção: tabelas do lote inexistentes; âncora de patch da linha do tempo presente; `portal_phone_key`, `tenant_segments`, `sha256` disponíveis; `clients` sem par (salon_id, id) duplicado (índice único de 2000 seguro); `pets`/`veiculos` em `planned`.
- Backup lógico novo: 122 tabelas / 11.218 linhas, 281 funções, 245 políticas, 17 crons, sem falha — `C:\Users\Jefferson Santos\backups\agendafacil365\2026-12-04T12-02-29\`.
- Aplicadas uma a uma, todas OK: 1600, 1700, 1800, 1900, 2000, 2100.
- Pós-checagem: 12 tabelas novas com RLS ligada, todas vazias; linha do tempo com funil e vínculos; anônimo sem acesso a tabelas e RPCs novas; funções internas sem acesso de `authenticated`; cadastros de animais/veículos desligados em todos os salões; 2.208 clientes e 100 agendamentos inalterados; consentimento de marketing 0 antes e depois (igual ao backup); 17 crons ativos; grade oficial idêntica (8.331 horários) antes, depois da aplicação e depois do deploy.
- Publicação: `main` por fast-forward de `0d2b9f5` para `7cc09f4`; deploy de produção Vercel OK; `/`, `/admin/crm`, `/profile` e a demo respondem 200; código do CRM e da área de autorizações presente nos arquivos publicados.
- Validação local do commit publicado (04/12): npm test 430/430, Playwright 82/82, tsc, training:check, build ok.

## Auditoria de retomada (02/12, 22 h)
Conferido no checkout: branch `feat/multissegmento`, HEAD `2500f15`, árvore limpa (só `.claude/`), 9 migrations `202612020001..0900`, 348/348 antes desta retomada. Fluxos reauditados por teste executado: motor de segmentos, onboarding, menu/terminologia, trava de módulo, super admin, agenda (1 e vários serviços), remarcação, recursos, bloqueios — todos verdes na suíte completa.

## Estado por área
Ver `MODULE_MATRIX.md` (módulos), `SEGMENT_MATRIX.md` (25 × 21), `SECURITY_MATRIX.md`, `TEST_MATRIX.md`. Nenhum segmento concluído pelos critérios de `ACCEPTANCE_CRITERIA.md`.
