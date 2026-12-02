# Agenda Fácil 365 — Documentação Completa do Sistema

> Documento único de referência: produto, arquitetura, infraestrutura, configurações, banco de dados, cada módulo e função, fluxos e regras de negócio.
> Gerado a partir do código-fonte em 01/12/2026. Fonte da verdade: o código. Os ~150 arquivos `.md`/`.sql` soltos na raiz são histórico de sessões antigas e podem estar desatualizados (ver §17).

---

## Sumário

1. [Visão geral do produto](#1-visão-geral-do-produto)
2. [Arquitetura](#2-arquitetura)
3. [Infraestrutura e hospedagem](#3-infraestrutura-e-hospedagem)
4. [Configurações e variáveis de ambiente](#4-configurações-e-variáveis-de-ambiente)
5. [Estrutura do repositório](#5-estrutura-do-repositório)
6. [Autenticação, papéis e multi-tenancy](#6-autenticação-papéis-e-multi-tenancy)
7. [Banco de dados](#7-banco-de-dados)
8. [Frontend: rotas e páginas](#8-frontend-rotas-e-páginas)
9. [Agendamento: fluxos e regras](#9-agendamento-fluxos-e-regras)
10. [Painel administrativo do salão](#10-painel-administrativo-do-salão)
11. [WhatsApp](#11-whatsapp)
12. [Inteligência Artificial (IA central)](#12-inteligência-artificial-ia-central)
13. [Assinatura, pagamentos e comissões](#13-assinatura-pagamentos-e-comissões)
14. [Push, PWA e e-mail](#14-push-pwa-e-e-mail)
15. [Super Admin, contrato e treinamento](#15-super-admin-contrato-e-treinamento)
16. [Edge Functions: catálogo completo](#16-edge-functions-catálogo-completo)
17. [Testes, deploy, operação e riscos](#17-testes-deploy-operação-e-riscos)

---

## 1. Visão geral do produto

**Agenda Fácil 365** (antigo **SysHair**) é um SaaS multi-tenant de agendamento online e gestão para salões de beleza, barbearias, clínicas de estética e outros negócios de serviço.

| Item | Valor |
|---|---|
| Desenvolvedor | Código Base (`src/config/contact.ts`) — WhatsApp +55 11 98626-2240, Instagram @codigo.base |
| Domínio oficial | `https://agendafacil365.com.br` (legado: `syshair.vercel.app`, `agendafacil365.vercel.app`) |
| Demonstração | `https://demo.agendafacil365.com.br/admin` (build separado, sem backend) |
| Plano | **Agenda Fácil 365 Premium**: R$ 39,90/mês ou R$ 400,00/ano |
| Teste grátis | **30 dias** (era 21; migration `20261106000100_trial_30_days.sql`) |
| Projeto Supabase | `ocbwsaydgkiseeardjga` |

### Perfis de usuário

| Perfil | O que faz |
|---|---|
| **Cliente final** | Agenda pelo link público (`/s/:slug`) ou pelo WhatsApp, remarca/cancela por link com token, avalia, entra na lista de espera, instala o app do salão e recebe push. Não precisa de conta. |
| **Dono do salão** | Cadastra-se, configura o estabelecimento e usa todo o painel `/admin`. |
| **Admin do salão** | Papel `admin` em `user_roles` para o salão. Mesmo acesso operacional do dono. |
| **Profissional** | Papel `professional`. Usa o painel `/professional` com a própria agenda. |
| **Vendedor (seller)** | Indica salões (`/register?seller=<id>`) e recebe comissão sobre pagamentos. Não tem login próprio; é gerido pelo super admin. |
| **Super Admin** | Dono da plataforma (`/super-admin`): salões, assinaturas, vendedores, IA, contrato, métricas. |

### Funcionalidades (resumo)

Agenda online 24/7; confirmação automática ou manual; agenda do painel com calendário; CRM de clientes; profissionais com comissão, horários e página pública; serviços com duração, preço, categoria e retorno; pacotes com vários serviços; produtos e loja; cupons; financeiro; analytics; BI preditivo; metas; fidelidade com níveis; indicação; lista de espera; lookbook/galeria antes-depois; check-in por QR; multiunidades; avaliações; marketing por push; **Central WhatsApp** (conversas, disparador, status, chatbot IA, fluxo guiado de agendamento, contatos, conexão Evolution ou Meta oficial); automações (confirmação, lembretes, cancelamento, remarcação, aniversário, avaliação, retorno de procedimento); comprovante Pix; Insights pelo WhatsApp do dono; PWA por salão; Web Push; contrato digital Autentique; central de treinamento com tours; modo demo.

---

## 2. Arquitetura

```mermaid
flowchart TD
  subgraph Cliente["Navegador / PWA"]
    SPA[React 18 SPA - Vite]
    SW[Service Worker /sw.js + push-sw.js]
  end
  subgraph Vercel
    STATIC[Arquivos estáticos dist/]
    APIM[api/manifest/:slug]
    APII[api/icon/:slug]
  end
  subgraph Supabase["Supabase ocbwsaydgkiseeardjga"]
    AUTH[Auth]
    PG[(Postgres 17 + RLS)]
    RT[Realtime]
    ST[Storage]
    EF[Edge Functions Deno]
    CRON[pg_cron + pg_net + Vault]
  end
  EVO[Evolution API v2.3.7 - VM Oracle]
  META[Meta WhatsApp Cloud API]
  GEM[Google Gemini]
  IP[InfinitePay]
  MP[Mercado Pago]
  AUT[Autentique]
  RES[Resend e-mail]
  PUSH[Push services dos navegadores]

  SPA --> STATIC
  SPA -->|supabase-js + JWT| AUTH & PG & RT & ST
  SPA -->|functions.invoke| EF
  SPA --> APIM & APII
  APIM & APII -->|anon key + RLS| PG
  CRON -->|invoke_edge_function| EF
  EF --> PG
  EF <--> EVO
  EF <--> META
  EF --> GEM
  EF <--> IP
  EF <--> MP
  EF <--> AUT
  EF --> RES
  EF --> PUSH --> SW
```

### Princípios de projeto (repetidos em todo o código)

| Princípio | Como aparece |
|---|---|
| **Postgres é a fonte da verdade** | Filas (`whatsapp_outbox`, `push_outbox`, `whatsapp_webhook_events`), estado de conversa, locks, idempotência e regras críticas (conflito de horário, reserva de cota de IA, confirmação de pagamento) estão em SQL. |
| **Um único caminho de envio** | Todo WhatsApp sai por `whatsapp_outbox` → worker → provedor. Todo push sai por `push_outbox` → `send-push-notification`. |
| **Agendamento só no servidor** | Nada é agendado com `setTimeout` no navegador; pg_cron + `invoke_edge_function` (chave no Vault). |
| **Tenant derivado do servidor** | Edge Functions de usuário usam `authorizeSalon` (JWT → dono ou papel `admin`); webhooks resolvem o salão pela instância/segredo, nunca pelo payload. |
| **Idempotência** | Chaves `dedupe_key`/`idempotency_key`/`request_key`/`client_ref`, `ON CONFLICT DO NOTHING`, `UNIQUE(salon_id, dedupe_key)`. |
| **Falha fechada** | Sem configuração/segredo, a função responde 503 (`configuration_missing`, `push_not_configured`, `persistence_failed`) em vez de agir sem controle. |
| **Honestidade de status** | "Enviada" = aceita pelo provedor; "Entregue/Lida" só com confirmação; `uncertain` quando não dá para saber (nunca reenvia sozinho). |
| **IA limitada** | A IA interpreta texto; ações (agendar, cancelar, remarcar) passam por ferramentas determinísticas e confirmação explícita do cliente. |

### Stack

| Camada | Tecnologia |
|---|---|
| Frontend | React 18.3, TypeScript 5.8, Vite 5.4 (plugin SWC), React Router 6.30, TanStack React Query 5, Tailwind 3.4 + shadcn/ui (Radix), Framer Motion, Recharts, react-hook-form + zod, date-fns 3, `@js-temporal/polyfill`, `libphonenumber-js`, PapaParse, Sonner (toasts), next-themes, `vite-plugin-pwa` (Workbox) |
| Backend | Supabase: Postgres 17, Auth, Realtime, Storage, Edge Functions (Deno, `std@0.190`, `supabase-js@2` via esm.sh), pg_cron, pg_net, Vault, pgcrypto (schema `extensions`) |
| Legado ainda no bundle | `firebase` 12 (FCM antigo, só para migrar aparelhos ao Web Push) |
| Integrações | Evolution API 2.3.7, Meta WhatsApp Cloud API (Embedded Signup), Google Gemini, InfinitePay, Mercado Pago, Autentique, Resend |

---

## 3. Infraestrutura e hospedagem

### 3.1 Vercel (frontend + funções serverless leves)

| Configuração | Valor |
|---|---|
| Framework | Vite |
| Build | `npm run build` → `dist/` |
| Install | `npm ci` (usar `package-lock.json`; ignorar `bun.lockb`) |
| Root Directory | raiz do repositório (atenção: existiu cópia interna desatualizada `syshair-main/syshair-main/`) |
| Funções | `api/manifest/[slug].ts` e `api/icon/[slug].ts` (runtime Node, `export function GET(Request)`). `api/_pwa.ts` e `api/_pwa-png.ts` são módulos compartilhados (prefixo `_` não vira rota). |

`vercel.json`:

| Regra | Efeito |
|---|---|
| Rewrite `/((?!api/).*)` → `/` | SPA: toda rota cai no `index.html`, exceto `/api/*`. |
| `trailingSlash: false`, `cleanUrls: true` | URLs limpas. |
| Headers globais | `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `X-XSS-Protection: 1; mode=block`. |
| `/sw.js` | `Service-Worker-Allowed: /`, `Cache-Control: no-cache`. |
| `/(admin|super-admin|professional|profile|dashboard|checkout|login|appointment|avaliar|waitlist|api)(.*)` | `X-Robots-Tag: noindex, nofollow`. |

Arquivos públicos relevantes (`public/`): `brand/` (logos SVG), ícones PWA, `og-image.png`, `robots.txt`, `sitemap.xml`, `privacidade.html`, `termos.html`, `exclusao-de-dados.html`, `legal/`, `training/` (imagens dos tutoriais), `video/`, `push-sw.js` (handlers de Web Push), `firebase-messaging-sw.js` e `sw-push.js` (legados).

### 3.2 Supabase

- Projeto `ocbwsaydgkiseeardjga`, Postgres 17.
- `supabase/config.toml` é **config local da CLI** (não altera o remoto sem `supabase config push`): API 54321, DB 54322, Studio 54323, Inbucket 54324; Auth `site_url=http://localhost:8080`, `jwt_expiry=3600`, signup por e-mail com `double_confirm_changes`, SMS desligado; redirects: localhost, `syshair.vercel.app`, `agendafacil365.com.br`, `www.agendafacil365.com.br`.
- Extensões: `pgcrypto` e `uuid-ossp` (schema `extensions`), `pg_cron`, `pg_net`, `supabase_vault`.
- Schemas privados (sem acesso de `anon`/`authenticated`): `whatsapp_private` (segredos de webhook por instância, `instance_token`, hashes de verificação de Insights), `ai_private` (chave da plataforma Gemini).
- Realtime: `whatsapp_messages`, `whatsapp_conversation_state`, `admin_notifications`, `appointments` (painel).

### 3.3 Serviços externos

| Serviço | Uso | Onde fica |
|---|---|---|
| **Evolution API 2.3.7** | WhatsApp não oficial (Baileys): instâncias, QR, envio, enquete, status, webhooks | VM Oracle (`api.tubaraoemprestimo.com.br`, compartilhada com outro projeto). URL e chave só em secrets. |
| **Meta Cloud API** | WhatsApp oficial via Embedded Signup (a plataforma é Tech Provider) | Graph API; token de sistema em secret |
| **Google Gemini** | Chatbot, geração de texto e legenda | Chave em `ai_private.platform_keys` ou secret `GEMINI_API_KEY` |
| **InfinitePay** | Link de pagamento da assinatura (Pix/cartão até 12x) | InfiniteTag `$marco-boggian` (sem chave de API) |
| **Mercado Pago** | Assinatura recorrente (preapproval) | Secret `MERCADO_PAGO_ACCESS_TOKEN` |
| **Autentique** | Contrato SaaS com assinatura eletrônica | GraphQL v2, secrets `AUTENTIQUE_*` |
| **Resend** | E-mail de lembrete de retorno | Secret `RESEND_API_KEY` |
| **Firebase** (`belezatech-infinite`) | Legado FCM; hoje só migração de aparelhos antigos | — |

---

## 4. Configurações e variáveis de ambiente

> Apenas **nomes**. Valores nunca devem ir para o repositório. Nada privilegiado pode ter prefixo `VITE_` (vai para o bundle público).

### 4.1 Frontend (build Vite, públicas)

| Variável | Uso |
|---|---|
| `VITE_SUPABASE_URL` | URL do projeto Supabase |
| `VITE_SUPABASE_PUBLISHABLE_KEY` / `VITE_SUPABASE_ANON_KEY` | Chave pública (anon). RLS protege os dados. |
| `VITE_SUPABASE_WEBHOOK_URL` | URL do `evolution-webhook` (exibição/configuração) |
| `VITE_EVOLUTION_API_URL` | URL pública da Evolution (legado de exibição; a chave **nunca** é `VITE_*`) |
| `VITE_MERCADOPAGO_PUBLIC_KEY` | Chave pública do Mercado Pago |
| `VITE_PUBLIC_APP_URL` | Origem oficial para links compartilháveis e `og:url` (só em Production). Sem ela, usa `window.location.origin`. |

### 4.2 Vercel Functions (server, sem `VITE_`)

`SUPABASE_URL`, `SUPABASE_ANON_KEY` — usadas por `api/manifest` e `api/icon` (anon key + RLS "Public can read active salons by slug").

### 4.3 Secrets das Edge Functions (Supabase → Edge Functions → Secrets)

| Grupo | Secrets |
|---|---|
| Supabase | `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `SUPABASE_SECRET_KEYS` (JSON com chaves `sb_secret_*`), `WORKER_LEGACY_SERVICE_ROLE_KEY` (JWT legado ainda usado pelo cron/Vault) |
| App | `APP_PUBLIC_URL` (lista separada por vírgula; a 1ª é a origem padrão de retorno/links) |
| Evolution | `EVOLUTION_API_URL` (HTTPS público, bloqueio SSRF), `EVOLUTION_API_KEY` |
| Meta | `META_APP_ID`, `META_APP_SECRET`, `META_BUSINESS_ID`, `META_EMBEDDED_CONFIG_ID`, `META_SYSTEM_TOKEN`, `META_WA_PIN`, `META_WEBHOOK_VERIFY_TOKEN` |
| IA | `GEMINI_API_KEY` (fallback), `GEMINI_MODEL`, `GEMINI_CAPTION_MODEL` |
| Pagamentos | `INFINITEPAY_HANDLE`, `MERCADO_PAGO_ACCESS_TOKEN` |
| Contrato | `AUTENTIQUE_API_KEY`, `AUTENTIQUE_SANDBOX`, `AUTENTIQUE_WEBHOOK_SECRET` |
| Push | `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` (escalar `d`, base64url), `VAPID_SUBJECT`; legado `FIREBASE_PRIVATE_KEY`, `FIREBASE_CLIENT_EMAIL` |
| E-mail | `RESEND_API_KEY`, `RESEND_FROM` (padrão `Agenda Fácil 365 <lembretes@agendafacil365.com.br>`), `RESEND_REPLY_TO` |

Vault do Postgres: guarda a URL do projeto e a chave usada por `invoke_edge_function` (pg_cron → Edge Functions).

### 4.4 `verify_jwt` por função (`supabase/config.toml`)

`verify_jwt = false` (validação feita **dentro** da função): `generate-image-caption`, `whatsapp-instances`, `whatsapp-reply`, `send-push-fcm`, `send-push`, `send-push-notification`, `ai-admin`, `evolution-webhook`, `broadcast-messages`, `mercadopago-webhook`, `process-return-alerts`, `autentique-contract`, `autentique-webhook`, `meta-webhook`, `meta-embedded-signup`. `infinitepay-webhook` é publicada com `--no-verify-jwt`.
`verify_jwt = true`: `whatsapp-dispatch`. As demais seguem o padrão do projeto e validam com `authorizeSalon`/`authorizeWorker`.

### 4.5 Configurações de build

| Arquivo | Conteúdo |
|---|---|
| `vite.config.ts` | Dev em `::`:8080; alias `@` → `src`; plugin `public-origin-meta` (injeta `og:url`/`og:image` absolutos só com `VITE_PUBLIC_APP_URL`); `VitePWA` `autoUpdate`, manifest genérico (`id`/`scope`/`start_url` = `/`, tema `#2563EB`, fundo `#F4F8FF`, `portrait`, ícones 192/512/maskable), Workbox com precache `**/*.{js,css,html,ico,png,svg,woff2}`, ignora workers legados, `navigateFallbackDenylist: [/^\/api\//]`, `importScripts: ["push-sw.js"]`, cache de Google Fonts por 1 ano. |
| `vite.config.demo.ts` | Modo `demo` → `dist-demo/`, porta 8082, Supabase simulado, `noindex` + CSP, `robots.txt` `Disallow: /`. |
| `vite.config.training.ts` | Modo `training`, porta 8081, mesmo banco fictício (gravação de tutoriais). |
| `vite.isolation.ts` | Isola `envDir` e aliases do modo demo/treinamento. |
| `tailwind.config.ts`, `postcss.config.js`, `components.json` | Tema Tailwind/shadcn (tokens HSL em `src/index.css`). |
| `tsconfig*.json`, `eslint.config.js` | TS (app/node) e ESLint 9 com `react-hooks` e `react-refresh`. |

### 4.6 Scripts npm

| Script | Ação |
|---|---|
| `dev` / `build` / `build:dev` / `preview` | Vite padrão |
| `demo:dev` / `build:demo` | Demonstração pública |
| `training:demo` / `training:check` | Ambiente de gravação de tutoriais / validação de tours (`scripts/training-check.cjs`) |
| `lint` | ESLint |
| `test` | `node --test` em `tests/whatsapp/*.test.cjs` e `tests/rebrand/*.test.cjs` |

### 4.7 Marca (`src/config/brand.ts`)

Fonte única da identidade da **plataforma**: nome, logos em `/brand/*.svg`, cores (`primary #2563EB`, `primaryHover #1D4ED8`, `sky #38BDF8`, `navy #14213D`, fundo `#F4F8FF`, fundo escuro `#0B1220`). A identidade de **cada salão** (`salons.name/logo_url/primary_color`) nunca é sobrescrita. `safeHexColor` só aceita `#rgb`/`#rrggbb`. `displayPlanName` traduz o nome legado gravado (`SysHair Premium`) para "Agenda Fácil 365 Premium" só na exibição. `publicOrigin()` define a origem dos links compartilháveis.

---

## 5. Estrutura do repositório

```
agendafacil365-main/
├── api/                      Vercel Functions: manifest e ícone PWA por salão
├── docs/                     Documentação técnica por módulo (mais confiável que a raiz)
├── public/                   Estáticos, workers de push, páginas legais, marca
├── scripts/                  training-check.cjs, deno-shim.d.ts
├── src/
│   ├── App.tsx               Rotas e providers
│   ├── components/
│   │   ├── admin/            Telas/cartões do painel (calendário, BI, fidelidade, metas...)
│   │   │   └── ai/           Abas da IA central (super admin)
│   │   ├── auth/             ProtectedRoute
│   │   ├── booking/          Loja, gorjeta, lista de espera, Google Calendar
│   │   ├── landing/          Seções da landing page
│   │   ├── layouts/          AdminLayout + adminNav (menu)
│   │   ├── pwa/              Instalação, push, app do salão
│   │   ├── subscription/     Paywall, banners, botão InfinitePay
│   │   ├── whatsapp/         Cartões de automação, fluxo guiado, conexão oficial, comprovantes
│   │   └── ui/               shadcn/ui
│   ├── config/               brand, contact, demo
│   ├── features/
│   │   ├── training/         Central de treinamento, tours, artigos, demo (mockSupabase)
│   │   └── whatsapp/         Automações, insights, contatos (parse/phone), agenda de status
│   ├── hooks/                useAuth, useSalon, useSubscription, notificações, PWA
│   ├── integrations/supabase cliente + types.ts (gerado)
│   ├── lib/                  utilitários (webPush, serviceWorker, retornos, tema, safeNext...)
│   ├── pages/                Páginas públicas, admin, cliente, profissional, super admin
│   └── services/             analytics, metas, fidelidade, indicação, lookbook, waitlist, pagamentos
├── supabase/
│   ├── config.toml           Config local da CLI + verify_jwt
│   ├── full_schema.sql       Snapshot antigo do schema
│   ├── functions/            33 Edge Functions + _shared/
│   └── migrations/           ~120 migrations (2024-12 → 2026-11)
├── tests/
│   ├── whatsapp/             Testes do WhatsApp, chatbot, insights, Meta
│   └── rebrand/              Testes de IA, atendente, push, PWA, contrato, layout, retornos + ensaios SQL
└── *.md / *.sql na raiz      Histórico de sessões e scripts de diagnóstico antigos
```

---

## 6. Autenticação, papéis e multi-tenancy

### 6.1 Cadastro e login (`src/hooks/useAuth.tsx`, `src/pages/Register.tsx`, `Login.tsx`)

1. **Cadastro** (`/register`): nome, e-mail, senha, telefone, nome do negócio e vendedor opcional (`?seller=<uuid>` pré-seleciona; lista vem de `sellers`). Chama `supabase.auth.signUp` com `full_name`, `phone` e `business_name` em `user_metadata`; `emailRedirectTo` = origem atual. O `seller_id` fica em `localStorage` para o onboarding.
2. Trigger `on_auth_user_created` → `handle_new_user()` cria `profiles` e `user_roles(role='client')` (sem salão).
3. O estabelecimento é criado depois, em **Configurações**/onboarding (`useSalon` → `salons.insert`), pré-preenchido com `business_name`. Triggers em `salons`: `trigger_auto_generate_salon_slug` (slug único a partir do nome) e `whatsapp_grant_salon_owner_admin` (concede `user_roles(role='admin', salon_id)` ao dono).
4. **Teste grátis:** ao abrir o painel sem assinatura, `useSubscription` chama `start_salon_trial(salon_id)` (SECURITY DEFINER: exige dono, impede duplicata) → `subscriptions` com `status='trial'`, `is_trial=true`, 30 dias, `plan_name='SysHair Premium'`, `amount=39.90`.
5. **Login** (`/login`): e-mail e senha (`signInWithPassword`). Redireciona para `next` saneado por `src/lib/safeNext.ts` (só caminhos internos, sem open-redirect) ou `/admin`.
6. Sessão: `onAuthStateChange` + `getSession`; perfil e papéis carregados de `profiles` e `user_roles`. No modo demo, `/login` e `/register` redirecionam para `/admin`.

### 6.2 Papéis

| Papel | Onde | Observação |
|---|---|---|
| Enum `user_role` | `admin`, `professional`, `client` | Tabela `user_roles(user_id, role, salon_id)` com unicidade `(user_id, role, salon_id)`. |
| Dono | `salons.owner_id = auth.uid()` | Tem 2 linhas em `user_roles` (`client` sem salão + `admin` do salão). |
| Super admin | `is_super_admin()` | Verifica e-mail do usuário em lista fixa (`jefferson22gs@gmail.com`, `admin@syshair.com`) — também hardcoded em `SuperAdmin.tsx:99` e `super-admin-actions`. Tabela `super_admins` existe mas a checagem efetiva é por e-mail. |

`ProtectedRoute` (`src/components/auth/ProtectedRoute.tsx`): sem usuário → `/login` (guarda `from`); com `requiredRole` sem o papel → `/dashboard` (que redireciona para `/admin`). Só `/professional` exige papel (`professional`); rotas `/admin/*` exigem apenas login — o isolamento real é a RLS.

### 6.3 Multi-tenancy (RLS)

- Toda tabela de negócio tem `salon_id`. Políticas típicas: dono (`salons.owner_id = auth.uid()`) ou papel `admin` do salão; super admin lê tudo; `service_role` para workers.
- `get_user_salon_id(_user_id)` (SECURITY DEFINER, determinística): prioridade salão próprio (mais antigo) → admin → profissional → cliente. Corrigiu bug em que `LIMIT 1` sem ordem devolvia NULL e escondia dados.
- `has_role(_user_id, _role)` auxilia políticas.
- Acesso público (anon): leitura de salões ativos por slug, serviços/profissionais ativos, criação de agendamento pelo link público (validada por trigger), RPCs públicas por token (`cancel_appointment_by_token`, `reschedule_appointment_by_token`, `get_available_time_slots`, `submit_public_review`, `register_web_push`).
- RPCs de fila e de segredos: `REVOKE` de `anon`/`authenticated`, só `service_role`.
- Edge Functions: `authorizeSalon(req, db, salonId)` valida JWT com `auth.getUser`, depois exige `salons.owner_id = user` **ou** `user_roles(role='admin', salon_id)`. `authorizeWorker(req)` compara o bearer em tempo constante com `SUPABASE_SERVICE_ROLE_KEY`, `WORKER_LEGACY_SERVICE_ROLE_KEY` ou qualquer chave de `SUPABASE_SECRET_KEYS`; nunca confia em claim `role` não verificado.

### 6.4 Salão ativo (`src/hooks/useSalon.tsx`)

Carrega o salão do dono (`salons.owner_id`), serviços, profissionais, clientes, agendamentos e pacotes, e expõe CRUD e `getAvailableTimeSlots` (cálculo no cliente; ver §9.3). Multiunidades: `salon_groups` agrupa salões do mesmo dono (`salons.group_id`, `is_franchise`).

---

## 7. Banco de dados

**91 tabelas** no schema `public`, 9 views e cerca de 200 funções (fonte: `src/integrations/supabase/types.ts` + `supabase/migrations/`). As migrations vão de `20241223_subscriptions.sql` a `20261111000200_whatsapp_meta_cloud.sql`. As migrations de 2026-10/11 são aditivas e idempotentes e trazem o rollback comentado no fim.

### 7.1 Enums

| Enum | Valores |
|---|---|
| `appointment_status` | `pending`, `confirmed`, `completed`, `cancelled`, `no_show` |
| `coupon_type` | `percentage`, `fixed` |
| `user_role` | `admin`, `professional`, `client` |

### 7.2 Tabelas por domínio

#### Identidade e tenant
| Tabela | Finalidade / colunas principais |
|---|---|
| `profiles` | Perfil do usuário: `user_id`, `full_name`, `phone`, `avatar_url`, `role`. |
| `user_roles` | Papéis: `user_id`, `role` (`user_role`), `salon_id`. |
| `super_admins` | `email`, `user_id` (informativa; a checagem efetiva usa e-mail fixo). |
| `salons` (49 colunas) | O estabelecimento. **Identidade:** `name`, `business_name`, `slug`, `description`, `logo_url`, `primary_color`, `theme_color`, `cnpj`, `email`, `phone`, `whatsapp`, endereço (`address`, `city`, `state`, `zip_code`). **Agenda:** `opening_time`, `closing_time`, `working_days int[]` (0 = domingo), `working_hours jsonb` por dia `{"1": {isOpen, start, end}}` (tem prioridade), `lunch_break_config jsonb {enabled, start_time, end_time, days[]}`, `timezone`. **Comportamento:** `public_booking_enabled`, `auto_confirm_appointments` (padrão manual), `pix_key`, `is_active` (bloqueio pelo super admin). **WhatsApp legado:** `whatsapp_instance_name`, `auto_status_*`, `auto_post_*`, `auto_birthday_messages`, `birthday_discount_percent`. **PWA:** `pwa_enabled`, `pwa_name`, `pwa_short_name`, `pwa_description`, `pwa_icon_url`, `pwa_theme_color`, `pwa_background_color`. **Comercial:** `owner_id`, `seller_id`, `group_id`, `is_franchise`. |
| `salon_groups` | Grupo de unidades: `owner_id`, `name`, `logo_url`, `primary_color`. |
| `salon_plans` | Plano e limites por salão (white label, domínio próprio, `max_professionals`, `max_services`, `features`). Pouco usado. |

#### Catálogo e equipe
| Tabela | Colunas principais |
|---|---|
| `services` | `name`, `description`, `price`, `duration_minutes`, `icon`, `is_active`, `insights_category` (`corte`/`barba`/`combo`/`quimica`/`estetica`/`outro`). **Retorno:** `default_return_days`, `auto_return_alert`, `notify_whatsapp`, `notify_email`, `notify_push`, `return_message_template`. |
| `professionals` | `name`, `email`, `phone`, `specialty`, `bio`, `avatar_url`, `instagram`, `commission_rate` (%), `is_active`, `is_autonomous`, `working_days`, `working_hours`, `slug` (trigger), `public_profile_enabled`, `public_booking_enabled`, `portfolio_urls`, `user_id`. |
| `professional_services` | Vínculo N:N com `custom_price` e `custom_duration`. |
| `service_packages` | Pacote: `name`, `price`, `quantity` (sessões), `discount_percent`, `validity_days`, `is_active`. |
| `service_package_items` | Serviços do pacote (`service_id`, `quantity`). View `service_packages_with_items`. |
| `client_credits` | Saldo de sessões compradas: `package_id`, `service_id`, `total_uses`, `remaining_uses`, `expires_at`. |
| `products` | Loja: `name`, `price`, `stock`, `category`, `image_url`, `is_active`. |
| `product_sales` | Venda: `product_id`, `quantity`, `unit_price`, `total_price`, `appointment_id`, `client_id`. |

#### Clientes e agenda
| Tabela | Colunas principais |
|---|---|
| `clients` | `name`, `phone`, `phone_normalized` (E.164), `email`, `birth_date`, `notes`, `loyalty_points`, `total_visits`, `total_spent`, `last_visit_at`, `marketing_opt_out`, `marketing_consent_at`, `user_id`. |
| `appointments` | `salon_id`, `client_id`, `client_name`, `client_phone`, `client_birthday`, `professional_id`, `service_id`, `date`, `start_time`, `end_time`, `status`, `price`, `discount`, `final_price`, `coupon_id`, `notes`, `cancellation_token` (link público), `cancelled_by`, `can_be_modified`, `modified_at`, `return_days`, `whatsapp_request_key` (idempotência do bot), `google_event_id`, `google_sync_*`. Views `client_appointments` e `weekly_schedule`. |
| `waitlist` | Lista de espera: cliente, `service_id`, `professional_id`, `preferred_date`, período, `status`, `notified_at`, `scheduled_at`. |
| `reviews` | `appointment_id` (uma por agendamento), `client_id`, `professional_id`, `rating` 1–5, `comment`, `is_public`, `response`, `response_at`. |
| `client_gallery` | Antes/depois: `before_image_url`, `after_image_url`, `visibility`, `share_token`. |
| `lookbook_items` / `lookbook_likes` | Portfólio público com curtidas (por `client_id` ou `session_id`). |
| `procedure_return_alerts` (26 colunas) | Lembrete de retorno por agendamento concluído: `alert_date`, `return_days`, `channels_sent`, `status`, `claim_token`, dados do cliente. |

#### Financeiro e crescimento
| Tabela | Finalidade |
|---|---|
| `payments` | Pagamentos de atendimentos, pacotes e avulsos: `amount`, `payment_method`, `payment_status`, `payment_type`, `paid_at`. |
| `coupons` | `code` (maiúsculo), `type`, `value`, `min_purchase`, `max_uses`, `uses_count`, `valid_from`, `valid_until`, `is_new_clients_only`, `is_active`. |
| `goals` | Metas: `type`, `target_value`, `current_value`, `period`, `start_date`, `end_date`, `professional_id`, `status`. |
| `loyalty_settings` | `points_per_real`, `points_per_review`, `points_per_referral`, `birthday_multiplier`, `is_active`. |
| `loyalty_tiers` | Níveis: `min_points`, `discount_percent`, `benefits`, cor, ícone. |
| `loyalty_points` / `loyalty_transactions` | Saldo (`points`, `lifetime_points`, `current_tier_id`) e extrato (`earned`/`redeemed`/`expired`/`bonus`). |
| `loyalty_rewards` / `loyalty_redemptions` | Catálogo de prêmios (`points_required`, `stock`) e resgates. |
| `referral_settings` / `referral_codes` / `referrals` | Indicação: recompensa de quem indica e de quem é indicado (`points`/`discount`/`credit`), compra mínima, status `pending → completed → rewarded` (ou `cancelled`). |
| `analytics_daily`, `client_metrics`, `salon_insights` | Agregados e previsões do BI (LTV, risco de churn, próxima visita prevista, insights acionáveis). |

#### Assinatura da plataforma
| Tabela | Finalidade |
|---|---|
| `subscriptions` | Uma por salão: `status` (`trial`/`active`/`pending`/`cancelled`/`expired`), `is_trial`, `trial_start_date`, `trial_end_date` (padrão +30 dias), `current_period_start/end`, `plan_type` (`monthly`/`annual`), `plan_name`, `amount`, `annual_amount`, `mp_preapproval_id`, `cancel_reason`, `cancelled_at`, `user_id`. |
| `subscription_payments` | Pagamentos da assinatura: `provider`, `provider_payment_id`, `mp_payment_id`, `mp_status`, `amount`, `paid_at`. |
| `infinitepay_orders` | Pedido gerado pelo servidor: `order_nsu` (único), `plan`, `amount_cents`, `status`, `checkout_url`, `invoice_slug`, `transaction_nsu`, `paid_amount_cents`, `capture_method`, `paid_at`, `subscription_id`. O dono só lê. |
| `sellers` / `seller_commissions` | Vendedores (% mensal e anual) e comissões por pagamento. View `seller_stats`. |
| `saas_contracts`, `saas_contract_signers`, `saas_contract_events`, `platform_contract_settings` | Contrato Autentique (§15.2). |

#### WhatsApp
| Tabela | Finalidade |
|---|---|
| `whatsapp_instances` | Instância por salão: `instance_name` (único), provedor (Evolution/Meta), `status`, `api_url`, `webhook_url`, `meta_phone_number_id`, `meta_display_name`, `meta_quality`. O `instance_token` foi movido para o schema privado. |
| `whatsapp_config` | Legado (api_url/api_key por salão). |
| `whatsapp_webhook_events` | Fila de entrada, idempotente por instância + tipo + `message_id`: `status`, `attempts`, `claim_token`, `lease_until`, `sender_phone`, `whatsapp_at`, `error_code`. |
| `whatsapp_outbox` (26 colunas) | Fila única de saída: `category` (`chatbot`, `transactional`, `marketing`, `administrative`, `status`...), `content_type`, `text_content`, mídia, `recipient_phone`, `idempotency_key`, `scheduled_for`, `status` (`pending`/`processing`/`accepted`/`failed`/`cancelled`/`uncertain`), `attempts`, `max_attempts`, `error_code`, `remote_message_id`, `expected_appointment_version`, `source_event_id`, `payload` (opções de menu). |
| `whatsapp_messages` (24 colunas) | Caixa de entrada da Central: `direction`, `author` (`client`/`human`/`ai`/`system`), `source`, `kind`, `message_type`, `body`, `payload`, `status` (`queued` → `sent` → `delivered` → `read`, ou `failed`/`uncertain`), `delivery_checks`, `client_ref`. |
| `whatsapp_conversation_state` | Por salão + telefone: `human_takeover`, `taken_over_by/at`, `pending_action` e expiração (proposta aguardando CONFIRMAR), `last_read_at`. |
| `whatsapp_chatbot_sessions` | Estado do fluxo guiado: `current_step`, `session_data`, `human_takeover_until`, `last_interaction_at`. |
| `whatsapp_automation_settings` | Liga/desliga por salão: confirmação, lembretes (`reminder_minutes int[]`, padrão `{1440,120,30,15}` para salões novos), cancelamento, remarcação, aniversário (+ cupom e validade), avaliação, `chatbot_booking_enabled`, `interactive_enabled`, `guided_flow_enabled`, `guided_render_mode`, textos do fluxo e `guided_handoff_hours`. Tudo desligado por padrão. |
| `whatsapp_marketing_suppression` | Opt-out LGPD (PARAR/SAIR). |
| `whatsapp_review_requests` | Pedido de avaliação por agendamento (`comment_until`). |
| `appointment_payment_proofs` | Comprovante Pix: `media_path` (bucket privado), `status`, `reviewed_by/at`. |
| `scheduled_posts`, `whatsapp_status_runs`, `whatsapp_status_posts`, `status_post_history` | Status agendados (com recorrência), execuções e histórico. |
| `broadcasts`, `broadcast_messages`, `broadcast_queue`, `broadcast_templates` | Campanhas, destinatários, fila legada e modelos. Views `broadcast_stats`, `whatsapp_stats`, `auto_post_stats`. |
| `chatbot_settings`, `chatbot_knowledge_base`, `chatbot_conversations` | Config do bot por salão (horário ativo, mensagens de boas-vindas/ausência/fallback, prompt, provedor legado), base de conhecimento (pergunta, resposta, palavras-chave, prioridade) e histórico legado. |
| `message_templates` | Modelos de mensagem por tipo. |
| `whatsapp_logs` | Log legado de envio. |
| `insights_settings`, `insights_recipients`, `insights_reports` | Relatórios para o dono (§11.11). |

#### Notificações, push e PWA
| Tabela | Finalidade |
|---|---|
| `admin_notifications` | Sino do painel (novo agendamento, cancelamento, remarcação, comprovante). Realtime. |
| `client_notifications`, `notifications` | Notificações para clientes e fila legada (`whatsapp_outbox_id`). |
| `push_subscriptions` | Inscrições Web Push (`endpoint`, `p256dh`, `auth`, `web_endpoint`), legado `fcm_token`, `is_active`, `deactivated_reason`, `marketing_opt_out`, `client_id`, `user_id`. Sem escrita direta; colunas sensíveis invisíveis ao navegador. |
| `push_outbox` | Fila de push: `audience`, `title`, `body`, `url`, `dedupe_key`, `expires_at`, `attempts`, contadores. |
| `push_preferences` | Eventos ligados por salão e `reminder_minutes`. |
| `push_appointment_links` | Aparelho do cliente vinculado ao agendamento. |
| `push_platform_status` | Saúde do worker (último sucesso/erro). |
| `pwa_installations` | Instalações do app do salão. View `pwa_stats`. |

#### IA, treinamento e integrações
| Tabela | Finalidade |
|---|---|
| `ai_platform_config` (linha única) | Liga/desliga, modelo, prompt base, tom, exemplos, mensagem de fallback, orçamento mensal, limites padrão por salão, preços por token, câmbio `usd_brl`, `resolved_model` (cache 24 h). |
| `ai_salon_limits` | Exceções por salão: limite de requisições/tokens, `blocked`. |
| `ai_usage` | Uma linha por chamada paga: provedor, modelo, recurso, tokens (entrada, saída, cache, raciocínio), `cost_usd`, `status`, `latency_ms`, `error_code`. |
| `ai_reply_log` | Respostas do bot com ou sem IA. |
| `ai_provider_keys`, `salon_ai_configs` | Legado: chaves por provedor e config por salão. |
| `user_training_progress` | Progresso de tours/artigos por usuário + salão + item + versão. |
| `google_calendar_settings`, `google_calendar_tokens` | Integração Google Calendar. View `google_calendar_sync_status`. |

### 7.3 Funções e RPCs principais

| Função | Acesso | Regra |
|---|---|---|
| `get_available_time_slots(salon, professional, service, date, exclude)` | anon, DEFINER | Ver §9.3. |
| `start_salon_trial(salon)` | autenticado, DEFINER | Só o dono; uma assinatura por salão; 30 dias. |
| `expire_own_subscription(sub)` | autenticado, DEFINER | O dono marca a própria assinatura vencida como `expired`. |
| `confirm_infinitepay_order(...)` | só service_role | Confirmação atômica: pedido `pending` → `paid`, estende o período (soma ao fim atual se pago antes), grava `subscription_payments`. Idempotente. |
| `calculate_commission(amount, payment_type, seller)` | — | % do vendedor: mensal padrão 20%, anual padrão 10%; vendedor inexistente ou inativo = 20%; limitado a 0–100%. |
| `cancel_appointment_by_token`, `reschedule_appointment_by_token` | anon | Pelo `cancellation_token`; exigem ≥ 24 h de antecedência e `can_be_modified`. |
| `submit_public_review(appointment, rating, comment)` | anon, DEFINER | Agendamento concluído há até 30 dias; uma avaliação por agendamento. |
| `handle_new_user()` | trigger | Cria profile + papel `client`. |
| `get_user_salon_id`, `has_role`, `is_super_admin` | DEFINER | Helpers de RLS. |
| `generate_cancellation_token()` | trigger | Token do link público (pgcrypto; `search_path` corrigido em `20261109000250`). |
| `ai_reserve`, `ai_settle`, `ai_usage_summary`, `ai_usage_report`, `ai_log_reply`, `ai_platform_key_hints`, `ai_save_platform_secret`, `get_my_ai_usage` | variado | IA central (§12). |
| `whatsapp_create_campaign`, `whatsapp_claim_outbox(_v2)`, `whatsapp_begin_send`, `whatsapp_finish_outbox`, `whatsapp_retry_outbox`, `whatsapp_claim_inbound`, `whatsapp_finish_inbound(_v2)`, `whatsapp_record_delivery`, `whatsapp_delivery_candidates`, `whatsapp_enqueue_reminders`, `whatsapp_enqueue_birthdays`, `whatsapp_enqueue_confirmation`, `whatsapp_enqueue_due_status`, `whatsapp_book_appointment(_v2)`, `whatsapp_change_appointment(_v2)`, `whatsapp_coupon_eval`, `whatsapp_submit_review`, `whatsapp_set_marketing_opt_out`, `whatsapp_service_window_open`, `whatsapp_instance_secret`, `whatsapp_ensure_instance_secret`, `whatsapp_webhook_synced`, `whatsapp_reply_latency(_v2)`, pontes `whatsapp_bridge_*` | quase todas só service_role | WhatsApp (§11). |
| `push_claim_outbox`, `register_web_push`, `unregister_web_push`, `register_push_subscription`, `unregister_push_subscription`, `push_subscription_status`, `push_legacy_salons` | variado | Push (§14). |
| `procedure_return_claim`, `procedure_return_prepare` e finalização | service_role | Retornos (§10.6). |
| `insights_metrics`, `insights_set_code` | service_role | Insights (§11.11). |
| `saas_contract_apply_event` | service_role | Contrato (§15.2). |
| `invoke_edge_function(name)` | DEFINER | pg_net + chave do Vault; usada por crons e triggers. |

### 7.4 Triggers

| Tabela | Trigger | Efeito |
|---|---|---|
| `auth.users` | `on_auth_user_created` | `handle_new_user()` |
| `salons` | `trigger_auto_generate_salon_slug` (BEFORE INSERT) | Gera slug único. |
| `salons` | `whatsapp_grant_salon_owner_admin` | Dono vira `admin` do salão. |
| `professionals` | `trigger_generate_professional_slug` | Slug do profissional. |
| `appointments` | `trigger_set_cancellation_token` (BEFORE INSERT) | Token do link de gerenciamento. |
| `appointments` | `appointments_auto_confirm` (BEFORE INSERT) | Com `auto_confirm_appointments`, pedidos do link público, BookingFlow e WhatsApp nascem `confirmed`. Roda antes da validação de horário. Agendamento criado pelo dono fica como ele escolheu. |
| `appointments` | `whatsapp_validate_appointment` (BEFORE INSERT/UPDATE) | Lock consultivo por salão + dia e bloqueio de sobreposição; público e bot precisam bater com a grade oficial e a duração do serviço; a equipe pode encaixar fora da grade; mudar só status/pagamento/notas não revalida. |
| `appointments` | `whatsapp_enqueue_appointment_event` | Confirmação, cancelamento e remarcação no outbox, com `expected_appointment_version`. |
| `appointments` | `whatsapp_enqueue_review_request` (status → `completed`) | Pedido de avaliação 1 h depois. |
| `appointments` | `push_enqueue_new_appointment`, `push_on_appointment_update` | Push para dono e cliente. |
| `appointments` | `trigger_notify_admin_new_appointment`, `_cancelled`, `_rescheduled` | `admin_notifications`. |
| `appointments` | `trigger_sync_appointment_insert/update` | Google Calendar. |
| várias | `update_*_updated_at` | `updated_at = now()`. |
| `appointment_payment_proofs` | `payment_proof_same_tenant`, `notify_admin_payment_proof`, `push_on_payment_proof` | Consistência de tenant, sino e push. |
| `reviews` | `push_on_review` | Push "nova avaliação". |
| `whatsapp_webhook_events` | `whatsapp_kick_inbound` | Aciona o worker inbound na hora via pg_net (coalescido por conversa). |
| `whatsapp_outbox` | `whatsapp_outbox_to_inbox`, `whatsapp_save_outgoing_history`, `whatsapp_sync_campaign_item`, `whatsapp_sync_status_run`, `whatsapp_sync_notification_outbox`, `whatsapp_sync_legacy_status` | Espelham o status da fila em inbox, campanhas, status e tabelas legadas. |
| `whatsapp_messages` | `push_on_whatsapp_message` | Push ao dono em atendimento humano (no máximo 1 a cada 10 min por conversa). |
| `whatsapp_conversation_state` | `push_on_whatsapp_handoff` | Push quando o cliente pede atendente. |
| `chatbot_settings` | `whatsapp_block_public_chatbot_secret` | Impede gravar chave em coluna legível. |

### 7.5 Cron jobs (pg_cron)

| Job | Agenda | Ação |
|---|---|---|
| `process-broadcast-queue` | a cada minuto | `broadcast-queue-worker` → `whatsapp-dispatch` (fila de saída + consulta de entrega) |
| `whatsapp-inbound-worker` | a cada minuto | Rede de segurança do processamento de mensagens recebidas |
| `process-scheduled-posts` | a cada minuto | Enfileira status vencidos |
| `whatsapp-reminders-minute` | a cada minuto | `whatsapp_enqueue_reminders()` |
| `whatsapp-birthdays-hourly` | minuto 5 de cada hora | `whatsapp_enqueue_birthdays()` (a partir das 9 h no fuso do salão, uma vez por ano) |
| `birthday-messages-daily` | 09:00 | `auto-birthday-messages` (legado, mesma RPC) |
| `push-outbox-worker` | a cada minuto | `send-push-notification` |
| `insights-reports` | a cada 15 min | Relatórios e alertas do dono |
| `process-pending-notifications` | periódico | `process-notifications` (ponte legada) |
| `auto-post-status-hourly` | de hora em hora | `auto-post-status` (ponte legada) |
| `check-stalled-broadcasts` | a cada 2–5 min | Legado de campanhas |
| `cleanup-old-queue` | 03:00 | Limpeza da fila legada |
| `sync-google-calendar` | periódico | Sincronização com o Google |
| retornos | periódico (Vault) | `process-return-alerts` (a partir das 09 h no fuso do salão) |

> Os nomes vêm das migrations; o que está de fato ativo deve ser conferido em `cron.job` no banco de produção.

### 7.6 Storage

| Bucket | Público | Limite | Uso |
|---|---|---|---|
| `gallery` | sim | — | Galeria, logos, lookbook |
| `status-media` | sim | — | Mídia legada de status |
| `whatsapp-media` | **não** | 16 MB; JPG, PNG, WebP, MP4, PDF | Mídia de campanhas e status (`{salon_id}/...`), enviada por URL assinada de 5 min |
| `payment-proofs` | **não** | 5 MB; JPG, PNG, WebP, PDF | Comprovantes Pix |

---

## 8. Frontend: rotas e páginas

Rotas definidas em `src/App.tsx` (páginas pesadas com `lazy` + `Suspense`). Providers: React Query, `AuthProvider`, `SubscriptionProvider`, `TrainingProvider`, Tooltip, Toaster/Sonner, `TrialWarningBanner`.

### 8.1 Rotas públicas

| Rota | Componente | Propósito |
|---|---|---|
| `/` | `Index` | Landing page (§8.4). |
| `/login`, `/register` | `Login`, `Register` | Acesso e cadastro do dono (na demo redirecionam para `/admin`). |
| `/install` | `Install` | Instruções de instalação do PWA. |
| `/s/:slug` | `PublicSalon` | **Página pública do salão**: vitrine, serviços, pacotes, profissionais, galeria, avaliações, loja e agendamento. É a rota principal compartilhada. Troca manifest/ícone/tema (app próprio do salão). |
| `/s/:salonSlug/:professionalSlug` | `PublicProfessional` | Página pública do profissional (bio, portfólio, serviços, agendamento direto). |
| `/agendar`, `/agendar/:salonSlug` | `PublicBookingAdvanced` | Agendamento em etapas (serviço → profissional → data/hora → confirmar). |
| `/booking`, `/booking/:salonId` | `BookingFlow` | Fluxo de agendamento com vários serviços, pacotes e carrinho de produtos (4 etapas + sucesso). |
| `/appointment/:token` | `ManageAppointment` | Gerenciar agendamento: ver, remarcar ou cancelar pelo `cancellation_token`. |
| `/avaliar/:appointmentId` | `RatingPage` | Avaliar atendimento (RPC `submit_public_review`). |
| `/waitlist/:salonId` | `PublicWaitlist` | Entrar na lista de espera. |
| `/checkout` | `Checkout` | Contratação/pagamento da assinatura (InfinitePay ou Mercado Pago). |
| `/super-admin` | `SuperAdmin` | Sem `ProtectedRoute`; a própria página verifica o e-mail do super admin e redireciona quem não for. |
| `*` | `NotFound` | 404. |

### 8.2 Rotas protegidas (login obrigatório)

| Rota | Componente | Papel |
|---|---|---|
| `/dashboard` | redireciona para `/admin` | qualquer |
| `/admin` | `AdminDashboard` | logado (isolamento por RLS) |
| `/admin/appointments` | `Appointments` | idem |
| `/admin/clients` | `Clients` | idem |
| `/admin/professionals` | `Professionals` | idem |
| `/admin/services` | `Services` | idem |
| `/admin/returns` | `Returns` | idem |
| `/admin/financial` | `Financial` | idem |
| `/admin/analytics` | `Analytics` | idem |
| `/admin/packages` | `Packages` | idem |
| `/admin/coupons` | `Coupons` | idem |
| `/admin/products` | `Products` | idem |
| `/admin/multi-units` | `MultiUnits` | idem |
| `/admin/advanced` | `AdvancedFeatures` | idem |
| `/admin/whatsapp?aba=...` | `WhatsAppCentral` | idem |
| `/admin/marketing` | `Marketing` | idem |
| `/admin/reviews` | `Reviews` | idem |
| `/admin/gallery` | `Gallery` | idem |
| `/admin/settings` | `SalonSettings` | idem |
| `/admin/subscription` | `SubscriptionManagement` | idem |
| `/admin/contract` | `Contract` | idem |
| `/admin/training`, `/admin/training/:articleId` | `TrainingCenter`, `TrainingArticle` | idem |
| `/admin/broadcast`, `/admin/status-scheduler`, `/admin/chatbot`, `/admin/import-contacts`, `/admin/export-contacts` | Rotas antigas; destacam a aba correspondente da Central WhatsApp | idem |
| `/professional` | `ProfessionalDashboard` | `professional` |
| `/profile` | `ClientProfile` | logado |

### 8.3 Páginas de cliente e profissional

- **`ClientProfile`** (`/profile`): dados do perfil (`profiles`), histórico de agendamentos do cliente (vínculo `clients.user_id`), pontos de fidelidade.
- **`ProfessionalDashboard`** (`/professional`): o profissional (`professionals.user_id`) vê a própria agenda do dia/semana, os próximos atendimentos e os números básicos, e atualiza o status dos seus agendamentos.

### 8.4 Landing page (`src/components/landing/*`)

Seções: `Navbar`, `HeroSection`, `ProductShowcase`, `FeaturesSection`, `InnovationSection`, `ProfilesSection` (tipos de negócio), `VideoSection`, `PartnersSection`, `TestimonialsSection`, `PricingSection` (R$ 39,90/mês, R$ 400/ano, 30 dias grátis), `FAQSection`, `CTASection`, `Footer` (links legais e contato) e `FloatingChat` (atalhos para WhatsApp de suporte). CTA "Ver demonstração" aponta para `DEMO_URL`.

### 8.5 Componentes transversais

| Componente | Função |
|---|---|
| `AdminLayout` + `adminNav.ts` | Menu lateral com 4 grupos, busca sem acento por nome/palavra-chave, barra inferior no celular (Início, Agenda, Clientes, WhatsApp + Menu), título dinâmico, `SubscriptionWarningBanner`, central de notificações, botão de ajuda. |
| `SubscriptionWarningBanner` / `TrialWarningBanner` | Aviso de teste acabando, vencimento ou pendência (urgente quando ≤ 1 dia, `pending` ou `expired`). |
| `Paywall` | Bloqueio do conteúdo quando `isBlocked` (`!isActive && status !== 'none'`). |
| `pwa/*` | `InstallPrompt`, `OfflineIndicator`, `NotificationPrompt`, `SalonAppCard` (instalar e ativar push na página do salão), `MyAppCard` e `PushCenter` (Configurações), `AppointmentPushOptIn` (tela de sucesso), `useSalonHead` (head dinâmico). |
| `mobile/*` | `FloatingActionButton`, `PullToRefresh`. |
| `a11y/WcagBadge` | Selo de acessibilidade; cores com contraste WCAG (migration `MIGRATION_RETORNO_WHITELABEL_WCAG.sql`). |
| `lib/themePreferences.ts`, `lib/salonTheme.ts`, `admin/ThemeSelector` | Tema claro/escuro e cor do salão aplicada com segurança (`safeHexColor`). |
| `hooks/useRealtimeNotifications.tsx` | Assina `admin_notifications` em tempo real; toca som e mostra toast. |

---

## 9. Agendamento: fluxos e regras

### 9.1 Canais de entrada de um agendamento

| Canal | Onde | Status inicial |
|---|---|---|
| Painel (dono/equipe) | `/admin/appointments` | escolhido pelo dono; pode encaixar fora da grade |
| Link público | `/s/:slug`, `/agendar/:slug`, `/booking/:salonId`, `/s/:salon/:prof` | `pending` (ou `confirmed` com confirmação automática) |
| WhatsApp (fluxo guiado/IA) | `whatsapp_book_appointment_v2` | idem; idempotente por `request_key` |

Todos passam pelos triggers `appointments_auto_confirm` → `whatsapp_validate_appointment` → token → notificações (§7.4).

### 9.2 Fluxo público passo a passo (`PublicSalon` / `BookingFlow` / `PublicBookingAdvanced`)

1. **Abrir o link** `/s/:slug`: carrega o salão ativo por slug (RLS pública), serviços ativos, profissionais ativos, pacotes, produtos, avaliações públicas e galeria. Se `public_booking_enabled = false`, não deixa agendar.
2. **Escolher serviço(s)** — no `BookingFlow`, vários serviços e pacotes; o primeiro serviço define a duração usada no cálculo de horários.
3. **Escolher profissional** ou "Qualquer profissional" (`any`).
4. **Escolher data e horário**: horários calculados (§9.3). Dias fechados e horários passados não aparecem.
5. **Dados do cliente**: nome, telefone (validado e normalizado com `libphonenumber-js`), data de nascimento opcional, observações.
6. **Extras opcionais**: cupom (§9.5), gorjeta (`TipInput`), produtos da loja (`SalonStore`, quantidade limitada ao estoque).
7. **Confirmar**: `appointments.insert` com `price`, `discount`, `final_price`, `coupon_id`; incrementa `coupons.uses_count`; cria/atualiza o cliente.
8. **Tela de sucesso**: resumo, link de gerenciamento (`/appointment/:token`, gerado por `src/lib/appointmentLink.ts` com `publicOrigin()`), "Adicionar ao Google Calendar" (`AddToGoogleCalendar`), "Receber lembrete neste aparelho" (`AppointmentPushOptIn`, vincula o aparelho pelo token) e, se não houver horário, `WaitlistWidget`.
9. **Depois**: o dono recebe sino + push ("Novo agendamento" ou "aguardando sua confirmação"); se as automações estiverem ligadas, o cliente recebe a confirmação pelo WhatsApp e os lembretes.

### 9.3 Cálculo de horários disponíveis

**Servidor — `get_available_time_slots`** (`supabase/migrations/20261007_get_available_time_slots.sql`), usado por `ManageAppointment`, WhatsApp e fluxos novos:

1. Retorna vazio se o salão não existe ou a data é passada (relógio `America/Sao_Paulo`).
2. Duração = `services.duration_minutes` do salão (sem duração válida → vazio).
3. Expediente do dia: `salons.working_hours[dow]` (`isOpen`, `start`, `end`) tem prioridade; senão `working_days` + `opening_time`/`closing_time`.
4. Profissional informado precisa estar ativo e trabalhar no dia (`professionals.working_days`).
5. Pausa de almoço: `lunch_break_config.enabled` e o dia em `days` → remove slots que cruzam `start_time`–`end_time`.
6. Slots a cada **duração do serviço**, de `abertura` até `fechamento − duração` (sem atravessar a meia-noite).
7. Remove horários já passados de hoje e qualquer slot que sobreponha agendamento `pending`/`confirmed` (do profissional, ou de qualquer um quando não há profissional), ignorando `p_exclude_appointment_id` (remarcação).
8. Retorna `text[]` no formato `HH:MI`.

**Cliente — `useSalon.getAvailableTimeSlots`** (`src/hooks/useSalon.tsx`): mesma lógica básica (dia de funcionamento, duração, conflitos), usada por fluxos antigos. A **garantia** contra dupla reserva é o trigger `whatsapp_validate_appointment` (lock por salão+dia + checagem de sobreposição), não o cálculo do navegador.

### 9.4 Status e transições

| Status | Significado | Transições pelo painel |
|---|---|---|
| `pending` | Aguardando confirmação do salão | → `confirmed`, `cancelled` (também em lote) |
| `confirmed` | Confirmado | → `completed`, `no_show`, `cancelled` |
| `completed` | Atendido (base de faturamento, fidelidade, retorno, avaliação, Insights) | — |
| `cancelled` | Cancelado (motivo via `CancellationModal`, `cancelled_by`) | → `pending` (reabrir) |
| `no_show` | Faltou | → `pending` (reabrir) |

Ao concluir, se o serviço tiver retorno, o painel pergunta os dias (`ReturnDaysPicker`) e grava `return_days` → cria `procedure_return_alerts`.

### 9.5 Regras de cupom (link público e WhatsApp)

- Código convertido para maiúsculas, do salão, `is_active`.
- `valid_from` ≤ agora ≤ `valid_until`.
- `uses_count < max_uses` (quando definido).
- Total ≥ `min_purchase`.
- `is_new_clients_only` (no WhatsApp validado por `whatsapp_coupon_eval`, que usa as mesmas regras no servidor).
- Desconto: `percentage` → total × valor/100; `fixed` → mínimo entre valor e total.

### 9.6 Gerenciar agendamento (`/appointment/:token`)

- Busca por `cancellation_token` (sem login).
- **Cancelar** (`cancel_appointment_by_token`) e **remarcar** (`reschedule_appointment_by_token`): só com `can_be_modified = true` e **≥ 24 horas** de antecedência (checado no front e no banco). Remarcação usa `get_available_time_slots` excluindo o próprio agendamento.
- O dono é notificado (sino + push); o cliente recebe mensagem de remarcação/cancelamento se a automação estiver ligada.

### 9.7 Avaliação (`/avaliar/:appointmentId`)

Nota de 1 a 5 + comentário. RPC `submit_public_review`: agendamento `completed` há no máximo 30 dias, uma avaliação por agendamento, sem login. O pedido chega pelo WhatsApp (1 h após concluir) ou por push. Gera push "nova avaliação" e pode dar pontos de fidelidade (`points_per_review`).

### 9.8 Lista de espera

`PublicWaitlist`/`WaitlistWidget` gravam em `waitlist` (serviço, profissional, data/período preferidos). No painel (`RealWaitlistManager`), o dono notifica (`notified_at`) e converte em agendamento (`scheduled_at`).

---

## 10. Painel administrativo do salão

### 10.1 Menu (`src/components/layouts/adminNav.ts`)

| Grupo | Item | Rota | Palavras-chave de busca |
|---|---|---|---|
| **Operação** | Dashboard | `/admin` | início, painel, resumo |
| | Agendamentos | `/admin/appointments` | agenda, horários |
| | Clientes | `/admin/clients` | — |
| | Profissionais | `/admin/professionals` | equipe, funcionários |
| | Serviços | `/admin/services` | preços |
| | Retornos & Lembretes | `/admin/returns` | retorno, retoque, manutenção, botox |
| **Gestão** | Financeiro | `/admin/financial` | faturamento, comissão |
| | Analytics | `/admin/analytics` | relatórios, gráficos |
| | Pacotes | `/admin/packages` | combo |
| | Cupons | `/admin/coupons` | desconto, promoção |
| | Produtos | `/admin/products` | loja, estoque |
| | Multi-Unidades | `/admin/multi-units` | franquia, filial |
| | Recursos Avançados | `/admin/advanced` | fidelidade, metas, indicações, fila |
| **Relacionamento** | WhatsApp (7 abas) | `/admin/whatsapp` | zap |
| | Marketing | `/admin/marketing` | campanha, notificações |
| | Avaliações | `/admin/reviews` | notas, comentários |
| | Galeria | `/admin/gallery` | fotos, antes e depois |
| **Configurações e ajuda** | Configurações | `/admin/settings` | horários, link, pix, dados |
| | Minha Assinatura | `/admin/subscription` | plano, pagamento |
| | Contrato | `/admin/contract` | Autentique |
| | Central de Treinamento | `/admin/training` | ajuda, tutorial, tour |

Abas do WhatsApp (`?aba=`): `conversas`, `disparador`, `status`, `chatbot`, `fluxo`, `contatos`, `conexao`. Regras do menu testadas em `tests/rebrand/layout.test.cjs`.

### 10.2 Onboarding do salão novo (`OnboardingWizard`)

1. **Dados do estabelecimento** (nome, descrição, logo, cor).
2. **Localização** (endereço, cidade, UF, CEP).
3. **Horários** (dias e horário de funcionamento, almoço).
4. **Contato** (telefone, WhatsApp, e-mail, Instagram).
5. **Conclusão** → cria o salão (`salons.insert` com `owner_id` e `seller_id` do `localStorage`), o slug e o papel `admin` (triggers) e inicia o teste de 30 dias.

Complementos: `WelcomeCard` e `FirstStepsChecklist` (cadastrar serviço, profissional, horários, compartilhar link, conectar WhatsApp), com progresso salvo em `user_training_progress`.

### 10.3 Telas

| Tela | Objetivo, ações e regras |
|---|---|
| **Dashboard** (`AdminDashboard`) | Indicadores do dia/mês (`StatCard`), agenda de hoje, "Aguardando sua confirmação (N)" com Confirmar/Recusar, metas (`GoalsCard`), insights, atalhos, checklist de primeiros passos. |
| **Agendamentos** (`Appointments` + `EnhancedSalonCalendar`) | Lista e calendário (dia/semana/mês) com filtros por status, profissional e data. Criar agendamento manual (cliente, serviço, profissional, data, horário, preço, desconto). Ações por item: confirmar, concluir (pergunta retorno), faltou, cancelar (com motivo), reabrir. Ações em lote: confirmar/recusar pendentes. Badge de status (`AppointmentStatusBadge`). Check-in por QR (`QRCheckIn`). |
| **Clientes** (`Clients`) | CRUD (nome, telefone, e-mail, aniversário, observações), busca, métricas do cliente (`ClientMetricsCard`: visitas, gasto, LTV, risco de churn), histórico, pontos. |
| **Profissionais** (`Professionals`) | CRUD com especialidade, bio, foto, Instagram, comissão (%), dias/horários de trabalho, autônomo, serviços que executa (preço/duração próprios), página pública (`/s/:salon/:prof`) e agendamento público individuais. |
| **Serviços** (`Services`) | CRUD: nome, descrição, preço, duração, ícone, ativo, categoria de Insights e **retorno** (dias padrão, alerta automático, canais WhatsApp/e-mail/push, modelo de mensagem). |
| **Retornos & Lembretes** (`Returns`) | Lista de `procedure_return_alerts` (pendentes, enviados, falhos), disparo manual ("Disparar agora"), presets 7/15/30/60/90/120/180 dias. Variáveis do modelo: `{cliente}`, `{procedimento}`, `{salao}`, `{dias}`, `{data_procedimento}`, `{link_agendamento}`. Se a migration não existir, mostra aviso (`returnsAvailable`). |
| **Financeiro** (`Financial`) | Faturamento = soma de `final_price` dos **concluídos**; previsto = pendentes/confirmados (separado); ticket médio = faturamento ÷ concluídos; comissão por profissional = faturamento do profissional × `commission_rate`; filtros de período; exportação (`DataExporter`). |
| **Analytics** (`Analytics` + `analyticsService`) | Faturamento por dia da semana, distribuição por horário, top serviços, top profissionais, mapa de ocupação (`OccupancyHeatmap`), comparação de períodos (`PeriodComparison`). |
| **Pacotes** (`Packages`) | Pacote com vários serviços e quantidades, preço, % de desconto, validade em dias; venda gera `client_credits` (sessões restantes). |
| **Cupons** (`Coupons`) | CRUD conforme §9.5; contador de usos. |
| **Produtos** (`Products`) | CRUD com estoque, categoria e imagem; vendas em `product_sales` (loja do link público). |
| **Multi-Unidades** (`MultiUnits`) | Grupo (`salon_groups`) e unidades vinculadas; visão consolidada. |
| **Recursos Avançados** (`AdvancedFeatures`) | Abas: **BI preditivo** (`RealBIPredictive`: previsão de receita, churn, próxima visita), **Fidelidade** (`RealLoyaltySystem`: pontos por real gasto, avaliação e indicação, multiplicador de aniversário, níveis com desconto, prêmios com estoque, resgate), **Lista de espera** (`RealWaitlistManager`), **Indicação** (`RealReferralProgram`: código por cliente, recompensas, compra mínima, status), **Lookbook** (portfólio com curtidas), **Metas** (`RealGoalsManager`: faturamento, atendimentos, clientes novos; por salão ou profissional; período). |
| **Marketing** (`Marketing`) | Abas **Promocional**, **Informativo** e **Cupom**: campanha por push para inscritos do salão (no máximo 3 por dia; respeita opt-out); geração de texto com IA (`generate-text-content`). |
| **Avaliações** (`Reviews`) | Lista com nota e comentário, responder (`response`), tornar pública/privada. |
| **Galeria** (`Gallery`) | Fotos antes/depois por cliente/serviço/profissional, visibilidade, link de compartilhamento, legenda com IA (`generate-image-caption`). |
| **Configurações** (`SalonSettings`) | Dados do salão; endereço; horário de funcionamento por dia + almoço; personalização (logo por link, upload ou câmera; cor; tema); link público e slug; confirmação automática ou manual; chave Pix; **Meu aplicativo** (PWA: nome, ícone, cores, `pwa_enabled`); **Notificações Push** (ativar no aparelho, testar, preferências por evento, histórico, `PushHealthCard`); fuso horário. |
| **Minha Assinatura** (`SubscriptionManagement`) | Plano, status, dias restantes, histórico de pagamentos, pagar/renovar (InfinitePay ou Mercado Pago), cancelamento. |
| **Contrato** (`Contract`) | Formulário do contratante, pré-visualização, envio para assinatura e acompanhamento (§15.2). |
| **Notificações** (`AdminNotificationCenter`) | Sino com `admin_notifications` em tempo real (novo, cancelado, remarcado, comprovante), marcar como lida. |

### 10.4 Importar e exportar contatos

- **Importar** (`ImportContacts`, `src/features/whatsapp/contacts/parse.ts`): `.vcf` (vCard 2.1/3.0/4.0) e `.csv` (separador `,` ou `;`, colunas detectadas por nome: nome/telefone/celular/whatsapp), além da sincronização com a Evolution (descarta grupos e `status@broadcast`). Normaliza para E.164 (padrão BR; número com `+` mantém o país), deduplica no arquivo e na base, mostra prévia com novos/já cadastrados/inválidos antes de importar. `.xlsx` não é suportado.
- **Exportar** (`ExportContacts`): CSV/VCF dos clientes com filtros.

### 10.5 Componentes duplicados ou legados

`LoyaltySystem` e `LoyaltySystemLegacy` (idênticos), `ReferralProgram`, `WaitlistManager`, `BIPredictive`, `GoalsCard` (versões mock) versus `Real*` (com banco). `NotificationCenter` versus `EnhancedNotificationCenter` versus `AdminNotificationCenter`. `BroadcastMessages.tsx` (363 bytes, só reexporta) e `BroadcastMessagesEnhanced`. As versões `Real*` e `AdminNotificationCenter` são as usadas.

### 10.6 Retorno de procedimento (fluxo completo)

1. O serviço tem `default_return_days` e `auto_return_alert`.
2. Ao concluir o agendamento, o dono confirma os dias → `appointments.return_days` → linha em `procedure_return_alerts` com `alert_date = data + dias`.
3. A partir das 09 h no fuso do salão, `process-return-alerts` (cron) pega até 40 alertas vencidos (orçamento de 45 s) com `procedure_return_claim`.
4. Monta a mensagem pelo modelo (`renderTemplate`) com o link `APP_PUBLIC_URL/s/:slug`.
5. Envia por canal habilitado: **WhatsApp** (outbox), **e-mail** (Resend; remetente "Nome do Salão" `<slug@agendafacil365.com.br>`, reply-to = e-mail do salão; não envia com opt-out), **push** e aviso interno.
6. `procedure_return_prepare`/finalização registram `channels_sent` e o status. Resultado do Resend: `accepted`, `retry` ou `failed`.
7. Disparo manual: dono/admin, um alerta por vez, validado contra o tenant.

---

## 11. WhatsApp

### 11.1 Arquitetura

| Camada | Papel |
|---|---|
| **Evolution API 2.3.7** (Baileys) | Ponte com o WhatsApp comum. Não decide regra de negócio. |
| **Meta Cloud API** (oficial) | Alternativa via Embedded Signup; mensagens com `wamid.`. |
| Postgres | Filas, estado, locks, RLS, idempotência. |
| Edge Functions | Validação, autenticação e chamadas ao provedor. |
| pg_cron + `invoke_edge_function` | Execução agendada (rede de segurança). |
| Triggers + pg_net | Acionamento imediato (kick do worker inbound, push). |
| IA (Gemini) | Interpreta linguagem; age só por ferramentas determinísticas. |

```mermaid
flowchart TD
  UI[Painel: Central WhatsApp] -- JWT --> WI[whatsapp-instances] & WR[whatsapp-reply] & WS[whatsapp-status] & CP[broadcast-messages-v2]
  WI --> EVO[Evolution API]
  CP -- whatsapp_create_campaign --> OB[(whatsapp_outbox)]
  WS --> SP[(scheduled_posts)]
  CRON[pg_cron 1 min] --> PSP[process-scheduled-posts] --> OB
  CRON --> DSP[whatsapp-dispatch] -- claim SKIP LOCKED --> OB
  DSP -- sendText/sendMedia/sendPoll/sendStatus --> EVO --> WA[WhatsApp]
  WA --> EVO -- webhook + segredo da instância --> WH[evolution-webhook]
  META[Meta Cloud] -- webhook --> MW[meta-webhook]
  WH & MW --> EV[(whatsapp_webhook_events)] & MSG[(whatsapp_messages)]
  EV -- trigger kick pg_net --> IW[whatsapp-inbound-worker]
  IW -- Insights do dono / fluxo guiado / IA --> OB
  IW -- envio na mesma invocação --> EVO
  APPT[(appointments triggers)] --> OB
```

**Regra central:** todo envio sai por `whatsapp_outbox`. Campanhas, lembretes, confirmações, status, relatórios e respostas do chatbot compartilham fila, controle de ritmo, retry e idempotência.

### 11.2 Conexão

**Evolution** (`whatsapp-instances`, ações `create`, `connect`, `disconnect`, `delete`, `contacts`, `sync_webhook`, `retry_message`, `set_groups_ignore`):

1. Dono abre WhatsApp → Conexão; `create` cria a instância (`POST /instance/create`), uma por salão, `instance_name` único.
2. `connect` devolve o QR (`GET /instance/connect/{instance}`); estados exibidos: sem conexão → QR → conectando → conectado → desconectado (reconectar).
3. Ao conectar, registra o webhook (`POST /webhook/set/{instance}`) com **segredo por instância** (`whatsapp_ensure_instance_secret`, guardado em `whatsapp_private`) e eventos `MESSAGES_UPSERT`, `MESSAGES_UPDATE`, `SEND_MESSAGE`, `CONNECTION_UPDATE`, `QRCODE_UPDATED`. `whatsapp_webhook_synced` marca a sincronização.
4. `set_groups_ignore` altera só `groupsIgnore` nas settings da instância (não automático).

**Meta oficial** (`meta-embedded-signup` + `OfficialConnectCard`):

1. Dono autoriza no Facebook (Embedded Signup, `META_EMBEDDED_CONFIG_ID`).
2. O servidor troca o `code` pelo token do cliente só para validar e ler a WABA.
3. Confere que WABA e número vieram da autorização (`debug_token` → `granular_scopes.target_ids`).
4. Atribui a WABA ao usuário de sistema da plataforma (`META_SYSTEM_TOKEN`), inscreve o app na WABA (webhook), registra o número na Cloud API com PIN (`META_WA_PIN`) e grava a conexão em `whatsapp_instances`. O token do cliente nunca é guardado.
5. `meta-webhook` valida o desafio com `META_WEBHOOK_VERIFY_TOKEN` e recebe mensagens/status. Na API oficial, mensagens livres só dentro da janela de 24 h (`whatsapp_service_window_open`).

### 11.3 Mensagem recebida (ponta a ponta)

1. Evolution chama `evolution-webhook` com o segredo da instância; comparação em tempo constante; o **salão vem da instância**, nunca do payload. Segredo divergente → 401.
2. Ignora `fromMe` de sistema, grupos, `status@broadcast`, `@lid`, edições/protocolo (`isPrivateChat`). Mensagem enviada pelo celular do dono (`fromMe`) entra no inbox como autor `human`, origem `phone`.
3. Grava `whatsapp_messages` (inbox) e `whatsapp_webhook_events` (`ON CONFLICT DO NOTHING` por instância + tipo + `message_id`) com `whatsapp_at` (horário do WhatsApp).
4. Trigger `whatsapp_kick_inbound` chama o `whatsapp-inbound-worker` via pg_net após o COMMIT (coalescido por conversa). O cron de 1 min é rede de segurança.
5. Worker: `whatsapp_claim_inbound` (não pega mensagem de um telefone enquanto outra anterior do mesmo telefone está pendente/processando — ordem por conversa).
6. Roteamento:
   - Remetente é **destinatário verificado de Insights do salão** e mandou comando → `answerCommand` (§11.11).
   - PARAR/SAIR → opt-out (`whatsapp_set_marketing_opt_out`) mesmo com o bot desligado.
   - Bot desligado ou conversa em **atendimento humano** (`human_takeover`) → não responde.
   - Fora do horário configurado → mensagem de ausência.
   - Fluxo guiado ativo ou opção de menu → resposta **determinística** (§11.5).
   - Texto livre → IA com ferramentas (§11.6).
7. `whatsapp_finish_inbound(_v2)` grava a resposta no outbox de forma atômica e idempotente; ignora destino não E.164 (`not_private_chat`). CHECK `whatsapp_outbox_chatbot_private` impede resposta de chatbot para grupo.
8. **Envio na mesma invocação**: `whatsapp_claim_outbox_v2(p_source_event)` pega só os itens desse evento e envia; se falhar ou estourar o tempo, o cron envia depois.
9. Envia "digitando…" (`/chat/sendPresence`, sem aguardar). Respostas determinísticas registram `ai_log_reply(with_ai=false)`.

**Latência** (`docs/LATENCIA_ATENDENTE.md`): meta p50 ≤ 8 s e p95 ≤ 15 s. Antes 64–131 s (espera de cron); agora ~3–6 s (menus sem IA ~2–3 s). Medição: `whatsapp_reply_latency_v2` (separa tempo do sistema e atraso da Evolution; alerta se p95 da Evolution > 15 s), painel do super admin → IA → Consumo.

### 11.4 Fila de saída (`whatsapp-dispatch` + `_shared/whatsapp/outbox.ts`)

| Regra | Valor |
|---|---|
| Claim | Atômico, `FOR UPDATE SKIP LOCKED`; até 10 itens por execução |
| Prioridade | `category='chatbot'` antes de campanhas |
| Ritmo por instância | 1 mensagem em voo; intervalo mínimo **1 s** para conversa, **3 s** para os demais |
| Ordem da mesma resposta | `scheduled_for` +1 ms entre partes |
| Retry | Backoff exponencial até 15 min, limitado a `max_attempts` |
| Desconectado / limite | Volta para `pending` **sem consumir tentativa**, instância pausa 5 min, retoma sozinha |
| `uncertain` | Timeout/5xx depois de iniciar o envio: pode ter chegado; **não reenvia automaticamente** |
| Lease expirado | Antes do envio → `pending`; depois → `uncertain` |
| Agendamento alterado | Mensagem com `expected_appointment_version` diferente do `updated_at` atual é cancelada (`appointment_changed`) |
| Opt-out | `category='marketing'` ignora suprimidos na criação e de novo no envio; transacionais não são bloqueadas |
| Status no inbox | `queued` → `sent` (1 tique, aceito) → `delivered` → `read`; nunca regride |
| Confirmação de entrega | Webhook `MESSAGES_UPDATE` **ou** consulta ativa `POST /chat/findMessages` para mensagens "Enviada" entre 30 s e 24 h, com espera crescente até 30 min (`whatsapp_delivery_candidates`, `delivery_checks`) |
| Reenvio manual | "Tentar de novo" → `retry_message` → `whatsapp_retry_outbox` (idempotente) |

Rotas Evolution usadas: `/instance/create|connect|connectionState|logout|delete`, `/webhook/set`, `/settings/find|set`, `/chat/findContacts|findChats|findMessages|sendPresence`, `/message/sendText|sendMedia|sendPoll|sendButtons|sendList|sendStatus`.

### 11.5 Fluxo guiado de agendamento (sem IA)

Arquivos: `_shared/whatsapp/guided.ts`, `attendant.ts`, `interactive.ts`, `evolutionButtons.ts`. Estado em `whatsapp_chatbot_sessions` (salão + telefone), TTL de 6 h. Rodapé: "Digite *V* para voltar ou *0* para o Menu Inicial."

**Etapas (`Step`):** `IDLE` → `MAIN_MENU` → `SELECT_SERVICE` → `SELECT_PROFESSIONAL` → `SELECT_DATE` → `SELECT_TIME` → `CONFIRM_NAME` → `CONFIRM_BOOKING`; e `MY_APPOINTMENTS` → `APPOINTMENT_ACTIONS` → `CONFIRM_CANCEL_APPOINTMENT` / `RESCHEDULE_SELECT_DATE` → `RESCHEDULE_SELECT_TIME`; `HUMAN_HANDOFF`.

1. A IA chama `start_booking` (ou o cliente escolhe no menu) e o servidor manda o primeiro menu.
2. **Serviço** (preço e duração do cadastro) → **profissional** ou "Qualquer profissional" → **dia** com horário livre (busca 21 dias, mostra 7 por página) → **horário** livre (`get_available_time_slots`; no modo botões, escolhe antes o turno Manhã/Tarde/Noite).
3. **Cadastro**: nome completo; se o WhatsApp da conversa é o do cadastro (ou outro número, normalizado para E.164); data de nascimento opcional (`pular`). Cliente já existente por `phone_normalized` não repete dados.
4. **Cupom** opcional (`whatsapp_coupon_eval`, mesmas regras do link).
5. **Resumo** → **Confirmar**: aceita voto na enquete, `1`, `sim`, `confirmar`, `CONFIRMAR`, `confirmo`. Executa `whatsapp_book_appointment_v2`: transacional, idempotente por `request_key`, respeita `chatbot_booking_enabled`, devolve o status real (`pending` ou `confirmed`). Erro grava `error_code = booking_rpc_<motivo>`; repetir CONFIRMAR não duplica.
6. **Pagamento**: com `salons.pix_key` e valor > 0, oferece **Pagar agora (PIX)** ou **Pagar no salão**. PIX: QR em PNG + copia e cola (BR Code gerado em `_shared/pix/brcode.ts`; botão "Copiar código PIX" quando interativos ligados) + pedido de comprovante.
7. **Comprovante** (foto/PDF ≤ 5 MB) → `appointment_payment_proofs` + bucket privado `payment-proofs` → sino e push ao dono. O sistema **nunca** afirma que o pagamento foi confirmado; o dono revisa em `PaymentProofsCard`.

**Meus agendamentos:** lista só os agendamentos ativos do **próprio telefone**; cancelar/remarcar exige ≥ 24 h de antecedência (do horário atual e do novo), novo horário livre com o mesmo profissional; confirmação explícita; `whatsapp_change_appointment(_v2)` faz um único UPDATE (o horário antigo só é liberado se o novo passar no trigger de conflito).

**Renderização dos menus:** listas e botões "reply" não aparecem de forma confiável em contas comuns (Baileys); por isso **todo menu sai como enquete** (`/message/sendPoll`, `selectableCount: 1`, 2–10 opções, opção ≤ 100 caracteres, nome ≤ 255). Menu com 1 opção vai como texto. Fallback: o `text_content` leva a versão numerada; se a Evolution recusar (4xx), sai o texto. Respostas aceitas: id clicado, número ("2", "opção 2", "2️⃣"), nome exato da opção; texto livre volta para a IA. Voto só é aceito de conversa individual, com uma opção, numa enquete que **nós** enviamos a esse telefone (`remote_message_id`). Desligar: `interactive_enabled = false`. Simulador no painel: `GuidedFlowSimulator` (sessão vai e volta no corpo, nada persiste).

### 11.6 Chatbot com IA

- Contexto: prompt base da plataforma + instruções do salão + base de conhecimento (até 20 itens) + últimas 10 mensagens; catálogo pequeno (≤ 40 serviços e ≤ 20 profissionais) vai direto no prompt.
- Ferramentas (`chatbot-domain.ts`), todas presas ao salão do evento autenticado: serviços/preços, profissionais, horários disponíveis, meus agendamentos (só do próprio telefone), `start_booking`, `prepare_cancel`, `prepare_reschedule`. A IA nunca recebe SQL nem lista de clientes.
- Cancelar/remarcar pela IA: proposta em `pending_action` → cliente responde **CONFIRMAR** → RPC.
- Pedido de "atendente/humano" → `human_takeover` (pausa o bot na conversa) + push ao dono. O dono retoma pela Central (`whatsapp-reply` ação `release`).
- Raciocínio do modelo sempre em LOW; ferramentas só de leitura rodam em paralelo.
- Configuração no painel (`ChatbotIA`): ligar/desligar, nome do bot, boas-vindas, ausência, fallback, dias e horário ativos, atraso de resposta, instruções personalizadas, base de conhecimento. Chave e provedor são da plataforma (§12).

### 11.7 Central de conversas (`Inbox`, `whatsapp-reply`)

- Lista de conversas (só contatos que já escreveram), mensagens em tempo real (Realtime), status de entrega honesto.
- Responder pelo sistema: `whatsapp-reply` (JWT dono/admin) envia via provedor, grava autor `human` com `client_ref` idempotente e **assume a conversa** (`takeover`). Ações: `takeover`, `release`, `sync`. Na API Meta, respeita a janela de 24 h.
- Mensagens com `kind` `text|interactive|media` e `payload` (ex.: opções exibidas como lista numerada).

### 11.8 Disparador (campanhas)

1. Fontes de destinatários: clientes, contatos da Evolution (`findContacts` + `findChats`), CSV/VCF, manual. Normaliza para E.164 (celular BR antigo ganha o 9º dígito; fixo não; sem DDD é rejeitado), deduplica, ignora grupos/listas/canais/`@lid` e opt-out (`src/pages/admin/whatsapp/audience.ts`).
2. Contador e confirmação explícita. Texto com `{{nome}}` (primeiro nome; sem nome, a saudação é ajustada — nunca envia `{{nome}}` literal), mídia opcional (bucket `whatsapp-media`).
3. Imediato ou agendado (`scheduled_for`, fuso do salão).
4. `broadcast-messages-v2` (`campaignHandler`) → `whatsapp_create_campaign`: cria `broadcasts` + um item de outbox por destinatário com chave `campaign:{id}:{telefone}`; lotes de 1.000 com `submissionId` estável (reenvio não duplica).
5. Envio a 1 mensagem a cada 3 s por instância; estado por destinatário em `broadcast_messages`.
6. Cancelar: itens não enviados viram `cancelled`; enviados permanecem.

### 11.9 Status (stories) agendado (`whatsapp-status`, `StatusScheduler`)

- Tipos: texto, imagem (JPG/PNG/WebP até 5 MB), vídeo (MP4 até 16 MB).
- Horário no fuso do salão, convertido no servidor com Temporal (`disambiguation: reject` evita horários ambíguos ou inexistentes no horário de verão).
- Recorrência: não repetir, diária, semanal (dias escolhidos), mensal (dia âncora), data final opcional; guardada como regra e a próxima ocorrência é calculada após cada publicação.
- Cron `process-scheduled-posts` (1 min) → `whatsapp_enqueue_due_status` → outbox → `sendStatus` (`allContacts: true`). "Publicado" = aceito pelo provedor (não há confirmação de visualização).

### 11.10 Automações

Configuradas em **WhatsApp → Mensagens automáticas** (`AutomationSettingsCard`), tudo desligado por padrão:

| Evento | Gatilho | Envio |
|---|---|---|
| Confirmação | insert ou status → `confirmed` | imediato; automático = "confirmado ✅"; manual = "aguarda confirmação" e depois "confirmado" |
| Lembrete | `whatsapp-reminders-minute` | nos minutos escolhidos (ex.: 1440, 120, 30, 15); lembrete vencido não é enfileirado |
| Cancelamento | status → `cancelled` | imediato |
| Remarcação | data/hora alterada | imediato |
| Avaliação | status → `completed` com `review_enabled` | 1 h depois, uma vez; nota por lista/número + comentário opcional → `reviews` |
| Aniversário | `whatsapp-birthdays-hourly` | a partir das 9 h no fuso do salão, 1x por ano; respeita opt-out; cupom individual de uso único com `birthday_coupon_enabled` |
| Retorno | `process-return-alerts` | §10.6 |

### 11.11 Insights pelo WhatsApp do dono (`insights-reports`)

- **Configuração** (`InsightsSettings`): número do dono + verificação; liga/desliga semanal, mensal, anual e alertas; dia e horário; limiares (queda %, alta %, cancelamento %) e cooldown; prévia, teste e histórico. Ações da função: `register_phone`, `remove_phone`, `preview`, `send_test`.
- **Verificação de posse**: código de 6 dígitos (hash SHA-256 em schema privado, 15 min, 5 tentativas) enviado ao número e respondido no WhatsApp.
- **Envio**: cron a cada 15 min; vence no horário configurado no fuso do salão; janela de 72 h; idempotência `UNIQUE(salon_id, dedupe_key)` (`tipo:inicio_periodo:destinatario`) inserida antes do outbox; sem instância → `skipped`.
- **Indicadores** (`insights_metrics`, período `[início, fim)` no calendário do salão): atendimentos (`completed`); faturamento (concluídos + `payments` avulsos pagos); previsto (pending/confirmed, nunca somado); cortes (categoria `corte`/`combo`); ticket médio; clientes únicos; novos clientes (primeira visita concluída da vida); taxa de cancelamento = cancelados ÷ (concluídos + cancelados + faltas); dia e horário de pico; serviço e profissional campeões; variação vs período anterior ("sem base de comparação" se anterior = 0).
- **Alertas**: semana fechada vs anterior, volume mínimo 5, limiares, dia fraco vs média das 3 ocorrências anteriores do mesmo dia; cooldown por código. Recomendações por regras determinísticas (sem IA).
- **Comandos** (só do número verificado do salão daquela instância): `RESUMO`, `SEMANA`, `MÊS`, `ANO`, `AGENDA`, `PENDENTES`, `MENU`/`AJUDA`. Outros números seguem como clientes e nunca veem dados financeiros.

### 11.12 Segurança do WhatsApp

- Chave da Evolution e tokens Meta só em secrets; URL da Evolution precisa ser HTTPS pública (bloqueio SSRF).
- Segredo de webhook por instância em schema privado; salão resolvido pela instância.
- Funções de usuário: `authorizeSalon`; workers: `authorizeWorker`.
- RLS em todas as tabelas por dono/admin; escrita das filas só `service_role`.
- Mídia privada com URL assinada de 5 min.
- Erros em linguagem simples, sem stack/token (`_shared/whatsapp/errors.ts`: `invalid_request`, `unauthorized`, `forbidden`, `persistence_failed`, `configuration_missing`, `disconnected`...).

---

## 12. Inteligência Artificial (IA central)

Só o **super admin** define chave, modelo, treinamento e limites (Super Admin → aba **IA**). Donos de salão não informam chave nem provedor.

### 12.1 Peças

| Peça | Função |
|---|---|
| `ai_platform_config` | Configuração única: ligado, modelo (automático Flash, "mais avançado" ou fixo), prompt base, tom, exemplos, fallback, orçamento mensal, limites padrão por salão, preços, câmbio. |
| `ai_private.platform_keys` | Chave Gemini (sem acesso do navegador). Fallback: secret `GEMINI_API_KEY`. |
| `ai_salon_limits` | Exceções e bloqueio por salão. |
| `ai_usage` / `ai_reply_log` | Uma linha por chamada paga / respostas com e sem IA. |
| `_shared/ai/core.ts` | Funções puras: custo, prompt, adapters, ferramentas Gemini, seleção de modelo. |
| `_shared/ai/gateway.ts` | Carrega config e chave (falha fechada), escolhe o modelo, reserva, chama e liquida. |
| `ai-admin` | Painel do super admin (JWT + `is_super_admin()`); ações `get`, `save_config`, `save_key`, `list_models`, `test`, `simulate`, `save_limit`, `delete_limit`, `usage_report`, `reply_latency`. Nunca devolve a chave (só dicas via `ai_platform_key_hints`). |
| Consumidores | Chatbot WhatsApp, `generate-text-content` (Marketing), `generate-image-caption` (Galeria). |

### 12.2 Controle de gasto (reserva → chamada → liquidação)

1. `ai_reserve` (sob `pg_advisory_xact_lock` global) verifica IA ligada, orçamento do mês, bloqueio e limites do salão, e grava linha `reserved` com tokens e custo **máximos estimados** (entrada aproximada + `maxOutputTokens`). Chamadas simultâneas esperam a trava.
2. Só então o Gemini é chamado. Cada turno de ferramenta, teste e simulação também reserva.
3. `ai_settle` liquida uma única vez: sucesso com uso → valor real; sucesso sem uso → mantém o maior valor; recusa 4xx (chave inválida, modelo inexistente, 429) → devolve a reserva; timeout/rede/5xx → mantém a reserva (o Google pode ter cobrado).
4. Erro de banco em qualquer passo bloqueia a chamada (`persistence_failed`). Reserva não liquidada continua contando.
5. Teste e simulação funcionam com a IA desligada, mas contam no orçamento.

> Os limites são **estimativas**: freio, não garantia contratual. Conferir o faturamento real no Google.

### 12.3 Modelo e custo

- **Automático**: `models.list` com a chave; só modelos com `generateContent`, sem preview/experimental/latest/tts/image/embedding/live/áudio; ordena por versão; cache de 24 h (`resolved_model`). Falhou: último resolvido, depois `gemini-3.6-flash`.
- Gemini 3+: `thinkingConfig.thinkingLevel` (padrão LOW), sem `temperature`. Gemini 2.x: `temperature`.
- Ferramentas: `functionDeclarations` com `parametersJsonSchema`, `functionCallingConfig.mode = AUTO`; `functionCall` vira `tool_calls` no formato OpenAI; o turno do modelo é reenviado com as partes originais (preserva `thoughtSignature`).
- Custo em US$/1M tokens, editável no painel; modelo fora da tabela usa o maior preço conhecido. `thoughtsTokenCount` conta como saída; cache pelo preço de cache; `toolUsePromptTokenCount` como entrada.
- **Relatório** `ai_usage_report(from, to, group, salon)`: totais; série por dia/semana/mês (fuso America/Sao_Paulo); por recurso; por modelo; ranking de salões (custo, % do total, erros, bloqueios, custo médio por conversa); mensagens com/sem IA. Lembretes, aniversários, PIX e campanhas são contados do outbox (só enviados).

### 12.4 Ordem de resolução

1. Config central salva → Gemini com chave da plataforma; limites valem.
2. Sem config central (antes do primeiro "Ativar"): chatbot usa a chave antiga do salão; texto/legenda usam `ai_provider_keys` ou `GEMINI_API_KEY`; sem limites, mas registra uso. A RPC `ai_reserve` precisa existir; sem ela toda chamada paga fecha com `persistence_failed`.

---

## 13. Assinatura, pagamentos e comissões

### 13.1 Planos e preços

| Plano | Preço | Libera | Onde está definido |
|---|---|---|---|
| Mensal | R$ 39,90 (3990 centavos) | 1 mês | `_shared/infinitepay/core.ts` (`PLANS`), Checkout, `useSubscription` |
| Anual | R$ 400,00 (40000 centavos) | 12 meses | idem |
| Teste | grátis | 30 dias | `start_salon_trial` |

O valor **nunca vem do navegador** (InfinitePay).

### 13.2 Ciclo de vida da assinatura

1. **Cadastro** → salão criado → `start_salon_trial` → `trial` por 30 dias.
2. **Durante o teste**: `TrialWarningBanner`/`SubscriptionWarningBanner` mostram os dias restantes; urgência quando ≤ 1 dia.
3. **Checkout** (`/checkout` ou Minha Assinatura): escolha do plano e da forma de pagamento.
4. **Pagamento confirmado** por webhook → `status='active'`, `is_trial=false`, `current_period_end` estendido.
5. **Verificação no cliente** (`useSubscription.checkSubscription`): `trial` ativo se `trial_end_date > agora`; `active` ativo se `current_period_end > agora` (ou sem data, fallback ativo). Se vencido e o banco ainda diz `trial`/`active`, relê o registro (evita corrida) e chama `expire_own_subscription` (fallback: update direto) → `expired`.
6. **Bloqueio**: `isBlocked = !isActive && status !== 'none'` → `Paywall` bloqueia o conteúdo e leva ao pagamento. `salons.is_active = false` (super admin) também bloqueia.
7. **Renovação**: InfinitePay não é recorrente — novo link a cada período; pagar antes soma ao fim atual. Mercado Pago renova sozinho (preapproval).
8. **Cancelamento**: InfinitePay = não renovar (acesso até o fim do período); Mercado Pago = preapproval `cancelled`.

### 13.3 InfinitePay (principal)

Recebedor: InfiniteTag `$marco-boggian` (API usa `marco-boggian`), sem chave de API.

1. `infinitepay-checkout` (JWT do dono): valida plano (`monthly`/`annual`), cria `infinitepay_orders` com `order_nsu` gerado no servidor e valor da tabela, chama `POST https://api.infinitepay.io/invoices/public/checkout/links` com item, `redirect_url` (só origens de `APP_PUBLIC_URL` — `safeRedirect`, sem open-redirect), `webhook_url` e dados do cliente; devolve a `url`.
2. Cliente paga (Pix ou cartão até 12x).
3. `infinitepay-webhook` (sem JWT) recebe `order_nsu`, `transaction_nsu`, `invoice_slug`. **O corpo não é prova**: chama `payment_check`, exige `success && paid` e `paid_amount ≥ amount_cents` (`isConfirmedPayment`), pedido existente e ainda `pending`.
4. `confirm_infinitepay_order` (atômica, idempotente) → pedido `paid`, assinatura ativa, `nextPeriodEnd` (soma meses a partir do maior entre agora e o fim atual), registro em `subscription_payments`.
5. Sem os secrets/migration, o botão mostra "Pagamento por InfinitePay ainda não foi ativado pela equipe" e nada é cobrado.

### 13.4 Mercado Pago (mantido)

`mercadopago-webhook` trata `subscription_preapproval`, `payment` e `subscription_authorized_payment`:

1. Busca o recurso na API do MP com `MERCADO_PAGO_ACCESS_TOKEN` (`/preapproval/{id}`, `/v1/payments/{id}`) — o payload do webhook não é usado como verdade.
2. Localiza a assinatura por `mp_preapproval_id` ou `external_reference = salon_id` (filtro `.eq()`, sem interpolação).
3. Mapeia status (`authorized` → `active`, `paused`/`cancelled` → equivalentes); período até `next_payment_date` (ou +1 mês).
4. Pagamento aprovado: grava `subscription_payments` e, se o salão tem `seller_id`, calcula a **comissão** (`calculate_commission`) e cria `seller_commissions`.

> Não há validação de assinatura HMAC (`x-signature`) do Mercado Pago no webhook; a defesa é reconsultar a API. Ver §17.4.

### 13.5 Vendedores e comissões

- Super admin cadastra vendedores (`SellersManagement`): nome, e-mail, WhatsApp, % mensal, % anual, ativo.
- Link de indicação: `/register?seller=<id>`; o salão grava `seller_id`.
- Comissão por pagamento aprovado: mensal (padrão 20%) ou anual (padrão 10%); vendedor inexistente/inativo usa 20%. Status `pending → approved → paid` com notas; view `seller_stats`.

### 13.6 Pix do cliente final (pagamento de atendimento)

Não passa por gateway: o salão informa `pix_key`; o sistema gera BR Code estático (`_shared/pix/brcode.ts`, `payment.ts`) com o valor do agendamento e recebe comprovante (§11.5). A conferência é manual pelo dono.

---

## 14. Push, PWA e e-mail

### 14.1 Web Push (padrão, sem Firebase)

- **Navegador** (`src/lib/webPush.ts`): `pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: VAPID público })` no SW único `/sw.js` (Workbox importa `push-sw.js`). Permissão só em clique. Registro por salão: `register_web_push(slug, endpoint, p256dh, auth)` — mesmo aparelho pode seguir vários salões.
- **Servidor**: triggers → `push_outbox` (idempotente por `dedupe_key`, respeita `push_preferences`) → `send-push-notification` (cron 1 min + chamada imediata coalescida a cada 15 s) → `_shared/push/webpush.ts`: VAPID ES256 (RFC 8292) e payload cifrado aes128gcm (RFC 8291) só com WebCrypto.
- Respostas: 404/410 desativam a inscrição; 429/5xx tentam de novo (1, 2, 4, 8, 16 min); vencido expira (lembrete nunca sai atrasado).
- **Eventos do dono/admin**: novo agendamento (ou aguardando confirmação), cancelamento e remarcação feitos pelo cliente, mensagem em atendimento humano (1 a cada 10 min por conversa), bot pedindo ajuda, comprovante PIX, nova avaliação.
- **Eventos do cliente** (aparelho vinculado pelo token do link): lembrete, confirmação/remarcação/cancelamento feitos pelo salão, pedido de avaliação 1 h após concluir.
- **Campanhas** (Marketing): inscritos do salão que não desligaram promoções, máximo 3 por dia.
- `send-push-fcm` / `send-push` (alias): JWT do dono/admin ou chave do servidor; públicos `owner`, `clients`, `subscribers`; payload só `data`; link só relativo.
- Privacidade: endpoint e chaves nunca legíveis pelo navegador (privilégio por coluna); logs sem endpoint/chave/texto; anônimo só registra/remove o próprio aparelho.
- Migração do FCM: inscrições antigas ficam inativas (`fcm_legacy`); ao abrir o app com permissão concedida, o aparelho descobre seus salões (`push_legacy_salons`) e se reinscreve via Web Push.
- Saúde: `push_platform_status` + `PushHealthCard` (super admin → Salões). Teste: Configurações → Notificações Push → Ativar → "Enviar teste para meu celular". iPhone: só com o app adicionado à Tela de Início (iOS 16.4+).

### 14.2 PWA por salão

- App genérico: manifest do `vite.config.ts` (`id`/`scope` = `/`).
- **App do salão**: em `/s/:slug`, `useSalonHead` troca manifest (`/api/manifest/:slug`), theme-color, título, `apple-touch-icon` e status bar; restaura ao sair.
- `api/manifest/[slug].ts`: `id` = `/s/:slug`, `start_url` = `/s/:slug?source=pwa`, `scope` = `/s/:slug`; nome e cores de `pwa_*` → nome/`primary_color` → padrão (só HEX válido); `pwa_enabled=false` → 404. `/appointment/:token` e `/avaliar/:id` ficam fora do scope.
- `api/icon/[slug].ts`: ícone **SVG** (`any` e `maskable`, safe zone 80%). Logo só se for imagem do Storage público do projeto, baixada sem redirect, ≤ 400 KB, tipo conferido, embutida como data URI; senão, inicial do nome na cor do salão. Sem SSRF. PNG da plataforma fica como fallback (iOS ignora SVG).
- `SalonAppCard`: instalar (`beforeinstallprompt`; passo a passo no iOS) e ativar notificações; estados sem suporte/negado/iOS fora do app/instalado/inscrito; dispensa por salão em `localStorage`.
- Mudança de domínio: sessão, permissão de push, inscrições e PWA instalado são **por origem** — não migram sozinhos.

### 14.3 E-mail (Resend)

Usado nos lembretes de retorno (§10.6): HTML com logo e cor do salão, remetente com o nome do salão, reply-to do salão, respeito ao opt-out.

---

## 15. Super Admin, contrato e treinamento

### 15.1 Super Admin (`/super-admin`, `super-admin-actions`)

Acesso: e-mail na lista fixa (`jefferson22gs@gmail.com`, `admin@syshair.com`) verificado na página e na Edge Function (`auth.getUser` + lista); no banco, `is_super_admin()` usa a mesma lista.

**Abas**

| Aba | Conteúdo |
|---|---|
| **Salões** | Lista de todos os estabelecimentos com assinatura, status, dono, vendedor; detalhes; métricas globais (`get_full_stats`); saúde do push (`PushHealthCard`); ações abaixo. |
| **Vendedores** | `SellersManagement`: CRUD de vendedores, percentuais, comissões (aprovar/pagar), estatísticas. |
| **IA** | `ConfigTab` (chave, modelo, prompt, tom, exemplos, fallback, ligar/desligar, teste e simulação), `LimitsTab` (orçamento e limites por salão), `TrainingTab` (treinamento do comportamento), `UsageTab` (consumo, custo, ranking, latência do atendente). |
| **Contrato** | `ContractSettingsManagement`: dados da contratada (`platform_contract_settings`: razão social, CNPJ, endereço, representante, CPF, e-mail do signatário, foro, cidade, URL, preâmbulo). |

**Ações de `super-admin-actions`**

| Ação | Efeito |
|---|---|
| `block_salon` / `unblock_salon` | `salons.is_active = false/true` |
| `update_salon` | Atualiza dados do salão |
| `delete_salon` | Exclui o salão e dados vinculados (irreversível) |
| `extend_trial` | Estende o teste |
| `mark_paid` / `mark_overdue` / `cancel_subscription` | Ajuste manual da assinatura |
| `send_notification` | Aviso para um salão |
| `broadcast_all` | Comunicado para todos os salões |
| `reset_password`, `update_email`, `force_logout` | Gestão da conta do dono |
| `get_full_stats` | Estatísticas consolidadas (salões, agendamentos, clientes, profissionais, inscrições push) |

### 15.2 Contrato digital (Autentique)

1. Super admin preenche os dados da **contratada** (`platform_contract_settings`).
2. Dono abre **Contrato** (`/admin/contract`), preenche os dados do **contratante** (empresa, CNPJ/CPF, endereço, responsável e e-mail) e o plano (`CONTRACT_PLANS`).
3. `autentique-contract` ação `preview`: renderiza o texto (`_shared/contract/template.ts`, versão `CONTRACT_VERSION`) e devolve texto + hash SHA-256. Bloqueia se a contratada estiver incompleta (`contratada_incomplete`).
4. Ação `create`: grava `saas_contracts` (dados, texto, `content_sha256`, versão, status), gera o PDF (`_shared/contract/pdf.ts`) e calcula o hash, cria o documento no Autentique (GraphQL `createDocument`, sandbox opcional por `AUTENTIQUE_SANDBOX`) com dois signatários: contratada e contratante (ação SIGN); grava `saas_contract_signers` (link curto, `public_id`). Falha de rede → `uncertain`.
5. `autentique-webhook`: valida HMAC (`X-Autentique-Signature` com `AUTENTIQUE_WEBHOOK_SECRET`, `verify.ts`), registra `saas_contract_events` (idempotente por `event_id`) e aplica `saas_contract_apply_event` (visualizou, assinou, recusou → `partially_signed`, `signed`, `rejected`; datas por signatário; arquivo assinado).
6. Ação `sync` (dono ou worker): reconsulta contratos `sent`/`partially_signed`/`uncertain` (`_shared/contract/sync.ts`).

### 15.3 Central de Treinamento

- **Arquitetura** (`src/features/training/`): `TrainingProvider` (iniciar, passo, pausar, concluir, retomar), `TourOverlay` + `dom.ts` (spotlight, espera do alvo `data-tour`, posição, teclado), `HelpButton`/`HelpPanel` (Popover no desktop, Sheet no celular, ajuda contextual por rota via `routeContext.ts`), `search.ts` (busca), `FirstStepsChecklist`, `WelcomeCard`, `useTrainingProgress` (grava em `user_training_progress` só com `user_id = auth.uid()`; sem DELETE; sem service role).
- **Categorias** (ordem pedagógica): Primeiros passos; Agenda e agendamentos; Equipe; Clientes; WhatsApp; Financeiro e relatórios; Vendas e ofertas; Marketing; Assistente com IA; Recursos avançados; Configurações e assinatura; O que o cliente vê.
- **Tours e artigos** (`registry/tours/*`, `registry/articles/*`): visão geral, dashboard, agendamentos, profissionais, serviços, clientes, importar contatos, exportar contatos, pacotes, produtos, cupons, financeiro, analytics, marketing, avaliações, galeria, retornos, multiunidades, recursos avançados, WhatsApp, automações do WhatsApp, fluxo guiado, chatbot, disparador, agendador de status, contrato, assinatura, configurações, treinamento e "o que o cliente vê".
- `npm run training:check` valida alvos dos tours, versões, segurança e busca. Versionamento por item: mudar o conteúdo aumenta `item_version` e reapresenta o tour.

### 15.4 Modo demonstração e treinamento

- `npm run build:demo` gera `dist-demo/` **sem backend**: `src/features/training/demo/mockSupabase.ts` simula o cliente Supabase (tabelas, RPCs, Edge Functions como IA e WhatsApp) com dados fictícios do salão `studio-bella-demo` (`fixtures.ts`, `attendant.ts`, `whatsapp.ts`, `webPushStub.ts`).
- Estado salvo por aba em `sessionStorage` (`af365-demo-db-v1`); "Reiniciar demonstração" apaga. Ações externas mostram "Indisponível na demonstração". `DemoBanner` leva para a contratação.
- Publicar em **projeto Vercel separado**, só os estáticos de `dist-demo/`, sem variáveis nem Functions; `noindex` + CSP; `robots.txt` `Disallow: /`.
- `IS_DEMO` é resolvido em build: no build de produção o código de demo é eliminado.

---

## 16. Edge Functions: catálogo completo

Pasta `supabase/functions/`. Código compartilhado em `_shared/` (`whatsapp/`, `ai/`, `push/`, `pix/`, `infinitepay/`, `insights/`, `contract/`).

| Função | Autenticação | Entrada / ações | Faz | Externo |
|---|---|---|---|---|
| `whatsapp-instances` | `authorizeSalon` | `create`, `connect`, `disconnect`, `delete`, `contacts`, `sync_webhook`, `retry_message`, `set_groups_ignore` | Ciclo de vida da instância Evolution, webhook com segredo, contatos, reenvio | Evolution |
| `evolution-webhook` | segredo por instância | eventos Evolution | Inbox, fila de entrada, votos de enquete, status de entrega, conexão/QR | — |
| `meta-webhook` | token de verificação Meta | eventos Cloud API | Igual ao anterior para a API oficial | — |
| `meta-embedded-signup` | `authorizeSalon` | `config`, troca de `code` | Conecta o número oficial (§11.2) | Graph API |
| `whatsapp-inbound-worker` | `authorizeWorker` | cron + kick | Processa mensagens recebidas, chatbot, fluxo guiado, Insights; envia na mesma invocação | Evolution, Gemini |
| `whatsapp-dispatch` | `authorizeWorker` (`verify_jwt=true`) | cron | Até 10 itens do outbox por execução + consulta ativa de entrega | Evolution |
| `broadcast-queue-worker` | idem | cron | Alias que importa `whatsapp-dispatch` | — |
| `broadcast-messages-v2` | `authorizeSalon` | campanha | `campaignHandler` → `whatsapp_create_campaign` | — |
| `broadcast-messages` | idem | idem | Alias legado do mesmo handler | — |
| `whatsapp-reply` | `authorizeSalon` | `send`, `takeover`, `release`, `sync` | Resposta humana pela Central | Evolution/Meta |
| `whatsapp-status` | `authorizeSalon` | criar/editar/cancelar status | `scheduled_posts` com recorrência | — |
| `whatsapp-chatbot` | `authorizeSalon` | simulador | Simula o fluxo guiado sem persistir | Gemini |
| `process-scheduled-posts` | `authorizeWorker` | cron | `whatsapp_enqueue_due_status` | — |
| `auto-appointment-confirmation` | `authorizeWorker` | — | `whatsapp_enqueue_confirmation` (ponte) | — |
| `auto-birthday-messages` | `authorizeWorker` | cron | `whatsapp_enqueue_birthdays` | — |
| `auto-post-status` | `authorizeWorker` | cron | `whatsapp_bridge_legacy_status` | — |
| `process-notifications` | `authorizeWorker` | cron | `whatsapp_bridge_notifications` + `whatsapp_enqueue_reminders` | — |
| `send-marketing` | `authorizeSalon`/`authorizeWorker` | campanha | Notificações de marketing para clientes | — |
| `insights-reports` | worker (cron) ou `authorizeSalon` | `register_phone`, `remove_phone`, `preview`, `send_test` | Relatórios/alertas/verificação do dono | — |
| `process-return-alerts` | worker ou `authorizeSalon` (manual) | cron / `{id, salon_id}` | Lembretes de retorno multicanal | Resend |
| `ai-admin` | JWT + `is_super_admin()` | `get`, `save_config`, `save_key`, `list_models`, `test`, `simulate`, `save_limit`, `delete_limit`, `usage_report`, `reply_latency` | Painel da IA central | Gemini |
| `generate-text-content` | `authorizeSalon` | prompt de marketing | Texto via gateway de IA | Gemini |
| `generate-image-caption` | `authorizeSalon` | imagem | Legenda via gateway | Gemini |
| `infinitepay-checkout` | JWT do dono | `plan`, `redirect_url` | Cria pedido e link | InfinitePay |
| `infinitepay-webhook` | nenhuma (revalida no `payment_check`) | aviso de pagamento | Confirma pedido atomicamente | InfinitePay |
| `mercadopago-webhook` | nenhuma (reconsulta a API) | eventos MP | Assinatura, pagamentos, comissões | Mercado Pago |
| `autentique-contract` | JWT do dono / worker | `preview`, `create`, `sync` | Contrato | Autentique |
| `autentique-webhook` | HMAC | eventos | Atualiza assinaturas do contrato | — |
| `send-push-notification` | `authorizeWorker` | cron + kick | Worker do `push_outbox` | Push services |
| `send-push-fcm`, `send-push` | JWT dono/admin ou chave do servidor | `audience`, mensagem | Envio escopado por salão | Push services |
| `super-admin-actions` | JWT + e-mail super admin | ações §15.1 | Administração da plataforma | — |

---

## 17. Testes, deploy, operação e riscos

### 17.1 Testes

`npm test` roda `node --test` em todos os `tests/whatsapp/*.test.cjs` e `tests/rebrand/*.test.cjs` — **offline**, com transporte e banco simulados; nenhum teste envia mensagem real.

| Arquivo | Casos | Cobre |
|---|---|---|
| `whatsapp/guided.test.cjs` | 22 | Fluxo guiado completo, menus, voltar, confirmação |
| `whatsapp/insights.test.cjs` | 13 | Períodos, virada de mês/ano, bissexto, fusos, base zero, previsto vs recebido, alertas, comandos |
| `whatsapp/premium.test.cjs` | 11 | Status honesto, enquete, confirmação automática |
| `whatsapp/central.test.cjs` | 10 | Inbox, respostas, takeover |
| `whatsapp/meta.test.cjs` | 9 | API oficial (webhook, signup, janela de 24 h) |
| `whatsapp/chatbot-changes.test.cjs` | 7 | Cancelar/remarcar pelo bot |
| `whatsapp/insights-delivery.test.cjs` | 6 | Worker repetido, desligado, número não verificado, sem instância, isolamento entre salões |
| `whatsapp/security.test.cjs` | 6 | Autorização, segredos, tenant |
| `whatsapp/chatbot-tools.test.cjs` | 5 | Ferramentas da IA |
| `whatsapp/schedule.test.cjs` | 5 | Agenda de status, fuso, recorrência |
| `whatsapp/contacts.test.cjs` | 4 | Parse VCF/CSV e telefone |
| `rebrand/ai.test.cjs` | 20 | Custo, prompt, adapters, seleção de modelo |
| `rebrand/latency.test.cjs` | 18 | Kick, envio imediato, ordem por conversa |
| `rebrand/atendente.test.cjs` | 14 | Atendente WhatsApp (reserva, PIX) |
| `rebrand/pwa.test.cjs` | 13 | Manifest e ícone por salão |
| `rebrand/push-full.test.cjs` | 10 | Web Push ponta a ponta |
| `rebrand/rebrand.test.cjs` | 9 | Marca, nomes legados |
| `rebrand/contract.test.cjs` | 8 | Template e hash do contrato |
| `rebrand/returns.test.cjs` | 6 | Retornos e e-mail |
| `rebrand/layout.test.cjs` | 5 | Menu, busca, título |
| `rebrand/attendant.test.cjs` | 4 | Atendente |
| `rebrand/demo.test.cjs` | 3 | Isolamento da demo |
| `rebrand/pix-proof.test.cjs` | — | Comprovante PIX |

Ensaios SQL (rodar com `BEGIN; \i arquivo; ROLLBACK;`): `tests/rebrand/ai-reserve.sql` (inclui concorrência), `infinitepay-atomic.sql`, `latency.sql`, `premium.sql`, `push-full.sql`, `tests/whatsapp/database-fixture.sql`.

### 17.2 Deploy

> Nenhum passo abaixo deve ser executado sem aprovação. Sempre em produção: backup antes de migration, uma função por vez, validar.

1. **Frontend (Vercel)**: push no branch de produção ou `vercel`; build `npm run build`; conferir variáveis `VITE_*` e `SUPABASE_URL`/`SUPABASE_ANON_KEY` (Functions). Rollback: *Instant Rollback* do Vercel.
2. **Migrations**: `supabase/migrations/` aplicadas em ordem (`supabase db push` ou SQL Editor), primeiro em staging se houver. Migrations recentes são idempotentes e têm rollback comentado.
3. **Edge Functions**: deploy próprio, independente do Vercel: `supabase functions deploy <nome> --project-ref ocbwsaydgkiseeardjga` (`--no-verify-jwt` para webhooks e funções que validam internamente). Guardar o hash da versão anterior.
4. **Secrets**: Supabase → Edge Functions → Secrets (§4.3). Vault para o cron.
5. **Após deploy do WhatsApp**: abrir a tela WhatsApp de cada salão (ou `sync_webhook`) para registrar o webhook autenticado; testar com número de teste (conectar, mensagem para si, campanha de 1 contato, status, chatbot).
6. **Auth**: incluir domínios em *Redirect URLs* do Supabase.
7. `deploy.sh` na raiz é **legado** e aponta para outro projeto Supabase (`jfjbpjnnfnuiezchhust`); não usar.

### 17.3 Operação e diagnóstico

| Sintoma | Onde olhar |
|---|---|
| Mensagem de um cliente não saiu | `whatsapp_outbox` por `recipient_phone`: `status`, `error_code`, `attempts` |
| Campanha parada | `error_code = 'disconnected'` → reconectar |
| Chatbot mudo | `chatbot_settings.enabled`, `whatsapp_conversation_state.human_takeover`, `whatsapp_webhook_events.status`/`error_code` |
| Webhook 401 | Segredo divergente → `sync_webhook` ou reconectar |
| Lembrete não saiu | `whatsapp_automation_settings.reminders_enabled`; `appointment_changed` é esperado após alteração |
| Reserva pelo bot falhou | `whatsapp_webhook_events.error_code = booking_rpc_*` |
| Push não chega | `push_platform_status`, `push_outbox`, segredos VAPID (`vapid_rejected` = chave pública do código diferente da privada) |
| Pagamento InfinitePay não liberou | `infinitepay_orders` (`status`), `subscription_payments`, logs de `infinitepay-webhook` |
| Custo de IA | Super admin → IA → Consumo; `ai_usage` |
| Latência do atendente | `whatsapp_reply_latency_v2(now()-interval '7 days', now())` |
| Crons | `select * from cron.job` / `cron.job_run_details` |

### 17.4 Riscos, pendências e legado

**Segurança (prioridade alta)**

| Item | Detalhe | Ação recomendada |
|---|---|---|
| Chave **service_role** em texto | `check-broadcasts.cjs:5` e `check-broadcasts.js:5` (JWT `service_role`, validade até 2035) | Rotacionar a chave no Supabase (migrar para `sb_secret_*`) e apagar os arquivos. Ela dá acesso total ao banco, ignorando RLS. |
| Chave anon em arquivos | `public/sw-push.js:5`, `verify-backend.mjs:9`, `verify-backend.ts:9`, `BACKEND_VERIFICATION.md:162`, `DEPLOY_INSTRUCTIONS.md:24` | Anon é pública por natureza, mas remover dos arquivos soltos; `sw-push.js` é legado. |
| Chave antiga da Evolution | Exposta em arquivos antigos do repositório (`docs/WHATSAPP_AUTOMATION.md`, passo 1) | Confirmar que foi rotacionada. |
| Super admin por e-mail fixo | `is_super_admin()`, `SuperAdmin.tsx:99`, `super-admin-actions` | Migrar para a tabela `super_admins`/claim; e-mail legado `admin@syshair.com` ainda tem acesso total. |
| Webhook Mercado Pago sem HMAC | Defesa só por reconsulta à API | Validar `x-signature`. |
| `/admin/*` só exige login | Isolamento depende 100% da RLS | Manter auditoria de RLS a cada migration. |
| Dados pessoais no histórico git | `vcards_20260131_134801.vcf` (2.131 contatos) em commits antigos (`docs/DEPLOY_AGENDA_FACIL_365.md`) | Reescrever histórico antes de qualquer push. |
| `supabase/pending/` | Docs citam migrations "pendentes" (RLS de assinatura, InfinitePay); hoje estão em `migrations/` | Conferir em produção quais foram aplicadas (`supabase_migrations.schema_migrations`). |

**Legado e duplicação**

- ~150 arquivos `.md`/`.sql`/`.txt` de sessões antigas na raiz (`CORRECAO_*`, `DIAGNOSTICO_*`, `EXECUTAR_*`, `FIX_*`, `RESUMO_*`...). Vários contradizem o estado atual; esta documentação e `docs/` prevalecem.
- Migrations conflitantes/sobrepostas: `20260219_fix_appointments_rls` (v1, v2, v3, final), `20260223_admin_notifications_system` e `_fixed`, `20260218_fix_missing_columns` e `_v2`, `fix_service_packages_simple` e `_structure`, dois `push-outbox-worker`, crons legados (`check-stalled-broadcasts`, `cleanup-old-queue`, `auto-post-status-hourly`).
- Tabelas/fluxos legados ainda ligados por pontes: `broadcast_queue`, `whatsapp_config`, `whatsapp_logs`, `chatbot_conversations`, `notifications`, `status_post_history`, `ai_provider_keys`, `salon_ai_configs`, FCM/Firebase.
- Componentes duplicados no front (§10.5) e três fluxos de agendamento público (`PublicSalon`, `BookingFlow`, `PublicBookingAdvanced`) com regras parecidas; o cálculo de horários do cliente (`useSalon`) difere do servidor (não considera almoço nem `working_hours` por dia) — a validação final é do trigger.
- `README.md` desatualizado (nome SysHair, caminhos e skills antigos).
- `subscriptions.plan_name` grava `SysHair Premium` (traduzido só na tela).
- Insights: em produção ainda não havia agendamentos `completed` nem `payments` na data do documento de Insights — relatórios mostram faturamento zero até os salões darem baixa.
- Limitações reais do WhatsApp não oficial: enquetes/botões dependem do aparelho; entrega depende do ack da Evolution; Evolution compartilha a VM com outro projeto.

---

*Fim do documento. Ao alterar o sistema, atualize a seção correspondente e a data no topo.*
