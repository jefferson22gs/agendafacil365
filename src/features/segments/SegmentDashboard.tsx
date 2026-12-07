import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { callRpc, isMissingRpc } from "@/lib/rpcFallback";
import { useTenantProfile } from "./useTenantProfile";
import { CONTEXT_EVENT, contextOptions, loadContext, normalizeContext } from "./context";
import { SEGMENT_BY_KEY } from "./catalog";
import { brl } from "@/features/quotes/money";

/** Rotina de hoje por segmento (RPC dash_segment_metrics, migration 20261202003200). Só mostra blocos de módulos ativos. */
interface Metric { key: string; value: number; href: string; money?: boolean }
const LABEL: Record<string, string> = {
  appointments_today: "Agendamentos hoje", appointments_pending: "Aguardando confirmação", work_orders_open: "Ordens em andamento",
  work_orders_ready: "Prontas para entrega", quotes_waiting: "Orçamentos com o cliente", classes_today: "Turmas hoje", class_spots: "Vagas livres hoje",
  members_active: "Matrículas ativas", reception_waiting: "Aguardando na recepção", stock_low: "Itens para repor", receivable_overdue_cents: "A receber vencido",
};

export function SegmentDashboard({ salonId }: { salonId: string }) {
  const tenant = useTenantProfile(salonId);
  // Mesmo contexto do seletor do menu (guardado na sessão); relê quando a aba volta ao foco.
  const [raw, setRaw] = useState(() => loadContext(salonId));
  useEffect(() => {
    const sync = () => setRaw(loadContext(salonId));
    window.addEventListener("focus", sync); window.addEventListener(CONTEXT_EVENT, sync); sync();
    return () => { window.removeEventListener("focus", sync); window.removeEventListener(CONTEXT_EVENT, sync); };
  }, [salonId]);
  const ctx = normalizeContext(tenant.profile, raw);
  const q = useQuery({
    queryKey: ["dash-segment", salonId, ctx], enabled: tenant.available,
    queryFn: async () => {
      const r = await callRpc<{ context: string; metrics: Metric[] }>(supabase, "dash_segment_metrics", { p_salon: salonId, p_context: ctx });
      if (isMissingRpc(r.error)) return null;
      if (r.error) throw new Error(r.error.message ?? "");
      return r.data;
    },
  });
  const metrics = (q.data?.metrics ?? []).filter((m) => LABEL[m.key]);
  if (!metrics.length) return null;
  const title = contextOptions(tenant.profile).length && ctx !== "all" ? `Rotina de hoje · ${SEGMENT_BY_KEY[ctx]?.label}` : "Rotina de hoje";
  return (
    <section aria-label={title} data-testid="segment-dashboard">
      <h2 className="mb-3 text-base font-semibold">{title}</h2>
      <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
        {metrics.map((m) => (
          <li key={m.key}><Link to={m.href} className="block h-full rounded-xl border bg-card p-4 transition-colors hover:border-primary/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
            <span className="block text-2xl font-semibold" data-testid={`metric-${m.key}`}>{m.money ? brl(m.value) : m.value}</span>
            <span className="mt-1 block text-xs text-muted-foreground">{LABEL[m.key]}</span>
          </Link></li>))}
      </ul>
    </section>
  );
}
