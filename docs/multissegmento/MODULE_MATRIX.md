# MODULE_MATRIX — módulos universais

Status conforme `ACCEPTANCE_CRITERIA.md`. "Legado" = já existia antes da missão (não reavaliado como versão 2.0).

| # | Módulo | Status | Evidência / observação |
|---|---|---|---|
| — | Motor de segmentos, módulos, terminologia, onboarding, menu dinâmico | TESTADO | 13 + 11 testes; E2E onboarding 25×2 |
| — | Trava de escrita por módulo no banco | TESTADO | `module-guard.test.cjs` (5) |
| — | Super admin por tabela | TESTADO | `super-admin.test.cjs` (6) |
| A1 | Agenda: grade única no servidor (1 serviço) | TESTADO | `slots.test.cjs` |
| A2 | Agenda: vários serviços, duração somada, reserva atômica idempotente | TESTADO | `appointment-items.test.cjs` (9), E2E página pública |
| A3 | Agenda: remarcação atômica pelo link | TESTADO | `reschedule.test.cjs` (5) |
| A4 | Agenda: salas/equipamentos/recursos, capacidade, higienização | TESTADO | `resources.test.cjs`, E2E `/admin/resources` |
| A5 | Agenda: bloqueios (feriado, férias, folga, manutenção) | TESTADO | `resources.test.cjs` (5 de bloqueio), E2E `/admin/blocks` |
| A6 | Agenda: turmas com vagas e recorrência semanal | TESTADO | `group-sessions.test.cjs` (7), E2E `/admin/groups` |
| A7 | Agenda: reserva temporária com expiração | TESTADO | `slot-holds.test.cjs` (9), unitário `holdSlot`, E2E página pública + configuração; opt-in por salão (`agenda.slot_hold`), 10 min, some da grade de todos os canais |
| A8 | Agenda: lista de espera inteligente (oferta de vaga com prazo) | TESTADO | `waitlist-offers.test.cjs` (9), E2E `/admin/waitlist`; sem envio de mensagem (registro para a equipe avisar); automático opt-in por salão |
| A9 | Agenda: preparação/deslocamento por serviço; serviços simultâneos | PENDENTE | higienização só por recurso |
| A10 | Agenda: visão por recurso/profissional/unidade (calendário) | PENDENTE | calendário legado por profissional |
| A11 | Agenda: turma com recurso (sala/aparelho) | BLOQUEADO (técnico) | recusada de propósito (falha fechada) |
| A12 | Prova de concorrência com 2 conexões Postgres reais | BLOQUEADO | sem Postgres real local (PGlite = 1 conexão) |
| A13 | Agenda: canais WhatsApp usando o mesmo motor | PARCIAL | WhatsApp já usa `get_available_time_slots` (agora com recursos/bloqueios/turmas); vários serviços pelo bot não |
| 1 | Central de recepção | TESTADO | `reception.test.cjs` (6), E2E `/admin/reception` |
| 2 | Check-in e fila | TESTADO | etapas, espera/atraso, painel de chamada só com iniciais; totem de autoatendimento e QR do cliente: PENDENTE |
| 3 | CRM universal 2.0 | PARCIAL | Tarefas e etiquetas testadas no banco (1400) e na demo (`crm.spec.ts`, desktop e celular). Tela local `/admin/crm`. Linha do tempo unificada (`20261202001500`, `crm-timeline.test.cjs` 4, E2E): agendamentos (inclui antigos só por telefone), recepção, lista de espera/ofertas, tarefas, etiquetas. Funil Kanban (`20261202001600`, `crm-pipeline.test.cjs` 6, E2E): etapas configuráveis pelo dono (padrão automático), negócios com valor/responsável/origem, mover só pela RPC com histórico, motivo obrigatório ao perder, totais por etapa, eventos na linha do tempo. Vínculos (`20261202001700`, `crm-relationships.test.cjs` 4, E2E): responsável legal, dependente, cônjuge, contato de emergência, com "pode agendar" e "recebe avisos"; mesmo salão, sem duplicata/autovínculo; no histórico dos dois lados. Campos personalizados por salão/segmento com tipos validados no banco (`20261202001800`, 4 testes + E2E); importação CSV/XLSX/VCF com prévia, normalização (`portal_phone_key`), duplicidade/ambíguo/conflito e confirmação, sem consentimento implícito (`20261202001900`, 11 testes + E2E); animais e veículos ligados ao cliente, ativação por salão começando desligada, placa conferida (`20261202002000`, 4 testes + E2E); cadeia 0100→2000 integrada (`crm-batch-chain`, 3). Delegação verificada (`20261202002100`, `crm-delegations.test.cjs` 7, E2E): pedido com comprovação, revisão do gestor, código de uso único (só hash), aceite pela conta com e-mail confirmado, vínculo/prazo/revogação conferidos a cada uso, finalidades isoladas, agenda pela grade oficial, avisos em caixa interna, auditoria; sem financeiro, documentos ou prontuário. Fusão auditável (`20261202002200`, `crm-merge.test.cjs` 9, E2E): sugestões sem unir sozinho, prévia lado a lado com inventário de referências e versão, transação com trava e idempotência, absorvido ocultado (política restritiva) e guardado em snapshot, opt-out vence, delegações vivas do absorvido revogadas, toda FK para clients mapeada (FK nova bloqueia). Empresas (`20261202002300`, `crm-companies.test.cjs` 5 + `cnpj.test.cjs` + E2E): CNPJ numérico e alfanumérico (DV ASCII−48, máscara, zeros e letras preservados, único por salão), pessoas ligadas com papel comercial e período, fusão recria o vínculo. **Pendentes:** preferências de comunicação, documentos, integração com WhatsApp/automações. |
| 4 | Formulários dinâmicos | PENDENTE | |
| 5 | Central de documentos | PENDENTE | contrato Autentique legado (SaaS) |
| 6 | Prontuário profissional modular | BLOQUEADO (regulatório) | `restricted` |
| 7 | Orçamentos | PENDENTE | |
| 8 | Contratos | PENDENTE | |
| 9 | Ordens de serviço | PENDENTE | |
| 10 | Planos de tratamento | BLOQUEADO (regulatório) | depende de prontuário |
| 11 | Projetos e tarefas | PENDENTE | |
| 12–17 | Financeiro 2.0 (pagar, receber, caixa, parcelamento, comissões, repasses) | PENDENTE | financeiro legado (faturamento de concluídos) |
| 18–19 | Estoque profissional, compras e fornecedores | PENDENTE | produtos com estoque simples (legado) |
| 20 | Pacotes e mensalidades | PARCIAL (legado) | pacotes/créditos legados; mensalidades pendentes |
| 21 | Motor universal de automações | PENDENTE | automações WhatsApp legadas por evento |
| 22 | Minha Rotina | PENDENTE | |
| 23 | Gestão de recursos | TESTADO | = A4 |
| 24 | Permissões granulares (RBAC) | PENDENTE | hoje: dono/admin/profissional/cliente |
