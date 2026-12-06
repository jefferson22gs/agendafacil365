# Guia do Super Admin — segmentos e módulos

Aba **Segmentos** em `/super-admin`. Banco: `supabase/migrations/20261202002500_segment_governance.sql` (local, **não aplicada**).

## Empresas
1. Busque e escolha a empresa. A ficha mostra plano, segmento principal, adicionais, módulos ativos e histórico.
2. **Segmentos:** escolha o principal e até 5 adicionais. A prévia mostra o que liga e o que desliga antes de salvar.
3. **Módulos:** *Liberar* (vale inclusive fora do plano), *Suspender* ou *Padrão do segmento* (remove a exceção).
4. Toda alteração exige **motivo** (5–300 caracteres) e entra no histórico imutável (`tenant_config_audit`).

O que **não** acontece ao alterar: nenhum cadastro, atendimento, pagamento ou assinatura é apagado ou mudado. Suspender
bloqueia só **novas escritas** do módulo; os registros antigos continuam visíveis para a empresa.

## Catálogo
- **Segmento novo** sem código: identificador, nome, categoria, ícone, ordem e módulos sugeridos. Segmento em uso não pode
  ser desativado. Editar um segmento sobe a versão do modelo, mas **não** muda empresas que já o receberam
  (`tenant_settings.template_versions` guarda a versão recebida).
- **Módulos:** estado, dependências e planos. Regras que o banco impõe:
  - módulo clínico (restrito/sensível) não muda de estado sem revisão regulatória (`regulatory_review_required`);
  - módulo sem telas não pode ficar disponível (`module_not_implemented`) — módulo novo nasce "planejado";
  - dependência circular é recusada.

## Limites
- O Super Admin **não** lê dados de clientes ou registros clínicos por esta tela.
- "Ver a experiência da empresa em modo suporte" **não está implementado**: exige acesso temporário auditável e consentimento.
- Plano: lido de `subscriptions.plan_id` (hoje todos `syshair-premium`). Nenhum módulo tem restrição de plano até alguém definir.
