import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Users } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { supabase } from "@/integrations/supabase/client";
import { callRpc, isMissingRpc } from "@/lib/rpcFallback";

/** Funções da equipe (migration 20261202003400). Só dono/administrador. Nenhuma função dá acesso a registros clínicos. */
const ROLES: Record<string, { label: string; can: string }> = {
  manager: { label: "Gestor", can: "agenda, clientes, contas, estoque, matrículas, ordens e relatórios" },
  receptionist: { label: "Recepção", can: "agenda, clientes e matrículas" },
  finance: { label: "Financeiro", can: "contas e caixa, relatórios" },
  stock: { label: "Estoquista", can: "estoque e compras" },
  attendant: { label: "Atendente", can: "agenda" },
};
const ERRORS: Record<string, string> = { forbidden: "Somente o dono e administradores definem funções.", cannot_change_self: "Você não pode mudar a própria função.", not_staff: "Só profissionais da equipe recebem função." };
const errorText = (m = "") => ERRORS[Object.keys(ERRORS).find((k) => m.includes(k)) ?? ""] ?? "Não foi possível concluir. Tente de novo.";

export function StaffRolesCard({ salonId }: { salonId: string }) {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["staff-list", salonId], queryFn: async () => {
    const r = await callRpc<{ user_id: string; base_role: string; name: string; role: string | null }[]>(supabase, "staff_list", { p_salon: salonId });
    if (isMissingRpc(r.error) || r.error?.message?.includes("forbidden")) return null;
    if (r.error) throw new Error(r.error.message ?? "");
    return r.data ?? [];
  } });
  const set = useMutation({ mutationFn: async (v: { user: string; role: string | null }) => {
      const r = await callRpc(supabase, "staff_set_role", { p_salon: salonId, p_user: v.user, p_role: v.role });
      if (r.error) throw new Error(r.error.message ?? "");
    },
    onSuccess: () => { toast.success("Função atualizada."); void qc.invalidateQueries({ queryKey: ["staff-list", salonId] }); }, onError: (e: Error) => toast.error(errorText(e.message)) });
  const staff = (q.data ?? []).filter((m) => m.base_role === "professional");
  if (!q.data) return null;
  return (
    <Card data-testid="staff-roles"><CardHeader className="pb-2"><CardTitle className="flex items-center gap-2 text-base"><Users aria-hidden className="h-4 w-4" />Funções da equipe</CardTitle></CardHeader>
      <CardContent className="space-y-3 text-sm">
        <p className="text-muted-foreground">Sem função, o profissional vê a agenda dele como hoje. A função libera telas administrativas; nenhuma dá acesso a prontuários.</p>
        {!staff.length ? <p className="text-muted-foreground">Nenhum profissional com acesso ao painel ainda.</p>
          : <ul className="divide-y rounded-lg border" aria-label="Equipe">{staff.map((m) => (
              <li key={m.user_id} className="flex flex-wrap items-center justify-between gap-2 p-3">
                <span><span className="font-medium">{m.name}</span>{m.role && <span className="block text-xs text-muted-foreground">Pode: {ROLES[m.role]?.can}</span>}</span>
                <select aria-label={`Função de ${m.name}`} className="h-10 rounded-md border bg-background px-3" value={m.role ?? ""} disabled={set.isPending}
                  onChange={(e) => set.mutate({ user: m.user_id, role: e.target.value || null })}>
                  <option value="">Sem função</option>{Object.entries(ROLES).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}</select>
              </li>))}</ul>}
      </CardContent></Card>
  );
}
