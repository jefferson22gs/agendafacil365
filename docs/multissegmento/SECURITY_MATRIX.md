# SECURITY_MATRIX

Detalhes e evidências do diagnóstico em `RELATORIO_SEGURANCA.md`.

| Item | Status | Evidência / ação |
|---|---|---|
| Repositório público com chaves antigas e ~2.131 contatos no histórico | BLOQUEADO (dono) | tornar privado; reescrita de histórico é irreversível e exige autorização |
| Credenciais coladas no chat desta conversa (GitHub, Supabase, Meta) | BLOQUEADO (dono) | revogar e emitir novas fora do chat; arquivo local apagado |
| Chaves antigas Google/Groq/OpenAI/Mercado Pago/Meta no histórico | BLOQUEADO (dono) | revogar nos consoles |
| Scripts com JWT do projeto Supabase antigo | TESTADO (removidos do HEAD) | commit `d2bfc04`; continuam no histórico |
| Super admin por e-mail fixo | TESTADO (corrigido localmente) | `20261202000100`; aguarda aplicação |
| Isolamento entre salões nas tabelas novas | TESTADO | testes "outro dono/anônimo" em todos os `tests/db/*` novos |
| Módulo desligado não grava pela API | TESTADO | `module_guard_*` |
| Promoções desligadas em saúde (inclusive segmento secundário) | TESTADO | SQL e TS |
| Agenda: anônimo/bot não burla grade, bloqueio ou turma | TESTADO | triggers + testes |
| Lista de espera: oferta/aceite só pela equipe do salão, horário revalidado na grade oficial, escrita direta bloqueada, falha da oferta automática não impede cancelamento | TESTADO | `waitlist-offers.test.cjs` |
| CRM: linha do tempo só para a equipe do salão (SECURITY DEFINER com `salon_staff_can_read`), cliente de outro salão recusado, telefone só associa quando pertence a um único cliente do salão (compartilhado/reutilizado gera aviso de conferência), nunca entre salões, sem dado clínico | TESTADO | `crm-timeline.test.cjs` |
| CRM funil: etapa do negócio só muda pela RPC (gatilho bloqueia UPDATE direto), histórico sem escrita direta, etapa/cliente/responsável do mesmo salão, só dono configura etapas e apaga negócios | TESTADO | `crm-pipeline.test.cjs` |
| CRM vínculos: os dois clientes do mesmo salão (gatilho), clientes do vínculo imutáveis, só dono apaga, permissões de agendar/receber avisos explícitas por vínculo | TESTADO | `crm-relationships.test.cjs` |
| CRM lote 1800–2000: campos e valores só por RPC com tipo/opção validados no banco; importação só dono/admin, prévia sem gravar, ambíguo/conflito nunca associa, consentimento de marketing nunca inferido; cadastros de animais/veículos sem acesso direto à tabela, desligados até o dono ativar | TESTADO | `crm-custom-fields`, `crm-import`, `crm-assets`, `crm-batch-chain` |
| Vínculos só valem com delegação verificada: concessão por finalidade, revisão do gestor, código de uso único (hash, 72 h, 10 tentativas/h), aceite por conta com e-mail confirmado, conferência a cada uso de status/prazo/revogação/vínculo/módulo, dados mínimos, sem financeiro/documentos/prontuário, auditoria de cada ação | TESTADO | `crm-delegations.test.cjs`, E2E |
| Fusão de cadastros: só dono/admin, mesmo salão, prévia com versão (mudou = recusa), transação com trava e chave idempotente, sem fusão parcial; opt-out vence; nenhuma delegação é transferida; FK nova sem regra bloqueia | TESTADO | `crm-merge.test.cjs` |
| Reserva temporária: tabela sem acesso direto, chave aleatória do navegador (só quem tem libera/usa), limite de 20 reservas ativas por salão contra abuso, base da reserva pública não executável por anon | TESTADO | `slot-holds.test.cjs` |
| Webhook Mercado Pago sem HMAC | PENDENTE | mitigado por reconsulta à API |
| Buckets públicos `gallery`/`status-media` (não usar para dado clínico) | PENDENTE | limite de tamanho em `status-media`; módulos clínicos usarão bucket privado |
| MFA para perfis privilegiados | PENDENTE | |
| Auditoria de leitura/alteração (prontuário) | PENDENTE / BLOQUEADO (regulatório) | |
| RBAC granular | PENDENTE | |
| Backups e teste de restauração | BLOQUEADO | sem acesso de gerenciamento ao projeto |
| Prova de concorrência multi-conexão | BLOQUEADO | sem Postgres real local |
| Conformidade por conselho (CFO, CFM, CFP, COFFITO, CFN, CFMV) e LGPD saúde | BLOQUEADO (especialista) | nenhuma declaração de conformidade feita |
