# BLOCKERS

| ID | Bloqueio | Impacto | Quem resolve / próximo passo |
|---|---|---|---|
| B1 | Sem acesso de DDL ao banco (a chave secreta só lê/grava dados) | 10 migrations novas (`20261202000100`…`20261202001000`) testadas localmente, **não aplicadas** | Dono: aplicar em staging com backup (SQL Editor ou `supabase db push`), depois produção com autorização |
| B2 | Repositório GitHub **público** com chaves antigas e ~2.131 contatos no histórico | LGPD e segurança | Dono: tornar privado; decidir reescrita do histórico |
| B3 | Credenciais coladas no chat (PAT GitHub, chave secreta Supabase, tokens/segredo Meta) | Válidas até revogação | Dono: revogar e emitir novas fora do chat |
| B4 | Sem projeto Supabase de homologação | Nenhuma coluna HOMOLOGADO | Dono: criar staging |
| B5 | Validação regulatória (conselhos, LGPD saúde, TISS) | Prontuário, odontograma, convênios, planos de tratamento ficam `restricted` | Especialista jurídico/regulatório |
| B6 | Sem Postgres real local para teste com 2 conexões | Concorrência provada só por desenho, não por teste | Dono: instalar Docker/Postgres ou usar staging; teste pronto para escrever |
| B7 | Envio ao GitHub | Branch só local | Dono: token novo com escopo mínimo, fora do chat |
| B8 | Subagentes com worktree falham nesta sessão ("not in a git repository") | Trabalho sequencial | Sem impacto em correção; só em velocidade |

Nenhum destes impede o desenvolvimento local dos próximos módulos.
