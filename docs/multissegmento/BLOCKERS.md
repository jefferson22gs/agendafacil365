# BLOCKERS

| ID | Bloqueio | Impacto | Quem resolve / próximo passo |
|---|---|---|---|
| B1 | ~~Aplicação das migrations~~ — **RESOLVIDO 03/12 ~00h40**: `20261202000100`…`001400` aplicadas em PRODUÇÃO (`ocbwsaydgkiseeardjga`) com autorização do dono, via Management API | Ver PROGRESS "Aplicação em produção" | Front novo **não** publicado (sem deploy); revogar o token usado (B3) |
| B2 | Repositório GitHub **público** com chaves antigas e ~2.131 contatos no histórico | LGPD e segurança | Dono: tornar privado; decidir reescrita do histórico |
| B3 | Credenciais coladas no chat (PAT GitHub, chave secreta Supabase, tokens/segredo Meta e, em 03/12, **token de acesso Supabase `sbp_…`**) | Válidas até revogação | Dono: revogar todas (Supabase → Account → Access Tokens) e emitir novas fora do chat |
| B4 | Sem projeto Supabase de homologação | Nenhuma coluna HOMOLOGADO | Dono: criar staging |
| B5 | Validação regulatória (conselhos, LGPD saúde, TISS) | Prontuário, odontograma, convênios, planos de tratamento ficam `restricted` | Especialista jurídico/regulatório |
| B6 | Sem Postgres real local para teste com 2 conexões | Concorrência provada só por desenho, não por teste | Dono: instalar Docker/Postgres ou usar staging; teste pronto para escrever |
| B7 | ~~Envio ao GitHub~~ — RESOLVIDO 03/12: branch e `main` publicadas com credencial já salva no Windows (dono autorizou "publicar") | — | Novos pushes/deploys continuam exigindo pedido do dono |
| B9 | Demonstração (`demo.agendafacil365.com.br`) é um projeto Vercel estático separado e esta máquina não tem sessão da Vercel | Demo pública ainda no build anterior a 07/12 (telas novas não aparecem lá) | Dono: `vercel login` nesta máquina ou publicar `dist-demo/` (gerado por `npm run build:demo`) no projeto da demo, como em `docs/DEMO.md` |
| B8 | Subagentes com worktree falham nesta sessão ("not in a git repository") | Trabalho sequencial | Sem impacto em correção; só em velocidade |

Nenhum destes impede o desenvolvimento local dos próximos módulos.
