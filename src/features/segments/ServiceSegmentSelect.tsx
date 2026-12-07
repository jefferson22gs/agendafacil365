import { useState } from "react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { callRpc } from "@/lib/rpcFallback";
import { useTenantProfile } from "./useTenantProfile";
import { contextOptions } from "./context";

/** Atividade do serviço (migration 20261202003500). Só aparece para empresa com mais de um segmento.
 *  O atendente do WhatsApp usa para mostrar só os serviços da atividade escolhida; "Todas" = serviço geral. */
export function ServiceSegmentSelect({ salonId, serviceId, value }: { salonId: string; serviceId: string; value: string | null }) {
  const tenant = useTenantProfile(salonId);
  const [current, setCurrent] = useState(value ?? "");
  const [saving, setSaving] = useState(false);
  const options = contextOptions(tenant.profile).filter((o) => o.key !== "all");
  if (!options.length) return null;
  const change = async (next: string) => {
    setSaving(true);
    const r = await callRpc(supabase, "set_service_segment", { p_salon: salonId, p_service: serviceId, p_segment: next || null });
    setSaving(false);
    if (r.error) { toast.error("Não foi possível mudar a atividade do serviço."); return; }
    setCurrent(next); toast.success("Atividade do serviço atualizada.");
  };
  return (
    <label className="mt-2 flex items-center gap-2 text-xs text-muted-foreground">Atividade
      <select aria-label="Atividade do serviço" className="h-8 rounded-md border bg-background px-2 text-xs" value={current} disabled={saving} onChange={(e) => void change(e.target.value)}>
        <option value="">Todas</option>{options.map((o) => <option key={o.key} value={o.key}>{o.label}</option>)}</select>
    </label>
  );
}
