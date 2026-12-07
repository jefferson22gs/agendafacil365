import { useQuery } from "@tanstack/react-query";
import { Label } from "@/components/ui/label";
import { supabase } from "@/integrations/supabase/client";
import { callRpc, isMissingRpc } from "@/lib/rpcFallback";

/** Animal ou veículo do cliente (crm_assets, migration 2000) para vincular a orçamento ou OS.
 *  Só aparece quando o salão tem Pets/Veículos ligados e o cliente tem cadastro. O banco revalida (qo_check_links). */
interface Assets { pets: boolean; veiculos: boolean; assets: { id: string; kind: "pets" | "veiculos"; label: string; detail: string }[] }

function useClientAssets(salonId: string, clientId: string) {
  return useQuery({
    queryKey: ["client-assets", salonId, clientId], enabled: !!clientId,
    queryFn: async () => {
      const r = await callRpc<Assets>(supabase, "crm_client_assets", { p_salon: salonId, p_client: clientId });
      if (isMissingRpc(r.error) || r.error) return null;
      return r.data;
    },
  });
}

const assetText = (a: { kind: string; label: string; detail: string }) => (a.kind === "veiculos" ? `${a.label} · ${a.detail}` : `${a.label} (${a.detail})`);

export function AssetPicker({ salonId, clientId, value, onChange, id }: { salonId: string; clientId: string; value: string; onChange: (v: string) => void; id: string }) {
  const q = useClientAssets(salonId, clientId);
  const list = q.data?.assets ?? [];
  if (!clientId || !list.length) return null;
  const label = q.data?.pets && q.data?.veiculos ? "Animal ou veículo" : q.data?.veiculos ? "Veículo" : "Animal";
  return (
    <div className="space-y-1"><Label htmlFor={id}>{label}</Label>
      <select id={id} className="block h-10 w-full rounded-md border bg-background px-3 text-sm" value={value} onChange={(e) => onChange(e.target.value)}>
        <option value="">Nenhum</option>{list.map((a) => <option key={a.id} value={a.id}>{assetText(a)}</option>)}</select>
    </div>
  );
}

/** Rótulo do ativo já vinculado (detalhe do orçamento/OS). */
export function AssetLabel({ salonId, clientId, assetId }: { salonId: string; clientId: string; assetId: string | null | undefined }) {
  const q = useClientAssets(salonId, assetId ? clientId : "");
  const a = q.data?.assets.find((x) => x.id === assetId);
  return a ? <p className="text-sm" data-testid="asset-label">{a.kind === "veiculos" ? "Veículo" : "Animal"}: <strong>{assetText(a)}</strong></p> : null;
}
