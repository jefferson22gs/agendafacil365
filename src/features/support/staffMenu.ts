// Menu da equipe com função (migration 20261202003400). Regra pura, testada em tests/segments/staff-menu.test.cjs.
// Dono e administrador: menu inteiro (null = sem restrição). Profissional: só as telas da própria função.
// É só navegação: cada RPC/tabela revalida no servidor (tenant_can).
export const PERM_PATHS: Record<string, string[]> = {
  "finance.manage": ["/admin/finance", "/admin/financial"],
  "stock.manage": ["/admin/inventory"],
  "memberships.manage": ["/admin/memberships", "/admin/groups"],
  "work_orders.manage": ["/admin/work-orders", "/admin/quotes"],
  "schedule.manage": ["/admin/appointments", "/admin/reception", "/admin/waitlist", "/admin/tabs"],
  "clients.manage": ["/admin/clients", "/admin/crm"],
  "reports.read": ["/admin/analytics"],
};

/** Caminhos liberados para quem não é gestor; null = sem restrição (dono/administrador). */
export function staffAllowedPaths(isManager: boolean, perms: string[]): Set<string> | null {
  if (isManager) return null;
  const paths = new Set<string>(["/admin"]);
  for (const p of perms) for (const path of PERM_PATHS[p] ?? []) paths.add(path);
  return paths;
}

export function staffPathAllowed(allowedPaths: Set<string> | null, path: string): boolean {
  if (!allowedPaths) return true;
  const clean = path.replace(/\/+$/, "") || "/admin";
  return [...allowedPaths].some((p) => clean === p || (p !== "/admin" && clean.startsWith(`${p}/`)));
}
