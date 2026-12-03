# NEXT_TASKS — fila ordenada

Pegue sempre a primeira não concluída. Cada item: migration + RPC + tela + demo + tour/artigo + testes PGlite + E2E + PROGRESS/HANDOFF.

1. ~~Recepção e check-in~~ — FEITO (`20261202001100`). Restante: totem/QR do cliente.
2. ~~Lista de espera inteligente~~ — FEITO (`20261202001200`). Restante: envio da oferta por WhatsApp e link de aceite pelo cliente (depende do motor de automações e de consentimento).
3. ~~Reserva temporária com expiração~~ — FEITO (`20261202001300`). Restante: reserva no fluxo do WhatsApp; prazo configurável.
4. **CRM 2.0** — tarefas e etiquetas testadas localmente; próxima: linha do tempo unificada, funil Kanban configurável, dependentes/responsáveis.
5. **Formulários dinâmicos** (construtor versionado, envio por link seguro, registro de aceite).
6. **Orçamentos → contratos → ordens de serviço** (itens, versões, aprovação por link, conversão em agendamento/OS).
7. **Financeiro 2.0** (razão, contas a pagar/receber, caixa diário, parcelas, estornos auditáveis, comissões).
8. **Estoque e compras** (lotes, validade, movimentações, ficha técnica por serviço).
9. **Pacotes e mensalidades** (planos recorrentes, uso por sessão; reaproveitar `client_credits`).
10. **Motor de automações** + **Minha Rotina**.
11. **Permissões granulares** (papéis do prompt: gerente, recepcionista, financeiro, estoquista...).
12. Especializações por segmento (pets e veículos primeiro: não clínicos), dashboards por segmento, WhatsApp/IA por segmento, Super Admin 2.0, landing/SEO, demos dos 24.

Pendências da agenda que não bloqueiam a fila: turma com recurso (A11), preparação/deslocamento por serviço (A9), calendário por recurso/unidade (A10), vários serviços pelo WhatsApp (A13), prova multi-conexão (B6).

## Operação Master (prompt do dono, 03/12) — itens novos ou reforçados
Mesma missão, sem reduzir escopo. Além da fila acima:
- Lista de espera: envio da oferta por WhatsApp (via outbox, com consentimento), aceite por link seguro e pelo WhatsApp.
- Reserva temporária no chatbot; limites por sessão.
- Agenda: recorrências de agendamento individual, serviços simultâneos/sequenciais, deslocamento, prova de concorrência.
- Módulos universais 1–58 do prompt (inclui campos personalizados, multiunidades, MFA, auditoria, BI, portal do cliente, integrações fiscais).
- Matriz 25 segmentos × 24 critérios (adicionar Relatórios, Testes, Segurança, Homologação ao gerador `scripts/gen-segment-matrix.cjs`).
- Motor de automações com outbox/filas/idempotência + Minha Rotina com rotinas por segmento (não reutilizar o mesmo template).
- Super Admin com as 25 abas; suporte com acesso temporário auditável.
- Landing pages e demos dos 24 segmentos; treinamento por segmento e por perfil.
- Plano de rotação de credenciais (sem executar) e ambiente de homologação separado.
