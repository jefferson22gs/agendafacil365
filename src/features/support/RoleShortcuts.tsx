import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { Boxes, IdCard, Wallet, Wrench } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { callRpc, isMissingRpc } from "@/lib/rpcFallback";
import { useTenantProfile } from "@/features/segments/useTenantProfile";

/** Atalhos da área do profissional para as telas que a função dele libera (migration 20261202003400).
 *  O servidor decide o acesso (tenant_can); aqui só aparecem as telas da função E do módulo ativo da empresa. */
const SHORTCUTS = [
  { perm: "finance.manage", module: "financeiro_completo", to: "/admin/finance", label: "Contas e caixa", icon: Wallet },
  { perm: "stock.manage", module: "estoque", to: "/admin/inventory", label: "Estoque", icon: Boxes },
  { perm: "memberships.manage", module: "matriculas", to: "/admin/memberships", label: "Matrículas", icon: IdCard },
  { perm: "work_orders.manage", module: "ordens_servico", to: "/admin/work-orders", label: "Ordens de serviço", icon: Wrench },
] as const;

export function RoleShortcuts({ salonId }: { salonId: string }) {
  const tenant = useTenantProfile(salonId);
  const q = useQuery({ queryKey: ["my-permissions", salonId], queryFn: async () => {
    const r = await callRpc<string[]>(supabase, "my_permissions", { p_salon: salonId });
    return isMissingRpc(r.error) || r.error ? [] : (r.data ?? []);
  } });
  const list = SHORTCUTS.filter((s) => q.data?.includes(s.perm) && tenant.modules.has(s.module));
  if (!list.length) return null;
  return (
    <nav aria-label="Funções liberadas" className="flex flex-wrap gap-2" data-testid="role-shortcuts">
      {list.map((s) => (
        <Link key={s.to} to={s.to} className="inline-flex min-h-11 items-center gap-2 rounded-lg border bg-card px-3 text-sm font-medium hover:border-primary/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
          <s.icon aria-hidden className="h-4 w-4 text-primary" />{s.label}
        </Link>))}
    </nav>
  );
}
