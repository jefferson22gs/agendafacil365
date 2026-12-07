import { useEffect, useRef } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { callRpc } from "@/lib/rpcFallback";
import { FAMILIES, SEGMENTS, SEGMENT_BY_KEY } from "@/features/segments/catalog";
import { SALON_ID } from "@/features/training/demo/fixtures";

/**
 * Só na demonstração: escolhe o segmento do estabelecimento fictício (menu, nomes e módulos mudam na hora).
 * Usa o mesmo provision_tenant da demo (banco em memória); também aceita ?segmento=<chave> na URL, vindo da landing.
 * Os dados de exemplo (agenda, clientes, serviços) continuam os do salão fictício.
 */
export function DemoSegmentPicker() {
  const qc = useQueryClient();
  const profile = useQuery({
    queryKey: ["demo-segment", SALON_ID],
    queryFn: async () => (await callRpc<{ primary_segment: string | null }>(supabase, "get_tenant_profile", { p_salon: SALON_ID })).data ?? null,
  });
  const current = profile.data?.primary_segment ?? "";
  const fromUrl = useRef(false);

  const apply = async (key: string) => {
    const seg = SEGMENT_BY_KEY[key];
    if (!seg) return;
    const { error } = await callRpc(supabase, "provision_tenant", {
      p_salon: SALON_ID, p_primary: key, p_secondary: [], p_profile: {}, p_overrides: [], p_create_services: false,
      p_request_key: `demo-segment-${key}-${Date.now()}`,
    });
    if (error) { toast.error("Não foi possível trocar o segmento."); return; }
    // Um segmento só: o seletor de atividade do menu volta sozinho para a visão geral (normalizeContext).
    await qc.invalidateQueries();
    toast.success(`Demonstração como ${seg.label}.`, { description: "Menu, nomes e módulos mudaram. Os dados de exemplo continuam os do salão fictício." });
  };

  useEffect(() => {
    if (fromUrl.current || profile.isLoading) return;
    fromUrl.current = true;
    const params = new URLSearchParams(window.location.search);
    const key = params.get("segmento");
    if (!key) return;
    params.delete("segmento");
    const rest = params.toString();
    window.history.replaceState(null, "", `${window.location.pathname}${rest ? `?${rest}` : ""}${window.location.hash}`);
    if (SEGMENT_BY_KEY[key] && key !== current) void apply(key);
    // apply só depende do catálogo e do cliente fictício; roda uma vez quando o perfil carrega.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [profile.isLoading, current]);

  return (
    <label className="inline-flex items-center gap-2">
      <span className="whitespace-nowrap">Ver como</span>
      <select
        data-testid="demo-segment"
        aria-label="Segmento da demonstração"
        value={current}
        onChange={(e) => void apply(e.target.value)}
        className="min-h-8 max-w-[11rem] rounded-md border border-white/30 bg-transparent px-2 text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white [&>optgroup]:text-foreground [&>option]:text-foreground"
      >
        <option value="" disabled>Escolha o segmento</option>
        {FAMILIES.map((f) => (
          <optgroup key={f.key} label={f.label}>
            {SEGMENTS.filter((s) => s.family === f.key).map((s) => <option key={s.key} value={s.key}>{s.label}</option>)}
          </optgroup>
        ))}
      </select>
    </label>
  );
}
