# Bloqueios e condições para liberação

| Bloqueio | Evidência que falta | Trabalho independente |
|---|---|---|
| Produção | Backup restaurado, staging isolado, inventário das políticas efetivas, ensaio das migrations e aprovação de publicação. A API REST não comprova acesso ao histórico de DDL. | Testar fixtures, RLS e fluxos de interface localmente. |
| Credenciais e histórico público | Revogação coordenada dos segredos expostos e tratamento do histórico com dados pessoais. Remover um arquivo do HEAD não elimina cópias. | Manter branch privada/local e artefatos sem dados reais. Não fornecer novas credenciais em chat. |
| Autorização por módulo | Menu filtrado não impede gravações por APIs legadas. Falta integrar contratos/entitlements, unidade e papel às operações sensíveis. | Testar autorização efetiva antes de abrir qualquer função por segmento. |
| Agenda composta | Prova em duas sessões PostgreSQL independentes, duração total e recursos para todos os itens. | Implementar reserva atômica, expiração e preservação da reserva antiga em caso de conflito. |
| Uso profissional | Revisão por conselho/atividade, privacidade, assinatura, retenção, acesso a registros e imagens; não existe parecer de conformidade neste incremento. | Manter recursos clínicos bloqueados; usar dados fictícios e demonstrações administrativas. |
| Integrações e receitas | Sandbox por provedor, eventos autenticados, duplicatas, reconciliação por tenant, testes de falha e evidência de recebimento. | Desenvolver adaptadores offline; não efetuar cobrança nem mensagem real. |

Seguem pendentes os entregáveis das fases futuras do prompt mestre, inclusive módulos de especialidade, documentação correspondente e evidências das jornadas profissionais de ponta a ponta. A matriz de segmentos descreve o catálogo, não a entrega desses módulos.
