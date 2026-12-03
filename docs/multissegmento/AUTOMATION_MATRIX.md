# AUTOMATION_MATRIX

O motor universal de automações (gatilho → condição → atraso → ação, com simulador, histórico, idempotência, DLQ) está **PENDENTE**.
Abaixo, o que já existe no sistema (legado, verificado no código) e o que a missão pede.

| Automação | Situação | Onde |
|---|---|---|
| Confirmação, lembretes (minutos configuráveis), cancelamento, remarcação por WhatsApp | LEGADO, funcionando em produção | `whatsapp_enqueue_appointment_event`, `whatsapp_enqueue_reminders` (cron 1 min), `whatsapp_outbox` |
| Pedido de avaliação 1 h após concluir | LEGADO | `whatsapp_enqueue_review_request` |
| Aniversário com cupom opcional | LEGADO | `whatsapp_enqueue_birthdays` (cron horário) |
| Retorno de procedimento (WhatsApp + e-mail + push) | LEGADO | `process-return-alerts` |
| Relatórios e alertas ao dono (Insights) | LEGADO | `insights-reports` (cron 15 min) |
| Push ao dono/cliente por evento | LEGADO | `push_outbox` + `send-push-notification` |
| Bloqueio/turma/recurso refletindo na agenda de todos os canais | TESTADO (novo) | triggers e grade oficial |
| Lista de espera oferece vaga liberada | TESTADO (sem envio) | `20261202001200`: oferta registrada com prazo, recusa/expiração passam ao próximo; automático ao cancelar opt-in por salão (`feature_flags waitlist.auto_offer`). Envio por WhatsApp e aceite pelo cliente via link: PENDENTE |
| Cobranças, parcelas, mensalidades | PENDENTE | depende do Financeiro 2.0 |
| Orçamentos/documentos pendentes, OS, estoque baixo, validade | PENDENTE | dependem dos módulos |
| Rotinas diária/semanal/mensal (Minha Rotina) | PENDENTE | |
| Automações por segmento (ex.: vacinação, manutenção ortodôntica) | PENDENTE / BLOQUEADO (clínico) | decisões clínicas ficam com o profissional |
| Simulador, histórico, retentativa, horários silenciosos, anti-loop | PARCIAL | outbox legado já tem idempotência, retentativa e backoff; resto pendente |

Regra: nenhuma automação dispara mensagem/cobrança real em teste ou demo; automação clínica depende de definição do profissional.
