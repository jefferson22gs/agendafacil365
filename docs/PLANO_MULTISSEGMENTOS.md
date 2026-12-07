# PLANO MULTISSEGMENTOS — matriz por segmento

Vinculado a `docs/EXECUCAO_INTEGRAL.md` (controle geral) e `docs/multissegmento/HANDOFF.md` (retomada). A matriz 25 × 21 gerada do catálogo está em `docs/multissegmento/SEGMENT_MATRIX.md`; este arquivo detalha a **jornada** de cada grupo e separa três estados:

- **Implementação:** código (banco + regras no servidor + tela com persistência) existe nesta branch.
- **Validação:** teste automatizado executado e verde (PGlite = Postgres real em memória; Playwright na demo isolada).
- **Liberação:** publicado em produção e/ou liberado para uso real (clínicos exigem revisão profissional/regulatória).

Legenda: ✅ feito · 🟡 parcial · ⬜ pendente · ⛔ bloqueado externamente (motivo na linha). Atualizado em 06/12/2026.

## Base compartilhada (todos os segmentos usam)
| Bloco | Implementação | Validação | Liberação | Evidência |
|---|---|---|---|---|
| Catálogo 25 segmentos / 7 famílias, onboarding, termos, menu por módulo | ✅ | ✅ | ✅ produção (salões atuais em modo legado) | `multisegment.test.cjs`, `onboarding.spec.ts` (25 × 2) |
| Agenda única no servidor (vários serviços somados, recursos, bloqueios, turmas, reserva temporária, lista de espera, remarcação) | ✅ | ✅ | ✅ produção | `appointment-items`, `resources`, `group-sessions`, `slot-holds`, `waitlist-offers` |
| Recepção / check-in / fila / painel | ✅ | ✅ | ✅ produção | `reception.test.cjs`, `reception.spec.ts` |
| CRM: etiquetas, tarefas, histórico, funil, vínculos, campos, importação, animais/veículos, delegação | ✅ | ✅ | ✅ produção (até 2100) | `crm*.test.cjs`, `crm*.spec.ts` |
| CRM: fusão auditável de duplicados | ✅ | ✅ (9 + E2E) | ⬜ migration 2200 não aplicada | `crm-merge.test.cjs` |
| CRM: empresas (CNPJ numérico/alfanumérico) | ✅ | ✅ (5 + 1 + E2E) | ⬜ migration 2300 não aplicada | `crm-companies.test.cjs` |
| CRM: preferências de comunicação (canal × finalidade, PARAR/SAIR, regra única no enfileiramento e no despacho) | ✅ | ✅ (11 + E2E) | ⬜ migration 2400 não aplicada | `crm-contact-preferences.test.cjs` |
| CRM: documentos de clientes | ⬜ | ⬜ | ⬜ | rascunho estacionado em `.claude/parked/` (não usar sem revisão) |
| Super Admin: gestão de segmentos e módulos por empresa (motivo + histórico imutável, plano, versão de template, catálogo editável) | ✅ | ✅ (10) | ⬜ migration 2500 não aplicada | `segment-governance.test.cjs` |
| Landing multissegmentos + 24 páginas de segmento (SEO, estado honesto de cada recurso) + pré-seleção no onboarding | ✅ | ✅ (6 + E2E 12) | ✅ produção (06/12, `main` `fcec79c`: carrossel automático, vídeo de 1 min, 24 páginas) | `segment-pages.test.cjs`, `landing.spec.ts`, `onboarding-chosen.spec.ts` |
| Permissões granulares (gestor, recepção, financeiro, suporte, representante) | 🟡 (dono/admin/profissional/cliente + delegação) | 🟡 | 🟡 | `salon_staff_can_read`/`tenant_can_manage` |
| Financeiro 2.0 (a receber, parcelas, baixa parcial, caixa, estorno, comissões) | ⬜ | ⬜ | ⬜ | legado: faturamento de concluídos |
| Documentos de clientes / assinatura / portal autenticado | ⬜ | ⬜ | ⬜ | portal legado por telefone existe |
| Automações + WhatsApp por finalidade/preferência | 🟡 (outbox legado transacional) | 🟡 | 🟡 | `whatsapp_outbox` |
| Estoque e compras | ⬜ (estoque simples legado) | ⬜ | ⬜ | |
| Base clínica (anamnese versionada, registro com autoria/adendo, acesso restrito) | ⬜ | ⬜ | ⛔ revisão profissional/LGPD saúde | módulos `prontuario` etc. `restricted` |

## Segmentos
| Segmento | Jornada principal (o que precisa funcionar) | Já existe | Falta (código) | Bloqueio externo | Impl. | Valid. | Lib. |
|---|---|---|---|---|---|---|---|
| Beleza / salão | agendar (vários serviços) → recepção → atendimento → pagamento → retorno/fidelidade | agenda, recepção, CRM, pacotes/produtos/fidelidade legados, **comanda com comissão e baixa de produto ✅ (3600)** | comissão 2.0, consumo de produto | — | 🟡 | 🟡 | 🟡 legado em produção |
| Barbearia | idem + fila por ordem de chegada + clube | idem + **fila de chegada (encaixe) ✅ local (3700)**, clube via matrículas (3100) | clube como assinatura recorrente com cobrança | — | 🟡 | 🟡 | 🟡 |
| Manicure / nail | idem + portfólio/sinal | idem | sinal (pagamento antecipado), portfólio | gateway de pagamento | 🟡 | 🟡 | 🟡 |
| Estética avançada | avaliação → protocolo de sessões → sessões → evolução → fotos privadas | agenda, recursos (equipamentos), pacotes | protocolo/sessões, anexos privados, consentimento | revisão profissional p/ registro | ⬜ | ⬜ | ⛔ |
| Tatuagem / piercing | orçamento → sinal → sessões → termos (idade) | agenda, recursos | orçamento, termo com verificação de idade | — | ⬜ | ⬜ | ⬜ |
| Odontologia | marcação → anamnese → odontograma → plano → orçamento (aceite parcial) → sessões → evolução → retorno | agenda, recepção, CRM | anamnese, odontograma, plano, orçamento versionado, periodonto, orto, laboratório | ⛔ revisão CFO/LGPD; convênios: ⛔ TISS/credenciais | ⬜ | ⬜ | ⛔ |
| Clínica médica | consulta → anamnese → registro → exames → encaminhamento/documento → retorno | agenda, recepção | base clínica, documentos | ⛔ revisão CFM; prescrição exige fluxo específico | ⬜ | ⬜ | ⛔ |
| Psicologia | sessões recorrentes → registro restrito → contrato | agenda (sem recorrência individual) | recorrência, registro restrito, contrato | ⛔ revisão CFP | ⬜ | ⬜ | ⛔ |
| Fisioterapia | avaliação funcional → plano de sessões → evolução → reavaliação | agenda, recursos | avaliação, plano, evolução | ⛔ revisão COFFITO | ⬜ | ⬜ | ⛔ |
| Nutrição | avaliação → medidas (unidades) → plano → acompanhamento | agenda | medidas, plano versionado | ⛔ revisão CFN | ⬜ | ⬜ | ⛔ |
| Podologia / massoterapia | avaliação → sessões → registro | agenda, recursos, pacotes | registro de sessão | revisão profissional | ⬜ | ⬜ | ⛔ |
| Veterinária | tutor + animal (paciente) → consulta → vacinação/registro → retorno | animais ligados ao tutor (2000), agenda | prontuário animal, vacinação, documentos | ⛔ revisão CFMV | 🟡 | 🟡 | ⛔ |
| Pet shop | tutor + animal → recepção/checklist → banho/tosa (etapas) → pronto → retirada autorizada | animais (2000), agenda, recepção, pacotes | checklist e etapas por animal, retirada autorizada | — | 🟡 | 🟡 | ⬜ |
| Automotivo (estética / oficina) | proprietário + veículo → checklist com fotos → orçamento → aceite → OS → etapas → entrega | veículos com placa (2000), agenda, recursos (boxes) | checklist/fotos privadas, orçamento, OS | — | 🟡 | 🟡 | ⬜ |
| Pilates / academia / personal | matrícula → turmas com vagas → presença/falta → reposição → mensalidade | turmas com vagas e recorrência (1000), lista de espera | matrícula/créditos, presença, reposição limitada, mensalidade | — | 🟡 | 🟡 | 🟡 |
| Serviços gerais (consultoria, professor, fotógrafo, prestador, locação, Outros) | pessoa/empresa → proposta → agenda → execução → documentos → financeiro | agenda, recursos (locação), CRM | empresas, propostas, OS/projetos, documentos | — | 🟡 | 🟡 | 🟡 |

## Ordem de execução (dependências)
1. CRM restante: documentos de clientes ✅ local (2600) (fusão ✅, empresas ✅, preferências ✅). Governança de segmentos ✅ e landing ✅ (locais).
2. Orçamentos → OS ✅ local (2700; falta vínculo de animal/veículo na tela e fotos) (destrava automotivo, tatuagem, serviços gerais, odonto comercial).
3. Financeiro 2.0 ✅ local (2800): contas a pagar/receber, parcelas, baixas parciais, estornos, caixa, comissões e lançamento a partir de OS. Evidência: `tests/db/finance-v2.test.cjs` e `tests/e2e/segments/finance.spec.ts`. Sem cobrança automática nem homologação externa. Próximo lote: estoque, fornecedores e compras.
3b. Estoque, fornecedores e compras ✅ local (2900/2910): motor único com tipo de item e unidade; compras parciais com lote/validade; FEFO; ajustes/devoluções/inventário; ficha técnica e consumo por atendimento/OS; compra → contas a pagar. Opt-in pela plataforma. Evidência: `tests/db/inventory.test.cjs`, `tests/e2e/segments/inventory.spec.ts`. Falta: venda de produto no balcão baixando estoque (hoje a loja usa `products.stock` direto), botão de consumo na agenda.
4. Checklist/etapas por animal e por veículo (pet shop, automotivo) — 🟡 local (3000): checklist de entrada congelado, fotos privadas, etapas (2700) e retirada autorizada na OS. Vínculo de animal/veículo na OS e no orçamento ✅. Falta: checklist de saída, visualização das fotos com URL assinada.
5. Matrícula/créditos/presença (fitness) — ✅ local (3100): planos, pacotes, chamada, reposição, mensalidades → contas a receber. Evidência: `tests/db/memberships.test.cjs`, `tests/e2e/segments/memberships.spec.ts`. Falta: check-in pelo próprio aluno (portal/QR), limite de aulas por semana aplicado na inscrição, avaliação física (personal).
6. Base clínica (técnica) + odontograma — liberação depende de revisão externa.

## Regra de encerramento
Revisar esta matriz inteira antes de encerrar. Segmento só vira ✅ com jornada completa testada; ⛔ registra o que é externo, sem esconder código pendente.
