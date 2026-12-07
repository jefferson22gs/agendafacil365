import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { format, parseISO } from "date-fns";
import { BarChart3, Building2, RefreshCw } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { supabase } from "@/integrations/supabase/client";
import { callRpc } from "@/lib/rpcFallback";
import { FAMILIES, SEGMENT_BY_KEY } from "@/features/segments/catalog";
import { MODULE_BY_KEY } from "@/features/segments/modules";

/** Super Admin (migration 20261202003800): números agregados da plataforma e ficha de cada empresa. Somente leitura. */
interface Metrics {
  generated_at: string;
  companies: { total: number; new_this_month: number; legacy: number; multi_segment: number; active_30d: number };
  subscriptions: Record<string, number>;
  segments: { key: string; label: string; family: string; primary: number; total: number }[];
  modules: { key: string; label: string; status: string; companies: number }[];
  usage_30d: Record<string, number>;
  support: { active: number; pending: number };
}
interface Sheet {
  company: { id: string; name: string; created_at: string; timezone: string | null; owner_email: string | null; public_booking_enabled: boolean | null };
  subscription: { status: string | null; plan_id: string | null; plan_name: string | null; trial_end_date: string | null; current_period_end: string | null; next_payment_date: string | null; cancelled_at: string | null } | null;
  config: { primary_segment: string | null; secondary_segments: string[]; active_modules: string[]; plan: string | null;
    history: { action: string; segment_key: string | null; module_key: string | null; reason: string | null; created_at: string }[] };
  counts: Record<string, number | string | null>;
  modules_usage: Record<string, number>;
  support: { status: string; reason: string; created_at: string; expires_at: string | null; ended_at: string | null }[];
}
const SUB_LABEL: Record<string, string> = { trial: "Em teste", active: "Ativas", expired: "Expiradas", cancelled: "Canceladas", past_due: "Em atraso", sem_assinatura: "Sem assinatura" };
const USAGE_LABEL: Record<string, string> = { appointments: "Agendamentos criados", clients_new: "Clientes novos", quotes: "Orçamentos", work_orders: "Ordens de serviço",
  documents: "Documentos emitidos", tabs_closed: "Comandas fechadas (total)", walkins: "Encaixes na fila" };
const MOD_USAGE_LABEL: Record<string, string> = { quotes: "Orçamentos", work_orders_open: "OS em aberto", memberships_active: "Matrículas ativas", fin_entries: "Lançamentos financeiros",
  documents: "Documentos", tabs_closed: "Comandas fechadas", walkins_30d: "Encaixes (30 dias)", resources: "Salas e recursos", crm_tasks: "Tarefas do CRM" };
const ACTION_LABEL: Record<string, string> = { set_segments: "Segmentos alterados", set_module: "Módulo ligado/desligado", clear_module: "Módulo volta ao padrão" };
const date = (v: string | null | undefined, f = "dd/MM/yyyy") => (v ? format(parseISO(v), f) : "—");
const n = (v: unknown) => Number(v ?? 0).toLocaleString("pt-BR");
async function rpc<T>(fn: string, args: Record<string, unknown> = {}): Promise<T> {
  const r = await callRpc<T>(supabase, fn, args);
  if (r.error) throw new Error(r.error.message ?? "");
  return r.data as T;
}

function Num({ label, value }: { label: string; value: unknown }) {
  return <Card><CardContent className="p-4"><p className="text-sm text-muted-foreground">{label}</p><p className="text-2xl font-semibold tabular-nums">{n(value)}</p></CardContent></Card>;
}

function CompanySheet({ salonId }: { salonId: string }) {
  const q = useQuery({ queryKey: ["sa-company-sheet", salonId], queryFn: () => rpc<Sheet>("sa_company_sheet", { p_salon: salonId }) });
  if (q.isLoading) return <Skeleton className="h-48 rounded-xl" />;
  if (q.isError || !q.data) return <p className="text-sm text-destructive">Não foi possível carregar a ficha.</p>;
  const f = q.data, seg = f.config.primary_segment;
  return (
    <div className="space-y-4" data-testid="company-sheet">
      <Card><CardHeader className="pb-2"><CardTitle className="flex items-center gap-2 text-base"><Building2 className="h-4 w-4" aria-hidden />{f.company.name}</CardTitle></CardHeader>
        <CardContent className="grid gap-2 text-sm sm:grid-cols-2">
          <p>Cadastro: <strong>{date(f.company.created_at)}</strong></p>
          <p>Responsável: <strong>{f.company.owner_email ?? "—"}</strong></p>
          <p>Assinatura: <strong>{f.subscription?.status ? SUB_LABEL[f.subscription.status] ?? f.subscription.status : "Sem assinatura"}</strong>{f.subscription?.plan_name ? ` · ${f.subscription.plan_name}` : ""}</p>
          <p>Teste até / próxima cobrança: <strong>{date(f.subscription?.trial_end_date)} / {date(f.subscription?.next_payment_date)}</strong></p>
          <p>Segmento: <strong>{seg ? SEGMENT_BY_KEY[seg]?.label ?? seg : "Legado (sem segmento)"}</strong>
            {f.config.secondary_segments.length ? ` · também ${f.config.secondary_segments.map((k) => SEGMENT_BY_KEY[k]?.label ?? k).join(", ")}` : ""}</p>
          <p>Link público: <strong>{f.company.public_booking_enabled === false ? "desligado" : "ligado"}</strong></p>
        </CardContent></Card>
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Num label="Clientes" value={f.counts.clients} /><Num label="Profissionais" value={f.counts.professionals} />
        <Num label="Agendamentos em 30 dias" value={f.counts.appointments_30d} /><Num label="Próximos 7 dias" value={f.counts.appointments_next_7d} />
      </div>
      <p className="text-sm text-muted-foreground">Último agendamento criado: {date(f.counts.last_appointment_created_at as string | null, "dd/MM/yyyy HH:mm")}</p>
      <Card><CardHeader className="pb-2"><CardTitle className="text-base">Módulos ativos e uso</CardTitle></CardHeader><CardContent className="space-y-3 text-sm">
        <ul className="flex flex-wrap gap-1" aria-label="Módulos ativos">{f.config.active_modules.map((k) => <li key={k}><Badge variant="secondary">{MODULE_BY_KEY[k]?.label ?? k}</Badge></li>)}</ul>
        <dl className="grid grid-cols-2 gap-x-4 gap-y-1 sm:grid-cols-3">{Object.entries(f.modules_usage).map(([k, v]) => (
          <div key={k} className="flex justify-between gap-2 border-b py-1"><dt className="text-muted-foreground">{MOD_USAGE_LABEL[k] ?? k}</dt><dd className="tabular-nums">{n(v)}</dd></div>))}</dl>
      </CardContent></Card>
      <div className="grid gap-4 lg:grid-cols-2">
        <Card><CardHeader className="pb-2"><CardTitle className="text-base">Histórico de configuração</CardTitle></CardHeader><CardContent className="text-sm">
          {f.config.history.length ? <ul className="space-y-1">{f.config.history.slice(0, 15).map((h, i) => (
            <li key={i}>{date(h.created_at, "dd/MM HH:mm")} · {ACTION_LABEL[h.action] ?? h.action}{h.module_key ? ` · ${MODULE_BY_KEY[h.module_key]?.label ?? h.module_key}` : ""}{h.reason ? ` — ${h.reason}` : ""}</li>))}</ul>
            : <p className="text-muted-foreground">Sem alterações registradas.</p>}
        </CardContent></Card>
        <Card><CardHeader className="pb-2"><CardTitle className="text-base">Suporte</CardTitle></CardHeader><CardContent className="text-sm">
          {f.support.length ? <ul className="space-y-1">{f.support.map((s, i) => <li key={i}>{date(s.created_at, "dd/MM HH:mm")} · {s.status} — {s.reason}</li>)}</ul>
            : <p className="text-muted-foreground">Nenhum pedido de suporte.</p>}
        </CardContent></Card>
      </div>
      <p className="text-xs text-muted-foreground">A ficha mostra só contagens: nenhum nome, telefone ou e-mail de cliente. Para ver a operação, use a aba Suporte (com aprovação da empresa).</p>
    </div>
  );
}

export function PlatformMetrics({ salons }: { salons: { id: string; name: string }[] }) {
  const [salon, setSalon] = useState("");
  const q = useQuery({ queryKey: ["sa-platform-metrics"], queryFn: () => rpc<Metrics>("sa_platform_metrics") });
  const m = q.data;
  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="flex items-center gap-2 text-sm text-muted-foreground"><BarChart3 className="h-4 w-4" aria-hidden />Números agregados, sem dados de clientes.{m ? ` Atualizado às ${date(m.generated_at, "HH:mm")}.` : ""}</p>
        <Button variant="outline" size="sm" onClick={() => q.refetch()} disabled={q.isFetching}><RefreshCw className="mr-2 h-4 w-4" aria-hidden />Atualizar</Button>
      </div>
      {q.isLoading ? <Skeleton className="h-40 rounded-xl" /> : q.isError || !m ? <p className="text-sm text-destructive">Não foi possível carregar as métricas.</p> : (
        <>
          <div className="grid grid-cols-2 gap-3 md:grid-cols-5" data-testid="platform-metrics">
            <Num label="Empresas" value={m.companies.total} /><Num label="Novas no mês" value={m.companies.new_this_month} />
            <Num label="Com agendamento em 30 dias" value={m.companies.active_30d} /><Num label="Ainda no modo legado" value={m.companies.legacy} />
            <Num label="Com 2+ segmentos" value={m.companies.multi_segment} />
          </div>
          <div className="grid gap-4 lg:grid-cols-3">
            <Card><CardHeader className="pb-2"><CardTitle className="text-base">Assinaturas</CardTitle></CardHeader><CardContent className="text-sm">
              <dl className="space-y-1">{Object.entries(m.subscriptions).sort((a, b) => b[1] - a[1]).map(([k, v]) => (
                <div key={k} className="flex justify-between border-b py-1"><dt>{SUB_LABEL[k] ?? k}</dt><dd className="tabular-nums">{n(v)}</dd></div>))}</dl>
              <p className="mt-2 text-xs text-muted-foreground">Situação da assinatura mais recente de cada empresa. Valores cobrados ficam no provedor de pagamento.</p>
            </CardContent></Card>
            <Card><CardHeader className="pb-2"><CardTitle className="text-base">Últimos 30 dias</CardTitle></CardHeader><CardContent className="text-sm">
              <dl className="space-y-1">{Object.entries(m.usage_30d).map(([k, v]) => (
                <div key={k} className="flex justify-between border-b py-1"><dt>{USAGE_LABEL[k] ?? k}</dt><dd className="tabular-nums">{n(v)}</dd></div>))}</dl>
            </CardContent></Card>
            <Card><CardHeader className="pb-2"><CardTitle className="text-base">Suporte</CardTitle></CardHeader><CardContent className="text-sm">
              <p>{n(m.support.active)} sessão(ões) ativa(s) · {n(m.support.pending)} pedido(s) aguardando a empresa</p>
            </CardContent></Card>
          </div>
          <div className="grid gap-4 lg:grid-cols-2">
            <Card><CardHeader className="pb-2"><CardTitle className="text-base">Segmentos</CardTitle></CardHeader><CardContent className="text-sm">
              {FAMILIES.map((fam) => {
                const rows = m.segments.filter((s) => s.family === fam.key && s.total > 0);
                return rows.length ? <div key={fam.key} className="mb-2"><p className="font-medium">{fam.label}</p>
                  <ul>{rows.map((s) => <li key={s.key} className="flex justify-between border-b py-1"><span>{s.label}</span><span className="tabular-nums">{n(s.primary)} principal · {n(s.total)} no total</span></li>)}</ul></div> : null;
              })}
              {!m.segments.some((s) => s.total > 0) && <p className="text-muted-foreground">Nenhuma empresa escolheu segmento ainda (todas no modo legado).</p>}
            </CardContent></Card>
            <Card><CardHeader className="pb-2"><CardTitle className="text-base">Adoção de módulos</CardTitle></CardHeader><CardContent className="text-sm">
              <ul aria-label="Adoção de módulos">{[...m.modules].sort((a, b) => b.companies - a.companies).map((x) => (
                <li key={x.key} className="flex justify-between border-b py-1"><span>{x.label}{x.status === "beta" ? " (beta)" : ""}</span><span className="tabular-nums">{n(x.companies)} de {n(m.companies.total)}</span></li>))}</ul>
              <p className="mt-2 text-xs text-muted-foreground">Módulos clínicos restritos não aparecem até a liberação regulatória.</p>
            </CardContent></Card>
          </div>
        </>
      )}
      <div className="space-y-2">
        <Label htmlFor="sheet-salon">Ficha da empresa</Label>
        <select id="sheet-salon" className="block h-10 w-full max-w-md rounded-md border bg-background px-3 text-sm" value={salon} onChange={(e) => setSalon(e.target.value)}>
          <option value="">Escolha a empresa</option>{salons.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
        </select>
        {salon && <CompanySheet salonId={salon} />}
      </div>
    </div>
  );
}
