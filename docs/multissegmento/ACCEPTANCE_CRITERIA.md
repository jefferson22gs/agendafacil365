# ACCEPTANCE_CRITERIA

## Status permitidos
`PENDENTE` · `EM DESENVOLVIMENTO` · `IMPLEMENTADO` (código pronto, sem teste) · `TESTADO` (teste automatizado executado e verde, local) · `HOMOLOGADO` (validado em ambiente real com dados reais e autorização) · `BLOQUEADO` · `NÃO APLICÁVEL`.

## Módulo concluído (TESTADO)
1. Banco: tabelas com FK, CHECK, RLS ligada, escrita só por RPC/política com checagem de tenant e de módulo.
2. Backend: RPCs validam entrada, permissão e idempotência; erros com código estável.
3. Frontend: tela com carregamento, vazio, erro, sucesso; mensagens em português simples; responsivo.
4. Comportamento legado preservado (salão sem segmento inalterado; RPC ausente cai no fluxo antigo).
5. Testes: banco em PGlite (sucesso, recusa, isolamento entre salões, idempotência, concorrência quando aplicável) e E2E na demo (desktop + celular).
6. Treinamento: tour + artigo; `training:check` verde. Demo navegável sem envio real.
7. Documentação: `PROGRESS.md`, `HANDOFF.md`, matrizes atualizadas.

## Segmento concluído (§32 do prompt mestre)
Todos TESTADO (e HOMOLOGADO para dizer "concluído"): onboarding, template, menu, dashboard específico, banco, backend, permissões, agenda adequada, cadastro especializado, fluxo operacional completo, módulos especializados, financeiro, documentos, automações, WhatsApp, IA administrativa, PWA, relatórios, demonstração, landing page, treinamentos, testes, documentação, evidências. Recurso dependente de credencial, equipamento ou validação regulatória: `BLOQUEADO`, com o motivo.

## Proibido
Marcar IMPLEMENTADO por existir template; marcar TESTADO sem execução; anunciar na landing o que não está TESTADO; habilitar módulo clínico para uso real sem validação especializada.
