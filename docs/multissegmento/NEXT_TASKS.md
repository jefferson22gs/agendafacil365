# NEXT_TASKS — fila ordenada

Pegue sempre a primeira não concluída. Cada item: migration + RPC + tela + demo + tour/artigo + testes PGlite + E2E + PROGRESS/HANDOFF.

1. ~~Recepção e check-in~~ — FEITO (`20261202001100`). Restante: totem/QR do cliente.
1b. **(antigo 1)** — estados operacionais complementares sem tocar no enum legado (`appointment_status`): tabela `appointment_checkins` (chegou, aguardando, em atendimento, aguardando pagamento, finalizado) com horários, RPCs `checkin_appointment`/`advance_reception_status`, tela `/admin/reception` com fila do dia, tempo de espera, ações rápidas; tela pública de chamada sem nome completo (só iniciais) para segmentos clínicos.
2. **Lista de espera inteligente** — ao cancelar/liberar horário, oferecer à fila (registro de oferta + expiração), sem envio real em teste.
3. **Reserva temporária com expiração** (segurar horário por N minutos durante o checkout público).
4. **CRM 2.0** — tags, tarefas, linha do tempo unificada, funil Kanban configurável, dependentes/responsáveis.
5. **Formulários dinâmicos** (construtor versionado, envio por link seguro, registro de aceite).
6. **Orçamentos → contratos → ordens de serviço** (itens, versões, aprovação por link, conversão em agendamento/OS).
7. **Financeiro 2.0** (razão, contas a pagar/receber, caixa diário, parcelas, estornos auditáveis, comissões).
8. **Estoque e compras** (lotes, validade, movimentações, ficha técnica por serviço).
9. **Pacotes e mensalidades** (planos recorrentes, uso por sessão; reaproveitar `client_credits`).
10. **Motor de automações** + **Minha Rotina**.
11. **Permissões granulares** (papéis do prompt: gerente, recepcionista, financeiro, estoquista...).
12. Especializações por segmento (pets e veículos primeiro: não clínicos), dashboards por segmento, WhatsApp/IA por segmento, Super Admin 2.0, landing/SEO, demos dos 24.

Pendências da agenda que não bloqueiam a fila: turma com recurso (A11), preparação/deslocamento por serviço (A9), calendário por recurso/unidade (A10), vários serviços pelo WhatsApp (A13), prova multi-conexão (B6).
