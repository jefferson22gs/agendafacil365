// Somente demo/treinamento. Nenhum transporte ou cliente de produção.
import { SALON_ID, type DemoDb } from './fixtures';
import { SEGMENT_BY_KEY, termsFor } from '../../segments/catalog';
import { activeModules, type TenantProfile } from '../../segments/resolve';
import { seedInventoryDemo } from './inventory';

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

/** Indicadores do painel por segmento (mesmo formato de dash_segment_metrics). */
export function dashboardDemoRpc(db: DemoDb, name: string, args: Record<string, unknown>) {
  if (name === 'set_service_segment') {
    const s = (db.services ?? []).find((x) => x.id === args.p_service && x.salon_id === SALON_ID);
    if (!s) return { data: null, error: { message: 'service_not_found' } };
    s.segment_key = args.p_segment ?? null; return { data: true, error: null };
  }
  if (name !== 'dash_segment_metrics') return null;
  if (args.p_salon !== SALON_ID) return { data: null, error: { message: 'forbidden' } };
  const row = (db.tenant_settings ?? [])[0];
  const profile: TenantProfile = row
    ? { primarySegment: row.primary_segment as string | null, secondarySegments: (row.secondary_segments as string[]) ?? [], moduleOverrides: (row.module_overrides as TenantProfile['moduleOverrides']) ?? [] }
    : { primarySegment: null, secondarySegments: [], moduleOverrides: [{ key: 'estoque', enabled: true, grantedByPlatform: true }] };
  const segs = [profile.primarySegment, ...profile.secondarySegments].filter(Boolean) as string[];
  const ctx = typeof args.p_context === 'string' && segs.includes(args.p_context) ? args.p_context : 'all';
  const active = activeModules(profile);
  const ctxMods = ctx === 'all' ? null : new Set(SEGMENT_BY_KEY[ctx].modules);
  const on = (k: string) => active.has(k) && (!ctxMods || ctxMods.has(k));
  const d = new Date(), today = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const appts = (db.appointments ?? []).filter((a) => a.salon_id === SALON_ID);
  const out: { key: string; value: number; href: string; money?: boolean }[] = [
    { key: 'appointments_today', value: appts.filter((a) => a.date === today && ['pending', 'confirmed', 'completed'].includes(String(a.status))).length, href: '/admin/appointments' },
    { key: 'appointments_pending', value: appts.filter((a) => String(a.date) >= today && a.status === 'pending').length, href: '/admin/appointments' },
  ];
  if (on('ordens_servico')) {
    const wo = db.work_orders ?? [];
    out.push({ key: 'work_orders_open', value: wo.filter((w) => ['open', 'in_progress', 'waiting_parts', 'waiting_client'].includes(String(w.status))).length, href: '/admin/work-orders' },
      { key: 'work_orders_ready', value: wo.filter((w) => w.status === 'ready').length, href: '/admin/work-orders' });
  }
  if (on('orcamentos')) out.push({ key: 'quotes_waiting', value: (db.quotes ?? []).filter((q) => q.status === 'sent').length, href: '/admin/quotes' });
  if (on('turmas')) {
    const s = (db.group_sessions ?? []).filter((g) => g.session_date === today && g.status === 'scheduled');
    const taken = (id: unknown) => (db.group_enrollments ?? []).filter((e) => e.session_id === id && e.status !== 'cancelled').length;
    out.push({ key: 'classes_today', value: s.length, href: '/admin/groups' }, { key: 'class_spots', value: s.reduce((t, g) => t + Number(g.capacity) - taken(g.id), 0), href: '/admin/groups' });
  }
  if (on('estoque')) seedInventoryDemo(db);
  if (on('estoque')) out.push({ key: 'stock_low', value: (db.products ?? []).filter((p) => p.salon_id === SALON_ID && Number(p.min_stock ?? 0) > 0 && Number(p.stock ?? 0) <= Number(p.min_stock)).length, href: '/admin/inventory' });
  return { data: { context: ctx, metrics: out }, error: null };
}
