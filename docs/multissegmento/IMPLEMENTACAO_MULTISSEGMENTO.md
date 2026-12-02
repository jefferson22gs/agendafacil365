# Implementação Multissegmento 2.0 — documento de progresso

Fonte de requisitos: prompt mestre "MISSÃO PRINCIPAL — AGENDA FÁCIL 365 MULTISSEGMENTO 2.0" (02/12/2026).
Branch: `feat/multissegmento` (base `main@97933e7`). Produção: projeto Supabase `ocbwsaydgkiseeardjga`, 10 salões, 2.208 clientes, 13 assinaturas.

> **Como retomar:** leia a seção "Estado atual" e a "Próxima ação". Cada entrega tem critério de aceite e evidência. Nada é marcado como concluído sem teste executado.

## Classificação de status (§32 da missão)
`VALIDADO` implementado e testado · `AG_INTEGRACAO` implementado, aguardando credencial/provedor · `AG_HOMOLOG` implementado, aguardando homologação/aplicação em produção · `BLOQUEADO` · `EM_DEV` · `PLANEJADO`

## Escala e premissa honesta
A missão descreve o equivalente a vários produtos (ERP clínico com prontuário/TISS, ERP de oficina, academia com catraca, financeiro com razão e NFS-e, construtor de automações...). Isso é trabalho de muitos meses de equipe. A estratégia é: **núcleo compartilhado primeiro** (segmentos, módulos, permissões, agenda única no servidor), depois módulos universais, depois especialização por segmento — cada incremento pequeno, testado e reversível, sem quebrar os 10 salões em produção. Módulos clínicos ficam **desabilitados para uso real** até validação regulatória (§24).

## Bloqueios atuais (detalhes em `PENDENCIAS_E_BLOQUEIOS.md`)
| ID | Bloqueio | Impacto | Quem resolve |
|---|---|---|---|
| B1 | Sem `DATABASE_URL` nem token `sbp_` — a chave `sb_secret` não executa DDL | Migrations escritas e testadas em PGlite, **não aplicadas** em produção | Dono: colar a senha do banco ou um token `sbp_` em `.env.claude.local` |
| B2 | Repositório público com credenciais e contatos no histórico | Risco LGPD/segurança | Dono: tornar privado + revogar chaves (ver `RELATORIO_SEGURANCA.md`) |
| B3 | Sem projeto de homologação | Toda validação de banco é PGlite local | Dono: criar projeto Supabase de staging (opcional) |
| B4 | Validação regulatória (CFO/CFM/CFP/COFFITO/CFN/CFMV, LGPD saúde, TISS) | Módulos clínicos não podem ir para uso real | Especialista jurídico/regulatório |

## Fases e progresso

### Fase 0 — Diagnóstico e proteção
| Item | Status | Evidência |
|---|---|---|
| Inventário do código e do banco real (108 tabelas/views, 180 RPCs expostas) | VALIDADO | leitura REST de produção 02/12 |
| Alinhar pasta local ao GitHub (cópia estava 2 semanas atrasada) | VALIDADO | 68 arquivos conferidos no histórico antes de substituir |
| Baseline de testes | VALIDADO | `npm test`: 282/282; `tsc` OK; `npm run build` OK (15 s) |
| Correção do checkout CRLF que quebrava 1 teste no Windows | VALIDADO | `core.autocrlf=false` |
| Varredura de segredos no histórico | VALIDADO | `RELATORIO_SEGURANCA.md` |
| Remover arquivos com JWT do projeto antigo | VALIDADO | commit da Fase 0 |
| Super admin por tabela (fim do e-mail fixo) | AG_HOMOLOG | migration `20261202000100` + teste PGlite |
| Backup verificável / ambiente de homologação | BLOQUEADO | B1, B3 |

### Fase 1 — Núcleo multissegmento
| Item | Status |
|---|---|
| Catálogo: 7 famílias, 24 segmentos + Outros, módulos com dependências e estado | EM_DEV |
| Tabelas `business_segments`, `business_modules`, `tenant_segments`, `tenant_modules`, `tenant_settings` + RLS | EM_DEV |
| Provisionamento transacional e idempotente (`provision_tenant`) | EM_DEV |
| Salões existentes sem segmento = experiência atual inalterada (modo legado) | EM_DEV |
| Menu dinâmico por módulo; terminologia por segmento | EM_DEV |
| Onboarding em 5 etapas com progresso salvo | EM_DEV |
| Segmentos configuráveis pelo Super Admin sem código | PLANEJADO |
| RBAC granular (`custom_roles`, `role_permissions`, `tenant_memberships`) | PLANEJADO |

### Fase 2 — Módulos universais
Agenda 2.0 (disponibilidade única no servidor, recursos/salas/equipamentos, capacidade, recorrência, reserva temporária), Recepção, CRM 2.0, Formulários, Documentos, Financeiro 2.0 (razão), Estoque, Orçamentos/OS, Motor de automações. **PLANEJADO.** Primeiro item: eliminar a divergência de cálculo de horários entre `useSalon.getAvailableTimeSlots` (cliente) e `get_available_time_slots` (servidor) e calcular duração somada para múltiplos serviços.

### Fase 3 — Especialização dos 24 segmentos
Matriz em `MATRIZ_SEGMENTOS_MODULOS.md`. Ordem: Odontologia (estrutura o núcleo clínico) → saúde → beleza → pet → fitness → auto → business. **PLANEJADO.**

### Fases 4–7
IA/WhatsApp por segmento, PWAs por perfil, Super Admin 2.0, landing pages e SEO, demos dos 24 segmentos, treinamento, homologação, publicação controlada. **PLANEJADO.**

## Estado atual
Checkpoint local de 02/12/2026 (prevalece sobre as estimativas da tabela acima): catálogo, seed, RPCs e menu implementados; validados em testes locais. Assistente pós-cadastro acessível em Configurações: seleção de atividade, perguntas pertinentes, revisão e aplicação. Identidade permanece no formulário existente. Playwright: 50/50 jornadas de configuração na demo (25 opções × desktop/celular Chromium). Não são 50 jornadas profissionais completas. Fase 2 iniciada: disponibilidade individual do hook compartilhado passou a consultar a RPC existente. Suíte final: 313/313. Sem homologação remota, push ou deploy. O arquivo temporário com credenciais foi removido; não enviar credenciais novas ao chat.

## Próxima ação
Concluir a Fase 1 (catálogo + migrations + RPC + menu + onboarding), com testes PGlite e node; depois disso, Fase 2 / Agenda.

## Registro de commits
| Commit | Conteúdo |
|---|---|
| (preenchido a cada entrega) | |
