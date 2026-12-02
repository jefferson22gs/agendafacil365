# Relatório de segurança — Fase 0 (diagnóstico)

Data: 02/12/2026. Branch: `feat/multissegmento` (a partir de `main@97933e7`). Nenhuma alteração foi feita em produção.

## Método
- Clone do repositório `jefferson22gs/agendafacil365` (**público**, `visibility: public`) e varredura do histórico completo (273 commits, todos os ramos) por padrões de credencial: `.claude/tmp/scan.cjs` imprime só tipo, 4 caracteres e arquivo.
- Leitura do banco de produção `ocbwsaydgkiseeardjga` pela API REST com a chave secreta (somente `SELECT`/`HEAD`; nenhuma escrita).

## Achados

| # | Severidade | Achado | Evidência | Situação |
|---|---|---|---|---|
| S1 | **Crítica** | Repositório **público** com histórico contendo credenciais e dados pessoais | `visibility: public` na API do GitHub | Aberto — exige decisão do dono (tornar privado é reversível e imediato). |
| S2 | **Crítica** | Arquivo `vcards_20260131_134801.vcf` (~2.131 contatos) no histórico público | commits `83a3ff1`, `2012427`, `82bbe93` (removido do HEAD, presente no histórico) | Aberto — LGPD. Tornar privado + reescrever histórico (`git filter-repo`) com autorização. |
| S3 | Alta | Chaves de API no histórico público: Google (3), Groq (1), OpenAI (2), Mercado Pago `APP_USR` (1), token Meta `EAA…` (dentro do .vcf) | `UPDATE_API_KEYS.sql`, `FASE5_*.sql`, `.env` antigo, `firebase-messaging-sw.js`, `DIAGNOSTICO_ERRO_LEGENDA.md` | Aberto — **considerar todas comprometidas**: revogar no console de cada provedor. Nenhuma está no HEAD. |
| S4 | Média | JWT `service_role` e `anon` do projeto **antigo** `jfjbpjnnfnuiezchhust` no HEAD | `check-broadcasts.cjs`, `check-broadcasts.js`, `verify-backend.mjs`, `verify-backend.ts` | O host do projeto antigo não resolve (DNS falha) — provavelmente desativado. Arquivos removidos neste branch. Confirmar no painel Supabase que o projeto foi excluído. |
| S5 | Baixa | JWT `anon` do projeto atual em `public/sw-push.js` e `WhatsAppConnection.tsx` | anon é pública por desenho (protegida por RLS) | Aceitável; `sw-push.js` é legado. |
| S6 | Alta | Super admin por e-mail fixo no código e no banco (`is_super_admin()`, `SuperAdmin.tsx`, `super-admin-actions`); e-mail legado `admin@syshair.com` incluído | `super_admins` tem 1 linha **sem `user_id`** | Corrigido no branch (Fase 0.2): helper baseado na tabela `super_admins` + `user_id`; ver migration `20261202000100`. |
| S7 | Média | `mercadopago-webhook` sem validação HMAC (`x-signature`) | código | Mitigado pela reconsulta à API do MP; HMAC entra na Fase 2 (financeiro). |
| S8 | Média | Buckets públicos `gallery` (5 MB) e `status-media` (sem limite) | `storage/v1/bucket` | Não podem receber dados clínicos. Novos módulos clínicos usarão bucket privado próprio + URL assinada curta. `status-media` sem limite de tamanho: aplicar limite. |
| S9 | Info | `.env.claude.local` com credenciais desta sessão | `git check-ignore` confirma que é ignorado | Será apagado ao final; tokens colados no chat devem ser revogados pelo dono. |

## Credenciais recebidas nesta sessão (chat)
- GitHub PAT `…hI1V`: válido, `push: true` no repositório. PAT `…RmKG`: **inválido** (401).
- Supabase `sb_secret_…` e `sb_publishable_…` do projeto atual: válidos (leitura REST confirmada).
- Tokens Meta (`EAA…`), App ID/secret, Pixel e conta de anúncios: **não usados** — fora do escopo desta missão. Recomenda-se revogar os que foram colados em chat.
- **Falta** para aplicar migrations: senha do banco (`DATABASE_URL`) ou token de gerenciamento `sbp_` (Supabase → Account → Access Tokens). A chave `sb_secret` não executa DDL.

## Ações que dependem de autorização (não executadas)
1. Tornar o repositório privado (GitHub → Settings → Danger zone).
2. Revogar as chaves listadas em S3 nos consoles do Google Cloud, Groq, OpenAI, Mercado Pago e Meta; emitir novas e gravar só em secrets.
3. Reescrever o histórico para remover o `.vcf` e as chaves (`git filter-repo`), seguido de `push --force` coordenado — irreversível para clones existentes.
4. Confirmar exclusão do projeto Supabase antigo `jfjbpjnnfnuiezchhust`.
