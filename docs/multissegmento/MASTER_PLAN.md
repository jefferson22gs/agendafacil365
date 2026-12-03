# MASTER_PLAN — Agenda Fácil 365 Multissegmento 2.0

Resumo persistente do prompt mestre (02/12/2026) e da instrução de continuidade. Use este arquivo no lugar do prompt original.

## Objetivo
Evoluir (sem reconstruir) o Agenda Fácil 365 para SaaS multitenant, multissegmento, multimódulo e multiunidade, com experiência especializada por segmento, preservando clientes, marca, domínio, infraestrutura e integrações atuais.

## Escopo obrigatório
- **7 famílias comerciais:** 365 Dental, Health, Beauty, Pet, Fitness, Auto, Business (classificação, não apps separados).
- **24 segmentos + Outros:** odontologia, clínicas médicas, estética avançada, psicologia, fisioterapia, nutrição, podologia, massoterapia, veterinária, pet shop, salão de beleza, barbearia, manicure, tatuagem e piercing, personal trainer, pilates, academia, estética automotiva, oficina mecânica, consultoria, professores particulares, fotógrafos, prestadores de serviços, locação de espaços; e Outros Serviços (configurável).
- **Núcleo:** motor de segmentos, módulos com dependências e feature flags, terminologia, onboarding em 5 etapas, menu dinâmico, permissões granulares (RBAC + contexto), multiunidades.
- **Módulos universais (ordem da continuidade):** agenda 2.0 → recepção/check-in/fila → CRM 2.0 → formulários → documentos → prontuário modular → orçamentos → contratos → ordens de serviço → planos de tratamento → projetos/tarefas → financeiro 2.0 (pagar, receber, caixa, parcelamento, comissões) → estoque e compras → pacotes e mensalidades → motor de automações → Minha Rotina → gestão de recursos → permissões granulares.
- **Especialização dos 24 segmentos** (seção 14 do prompt mestre): telas, dados, regras, automações, indicadores, treinamento, demo e landing de cada um.
- **IA (Gemini) e WhatsApp (Evolution + Meta):** prompts, menus, bases de conhecimento e ferramentas por segmento; sem SQL livre, sem decisões clínicas.
- **Experiência:** design premium, dashboards por segmento, busca global, Minha Rotina, PWAs por perfil, Super Admin completo, landing pages e SEO por segmento, demos dos 24 segmentos, treinamento por módulo.
- **Segurança:** LGPD, RLS, MFA, auditoria, buckets privados, conselhos profissionais (CFO, CFM, CFP, COFFITO, CFN, CFMV), matriz de conformidade.

## Regras inegociáveis
Preservar clientes atuais e preços contratados; sem dados fictícios em produção; nada só visual; toda ação validada no backend; sem inventar resultados de teste; sem decisões clínicas por IA; sem deploy destrutivo; segmento só é "concluído" com todos os critérios de `ACCEPTANCE_CRITERIA.md`.

## Estratégia
Núcleo compartilhado primeiro, depois módulos universais, depois especializações (odontologia primeiro, estrutura o núcleo clínico). Entregas pequenas, testadas e reversíveis na branch `feat/multissegmento`. Publicação só com homologação e autorização.

## Escala (honestidade)
O escopo equivale a vários produtos e muitos meses de equipe. Progresso real está em `PROGRESS.md`; nada é marcado como concluído sem evidência.
