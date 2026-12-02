# Evidências locais — primeiro incremento

Data: 02/12/2026. Branch: `feat/multissegmento`. Sem transações, clientes ou envios reais durante os testes.

| Comando | Resultado | O que comprova |
|---|---|---|
| `npm test` | 311 passaram; 0 falharam | 282 testes da base, 6 de super admin, 12 do banco multissegmento, 11 do catálogo e menu. |
| `npx playwright test` | 50 passaram, Chromium | 24 atividades e Outros em desktop (1366 × 900) e celular emulado (390 × 844). Em cada caso: escolher, avançar, recarregar, retomar, revisar, aplicar e verificar a conclusão. Demo isolada; requisições externas bloqueadas pelo teste. |
| `npx tsc -p tsconfig.app.json --noEmit` | Sem erros | Compatibilidade com os tipos e a biblioteca-alvo do aplicativo. |
| `npm run training:check` | Passou após adicionar tour e artigo à rota | Cobertura das rotas do painel, referências de ajuda e alvos conhecidos. |
| `npm run build` | Concluído com avisos | Bundle gerado; avisos de ordem de `@import`, tamanho de chunks e base Browserslist antiga. Não é deploy. |

**Limites:** PGlite usa uma conexão; o teste de provisionamento verifica repetição, não contenção de duas sessões PostgreSQL independentes. Os E2E exercitam configuração do segmento, não uma jornada clínica, financeira ou de oficina completa. Celular emulado não valida Safari/iOS, instalação de PWA ou push físico. Sem homologação de integrações, backup restaurado, MFA comprovado ou certificação regulatória.
