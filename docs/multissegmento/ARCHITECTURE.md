# ARCHITECTURE — camada multissegmento

Complementa `DOCUMENTACAO_SISTEMA_COMPLETA.md` (sistema anterior). Só o que foi adicionado na branch `feat/multissegmento`.

## Princípio
Regras no banco; front reflete. Tudo que decide acesso ou disponibilidade é RPC `SECURITY DEFINER` com checagem de tenant, ou trigger. Salão sem segmento (`tenant_settings.primary_segment` nulo) = modo legado, comportamento idêntico ao de hoje.

## Segmentos e módulos
| Peça | Onde |
|---|---|
| Catálogo (fonte única) | `src/features/segments/catalog.ts` (25 segmentos, 7 famílias, terminologia, perguntas, serviços sugeridos sem preço) e `modules.ts` (módulos, dependências, `status`: available/beta/planned/restricted) |
| Seed do banco | `scripts/gen-segment-seed.cjs` gera `20261202000300_multisegment_seed.sql`; teste garante que está em dia |
| Regra de módulos ativos | `resolve.ts` (TS) = `tenant_active_modules()` (SQL); paridade testada nos 25 segmentos |
| Perfil do tenant | `tenant_settings`, `tenant_segments`, `tenant_modules`, `feature_flags`; RPCs `get_tenant_profile`, `provision_tenant` (transacional, idempotente, trava por salão), `save_onboarding_progress`, `set_tenant_module` |
| Trava de escrita | políticas RESTRICTIVE `module_guard_*` com `tenant_has_module` em tabelas de módulos opcionais |
| Menu | `adminNav.ts` (`navForModules`, `navWithTerms`) + `AdminLayout` (rota desligada mostra `ModuleDisabled`) |
| Onboarding | `/admin/onboarding` → `SegmentOnboarding.tsx` |
| Super admin | `is_super_admin()` lê `super_admins` (user_id, revoked_at) |

## Motor de agenda (cadeia de funções)
```
get_available_time_slots (público, mesmo contrato de antes)
 └ filter_slots_by_groups ─ filter_slots_by_blocks ─ filter_slots_by_resource ─ get_available_time_slots_base (grade de expediente/almoço/conflitos)
get_available_slots_multi (vários serviços, duração somada)
 └ filter_slots_by_groups ─ filter_slots_by_blocks ─ multi_slots_with_resources ─ get_available_slots_multi_base
```
Gravação: `book_public_appointment` (vários serviços, idempotente, preço do servidor) e o INSERT antigo; ambos passam pelos triggers:
`whatsapp_validate_appointment` (trava salão+dia, conflito, grade para anônimo/bot) → `appointments_check_blocks` (slot_blocked) → `appointments_check_groups` (slot_group_session) → `appointments_allocate_resource` / `appointment_items_allocate` (recursos). Remarcação: `reschedule_appointment_by_token` + `reschedule_slots_by_token`.

| Tabela nova | Uso |
|---|---|
| `appointment_items` | serviços de um agendamento |
| `resources`, `service_resources`, `resource_bookings` | salas/equipamentos com capacidade e higienização |
| `schedule_blocks` | feriados, férias, folgas, manutenção |
| `group_series`, `group_sessions`, `group_enrollments` | turmas semanais com vagas |

## Front
Telas novas: `/admin/onboarding`, `/admin/resources`, `/admin/blocks`, `/admin/groups`. Adaptadores: `src/features/agenda/availability.ts`, `multiBooking.ts` (caem no comportamento antigo se a RPC não existir). Demo: `src/features/training/demo/{segments,groups}.ts`.

## Testes
`tests/db/harness.cjs` (PGlite com papéis anon/authenticated/service_role e `auth.uid()`), `tests/segments/load-ts.cjs` (carrega TS puro), `tests/e2e/segments/*` (Playwright na demo, desktop + celular).
