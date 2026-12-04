import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Car, PawPrint } from "lucide-react";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { supabase } from "@/integrations/supabase/client";
import { callRpc, isMissingRpc } from "@/lib/rpcFallback";

type Kind = "pets" | "veiculos";
const KINDS: { kind: Kind; label: string; hint: string; icon: typeof PawPrint }[] = [
  { kind: "pets", label: "Animais dos tutores", hint: "Cadastro administrativo de animais ligados ao tutor. Sem prontuário veterinário.", icon: PawPrint },
  { kind: "veiculos", label: "Veículos dos proprietários", hint: "Modelo e placa ligados ao proprietário, com placa conferida no servidor.", icon: Car },
];

/** Ativação por salão dos cadastros vinculados. Começa desligada; o banco recusa uso sem ativação. */
export function AssetModuleSettings({ salonId }: { salonId: string }) {
  const qc = useQueryClient();
  const q = useQuery({
    queryKey: ["crm-asset-modules", salonId],
    queryFn: async () => {
      const out: Partial<Record<Kind, boolean>> = {};
      for (const { kind } of KINDS) {
        const r = await callRpc<boolean>(supabase, "set_crm_asset_module", { p_salon: salonId, p_kind: kind, p_enabled: null });
        if (isMissingRpc(r.error)) return null;
        if (r.error) throw new Error(r.error.message ?? "");
        out[kind] = !!r.data;
      }
      return out as Record<Kind, boolean>;
    },
  });
  const save = useMutation({
    mutationFn: async ({ kind, enabled }: { kind: Kind; enabled: boolean }) => {
      const r = await callRpc<boolean>(supabase, "set_crm_asset_module", { p_salon: salonId, p_kind: kind, p_enabled: enabled });
      if (r.error) throw new Error(r.error.message ?? "");
      return r.data;
    },
    onSuccess: (_d, v) => {
      toast.success(v.enabled ? "Cadastro ativado." : "Cadastro desativado.");
      void qc.invalidateQueries({ queryKey: ["crm-asset-modules", salonId] });
      void qc.invalidateQueries({ queryKey: ["crm-assets", salonId] });
    },
    onError: () => toast.error("Não foi possível alterar o cadastro. Verifique sua permissão."),
  });
  if (q.data === null) return null;
  return (
    <section aria-labelledby="crm-asset-settings-title" className="space-y-3 rounded-xl border p-4" data-tour="crm-asset-settings">
      <div>
        <h3 id="crm-asset-settings-title" className="font-semibold">Cadastros vinculados</h3>
        <p className="text-sm text-muted-foreground">Ative só o que faz parte da operação do estabelecimento.</p>
      </div>
      {q.isLoading ? <p role="status" className="text-sm text-muted-foreground">Carregando…</p>
      : q.isError ? <p className="text-sm text-destructive">Não foi possível carregar a configuração.</p>
      : KINDS.map(({ kind, label, hint, icon: Icon }) => (
        <div key={kind} className="flex items-start justify-between gap-4">
          <div className="space-y-1">
            <Label htmlFor={`asset-${kind}`} className="flex items-center gap-2"><Icon className="h-4 w-4" aria-hidden />{label}</Label>
            <p className="text-sm text-muted-foreground">{hint}</p>
          </div>
          <Switch id={`asset-${kind}`} checked={!!q.data?.[kind]} disabled={save.isPending} onCheckedChange={(enabled) => save.mutate({ kind, enabled })} />
        </div>
      ))}
    </section>
  );
}
