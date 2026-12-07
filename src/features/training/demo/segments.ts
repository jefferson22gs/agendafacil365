// Somente demo/treinamento. Nenhum transporte ou cliente de produção.
import { SALON_ID, type DemoDb } from './fixtures';
import { SEGMENT_BY_KEY, termsFor } from '../../segments/catalog';
import { activeModules, type TenantProfile } from '../../segments/resolve';

export function segmentDemoRpc(db: DemoDb, name: string, args: Record<string, unknown>) {
  if (!['get_tenant_profile', 'save_onboarding_progress', 'provision_tenant'].includes(name)) return null;
  if (args.p_salon !== SALON_ID) return { data: null, error: { code: '42501' } };
  const rows = db.tenant_settings ??= [];
  // Na demonstração, os módulos opt-in (estoque) aparecem como se a plataforma já tivesse liberado.
  const DEMO_GRANTS = [{ key: 'estoque', enabled: true, grantedByPlatform: true }];
  const row = rows[0] ?? { primary_segment: null, secondary_segments: [], module_overrides: DEMO_GRANTS, operational_profile: {}, onboarding_step: 0, onboarding_completed: false };
  if (!rows.length) rows.push(row);
  const view = () => {
    const profile: TenantProfile = { primarySegment: row.primary_segment as string | null, secondarySegments: row.secondary_segments as string[], moduleOverrides: row.module_overrides as TenantProfile['moduleOverrides'] };
    return { ...row, active_modules: [...activeModules(profile)], terminology: termsFor(profile.primarySegment) };
  };
  if (name === 'get_tenant_profile') return { data: view(), error: null };
  if (name === 'save_onboarding_progress') {
    row.onboarding_step = Number(args.p_step);
    row.operational_profile = { ...row.operational_profile as object, ...args.p_profile as object };
    if (args.p_completed) row.onboarding_completed = true;
    return { data: true, error: null };
  }
  const segment = SEGMENT_BY_KEY[String(args.p_primary)];
  if (!segment) return { data: null, error: { code: 'invalid_segment' } };
  if (row.provision_key === args.p_request_key) return { data: { status: 'duplicate', services_created: 0 }, error: null };
  let created = 0;
  if (!row.provision_key && args.p_create_services) for (const s of segment.starterServices) {
    const services = db.services ??= [];
    if (services.some(x => x.salon_id === SALON_ID && String(x.name).toLowerCase() === s.name.toLowerCase())) continue;
    services.push({ id: crypto.randomUUID(), salon_id: SALON_ID, name: s.name, price: 0, is_active: false, duration_minutes: s.duration, icon: s.icon ?? null });
    created++;
  }
  Object.assign(row, { primary_segment: segment.key, secondary_segments: args.p_secondary, module_overrides: [...DEMO_GRANTS, ...((args.p_overrides as TenantProfile['moduleOverrides']) ?? []).filter((o) => !DEMO_GRANTS.some((g) => g.key === o.key))], operational_profile: args.p_profile, provision_key: args.p_request_key });
  return { data: { status: 'provisioned', services_created: created }, error: null };
}
