// Regras puras: dado o que o banco diz sobre o tenant, quais módulos valem e quais rotas do painel aparecem.
// Testado em tests/segments/segments.test.cjs. O banco revalida (tenant_has_module) — o menu só reflete.
import { CORE_MODULES, MODULES, MODULE_BY_KEY, isUsable, withDependencies } from "./modules";
import { SEGMENT_BY_KEY, type Segment } from "./catalog";

export interface TenantProfile {
  /** null = salão criado antes do multissegmento: experiência atual intacta (todos os módulos disponíveis). */
  primarySegment: string | null;
  secondarySegments: string[];
  /** Linhas de tenant_modules: enabled=false desliga mesmo que o segmento sugira. */
  moduleOverrides: { key: string; enabled: boolean; grantedByPlatform?: boolean }[];
}

export const LEGACY_PROFILE: TenantProfile = { primarySegment: null, secondarySegments: [], moduleOverrides: [] };

/** Módulos sugeridos pelos segmentos (sem overrides). */
export function suggestedModules(segmentKeys: string[]): string[] {
  const keys = segmentKeys.flatMap((k) => SEGMENT_BY_KEY[k]?.modules ?? []);
  return withDependencies([...new Set(keys)]);
}

/** Módulos efetivamente ativos e utilizáveis. */
export function activeModules(p: TenantProfile): Set<string> {
  // Opt-in: só com liberação da plataforma (mesma regra do banco).
  const granted = new Set(p.moduleOverrides.filter((o) => o.enabled && o.grantedByPlatform).map((o) => o.key));
  const optInOk = (k: string) => !MODULE_BY_KEY[k]?.optIn || granted.has(k);
  if (!p.primarySegment) {
    // Legado: tudo o que existe hoje, como sempre foi; desligamentos explícitos continuam valendo, e desligar um módulo
    // derruba quem depende dele (ex.: sem orçamentos, sem ordens de serviço) — mesma regra dos salões com segmento.
    const off = new Set(p.moduleOverrides.filter((o) => !o.enabled).map((o) => o.key));
    const on = new Set(MODULES.filter((m) => isUsable(m.key) && optInOk(m.key) && (m.core || !off.has(m.key))).map((m) => m.key));
    let changed = true;
    while (changed) {
      changed = false;
      for (const k of [...on]) if (MODULE_BY_KEY[k].requires.some((r) => !on.has(r))) { on.delete(k); changed = true; }
    }
    return on;
  }
  const on = new Set(suggestedModules([p.primarySegment, ...p.secondarySegments]).filter(optInOk));
  for (const o of p.moduleOverrides) {
    if (!MODULE_BY_KEY[o.key] || MODULE_BY_KEY[o.key].core) continue;
    if (o.enabled && optInOk(o.key)) withDependencies([o.key]).forEach((k) => on.add(k));
    else on.delete(o.key);
  }
  // Dependência desligada derruba quem depende dela.
  let changed = true;
  while (changed) {
    changed = false;
    for (const k of [...on]) if (MODULE_BY_KEY[k].requires.some((r) => !on.has(r))) { on.delete(k); changed = true; }
  }
  if ([p.primarySegment, ...p.secondarySegments].some(k => SEGMENT_BY_KEY[k]?.regulated)) {
    PROMO_MODULES.forEach(k => on.delete(k));
  }
  CORE_MODULES.forEach((k) => on.add(k));
  return new Set([...on].filter(isUsable));
}

/** Rota do painel liberada? Rotas que nenhum módulo declara (ex.: /admin/training/:id) seguem o prefixo. */
export function pathAllowed(path: string, active: Set<string>): boolean {
  const clean = path.replace(/\/+$/, "") || "/admin";
  const owners = MODULES.filter((m) => m.paths.some((p) => clean === p || (p !== "/admin" && clean.startsWith(`${p}/`))));
  return owners.length === 0 || owners.some((m) => active.has(m.key));
}

/** Segmento regulado (saúde): recursos de promoção ficam desligados por padrão. */
export const PROMO_MODULES = ["cupons", "fidelidade", "marketing", "galeria"];
export function defaultOverrides(segment: Segment): { key: string; enabled: boolean }[] {
  return segment.regulated ? PROMO_MODULES.filter((k) => segment.modules.includes(k)).map((key) => ({ key, enabled: false })) : [];
}
