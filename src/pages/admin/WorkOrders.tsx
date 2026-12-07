import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { format, parseISO } from "date-fns";
import { toast } from "sonner";
import { Plus, Wrench } from "lucide-react";
import { AdminLayout } from "@/components/layouts/AdminLayout";
import { PageHeader, EmptyState } from "@/components/ui/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { supabase } from "@/integrations/supabase/client";
import { callRpc } from "@/lib/rpcFallback";
import { brl } from "@/features/quotes/money";
import { useSalonContext } from "@/features/quotes/useSalonContext";
import { useTenantProfile } from "@/features/segments/useTenantProfile";
import { WorkOrderIntake } from "@/features/quotes/WorkOrderIntake";
import { AssetLabel, AssetPicker } from "@/features/quotes/AssetPicker";

/** Ordens de serviço (RPCs wo_* da migration 20261202002700): etapas, status e entrega registrada. */
type Status = "open" | "in_progress" | "waiting_parts" | "waiting_client" | "ready" | "delivered" | "cancelled";
interface Row { id: string; number: number; title: string; client_name: string; status: Status; total_cents: number; created_at: string; steps_total: number; steps_done: number }
interface Detail {
  id: string; number: number; title: string; status: Status; client_id: string; asset_id: string | null; client_name: string; total_cents: number; delivered_to: string | null; delivered_at: string | null;
  items: { id: string; description: string; quantity: number; total_cents: number }[];
  steps: { id: string; label: string; done_at: string | null }[];
  events: { action: string; at: string; detail: string | null }[];
}

const WO_STATUS: Record<Status, string> = {
  open: "Aberta", in_progress: "Em andamento", waiting_parts: "Aguardando peças", waiting_client: "Aguardando cliente",
  ready: "Pronta para entrega", delivered: "Entregue", cancelled: "Cancelada",
};
const NEXT: Partial<Record<Status, Status[]>> = {
  open: ["in_progress", "waiting_parts", "waiting_client"], in_progress: ["waiting_parts", "waiting_client", "ready"],
  waiting_parts: ["in_progress", "ready"], waiting_client: ["in_progress", "ready"], ready: ["in_progress"],
};
const ERRORS: Record<string, string> = {
  forbidden: "Sem permissão para esta ação.", module_disabled: "O módulo Ordens de serviço não está ativo no seu estabelecimento.",
  work_order_locked: "Esta ordem já foi encerrada.",
  pickup_not_authorized: "Essa pessoa não está autorizada a retirar. Confira a lista de autorizados.", delivery_requires_ready_and_name: "Para entregar, a ordem precisa estar pronta e você deve informar quem retirou.",
  reason_required: "Informe o motivo.", invalid_work_order: "Informe um título com pelo menos 2 caracteres.", client_not_found: "Cliente não encontrado.",
};
const errorText = (m = "") => ERRORS[Object.keys(ERRORS).find((k) => m.includes(k)) ?? ""] ?? "Não foi possível concluir. Tente de novo.";
const select = "block h-10 w-full rounded-md border bg-background px-3 text-sm";

async function rpc<T>(fn: string, args: Record<string, unknown>): Promise<T> {
  const r = await callRpc<T>(supabase, fn, args);
  if (r.error) throw new Error(r.error.message ?? "");
  return r.data as T;
}

function NewOrder({ salonId, clients, onDone }: { salonId: string; clients: { id: string; name: string }[]; onDone: () => void }) {
  const qc = useQueryClient();
  const [f, setF] = useState({ client: "", asset: "", title: "", steps: "Recepção\nExecução\nConferência" });
  const save = useMutation({
    mutationFn: () => rpc<string>("wo_create", { p_salon: salonId, p_client: f.client, p_title: f.title, p_items: [],
      p_steps: f.steps.split("\n").map((s) => s.trim()).filter(Boolean), p_asset: f.asset || null, p_appointment: null, p_assigned: null, p_due: null, p_description: null }),
    onSuccess: () => { toast.success("Ordem de serviço aberta."); void qc.invalidateQueries({ queryKey: ["work-orders", salonId] }); onDone(); },
    onError: (e: Error) => toast.error(errorText(e.message)),
  });
  return (
    <form className="space-y-3" aria-label="Nova ordem de serviço" onSubmit={(e) => { e.preventDefault(); save.mutate(); }}>
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="space-y-1"><Label htmlFor="wo-client">Cliente</Label>
          <select id="wo-client" className={select} value={f.client} onChange={(e) => setF({ ...f, client: e.target.value, asset: "" })}>
            <option value="">Escolha o cliente</option>{clients.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></div>
        <AssetPicker id="wo-asset" salonId={salonId} clientId={f.client} value={f.asset} onChange={(v) => setF({ ...f, asset: v })} />
        <div className="space-y-1"><Label htmlFor="wo-title">Título</Label><Input id="wo-title" maxLength={160} value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} placeholder="Ex.: Banho e tosa do Thor" /></div>
      </div>
      <div className="space-y-1"><Label htmlFor="wo-steps">Etapas (uma por linha)</Label>
        <textarea id="wo-steps" rows={4} className="block w-full rounded-md border bg-background px-3 py-2 text-sm" value={f.steps} onChange={(e) => setF({ ...f, steps: e.target.value })} /></div>
      <div className="flex gap-2"><Button type="submit" disabled={!f.client || f.title.trim().length < 2 || save.isPending}>Abrir ordem</Button><Button type="button" variant="ghost" onClick={onDone}>Cancelar</Button></div>
    </form>
  );
}

function OrderDetail({ salonId, id, onClose }: { salonId: string; id: string; onClose: () => void }) {
  const qc = useQueryClient();
  const stockOn = useTenantProfile(salonId).modules.has("estoque");
  const consume = useMutation({ mutationFn: () => rpc<{ status: string }>("inv_consume", { p_salon: salonId, p_ref_type: "work_order", p_ref_id: id }),
    onSuccess: (r) => toast.success(r.status === "consumed" ? "Materiais baixados do estoque." : "Os materiais desta ordem já tinham sido baixados."),
    onError: (e: Error) => toast.error(e.message.includes("no_recipe") ? "Nenhum material para baixar: monte a ficha técnica dos serviços no Estoque." : e.message.includes("insufficient_stock") ? "Saldo insuficiente de algum material." : errorText(e.message)) });
  const [deliver, setDeliver] = useState({ to: "", note: "" });
  const [cancel, setCancel] = useState("");
  const q = useQuery({ queryKey: ["work-order", salonId, id], queryFn: () => rpc<Detail>("wo_get", { p_salon: salonId, p_wo: id }) });
  const refresh = () => { void qc.invalidateQueries({ queryKey: ["work-order", salonId, id] }); void qc.invalidateQueries({ queryKey: ["work-orders", salonId] }); };
  const fail = (e: Error) => toast.error(errorText(e.message));
  const status = useMutation({ mutationFn: (v: { s: Status; note?: string; to?: string }) => rpc("wo_set_status", { p_salon: salonId, p_wo: id, p_status: v.s, p_note: v.note ?? null, p_delivered_to: v.to ?? null }),
    onSuccess: () => { toast.success("Ordem atualizada."); refresh(); }, onError: fail });
  const step = useMutation({ mutationFn: (v: { id: string; done: boolean }) => rpc("wo_toggle_step", { p_salon: salonId, p_step: v.id, p_done: v.done, p_note: null }), onSuccess: refresh, onError: fail });
  const d = q.data;
  const closed = d?.status === "delivered" || d?.status === "cancelled";
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-xl">
        <DialogHeader><DialogTitle>{d ? `OS nº ${d.number} — ${d.title}` : "Ordem de serviço"}</DialogTitle>
          <DialogDescription>{d ? `${d.client_name} · ${WO_STATUS[d.status]}` : "Carregando…"}</DialogDescription></DialogHeader>
        {!d ? <Skeleton className="h-40" /> : (
          <div className="space-y-4">
            <AssetLabel salonId={salonId} clientId={d.client_id} assetId={d.asset_id} />
            {d.items.length > 0 && <ul className="space-y-1 text-sm">{d.items.map((i) => <li key={i.id} className="flex justify-between"><span>{i.description} × {i.quantity}</span><span>{brl(i.total_cents)}</span></li>)}
              <li className="flex justify-between border-t pt-1 font-semibold"><span>Total</span><span>{brl(d.total_cents)}</span></li></ul>}
            <fieldset><legend className="mb-2 text-sm font-medium">Etapas</legend>
              {d.steps.length === 0 ? <p className="text-sm text-muted-foreground">Sem etapas.</p> : d.steps.map((s) => (
                <label key={s.id} className="flex min-h-11 items-center gap-3 text-sm"><input type="checkbox" className="h-4 w-4" checked={!!s.done_at} disabled={closed || step.isPending}
                  onChange={(e) => step.mutate({ id: s.id, done: e.target.checked })} />{s.label}{s.done_at && <span className="text-xs text-muted-foreground">{format(parseISO(s.done_at), "dd/MM HH:mm")}</span>}</label>))}
            </fieldset>
            {!closed && <div className="flex flex-wrap gap-2">{(NEXT[d.status] ?? []).map((s) => <Button key={s} size="sm" variant="outline" disabled={status.isPending} onClick={() => status.mutate({ s })}>{WO_STATUS[s]}</Button>)}</div>}
            {d.status === "ready" && <div className="space-y-2 rounded-lg border p-3">
              <p className="text-sm font-medium">Entregar ao cliente</p>
              <Input aria-label="Quem retirou" placeholder="Nome de quem retirou" value={deliver.to} onChange={(e) => setDeliver({ ...deliver, to: e.target.value })} />
              <Input aria-label="Observação da entrega" placeholder="Observação (opcional)" value={deliver.note} onChange={(e) => setDeliver({ ...deliver, note: e.target.value })} />
              <Button size="sm" disabled={deliver.to.trim().length < 3 || status.isPending} onClick={() => status.mutate({ s: "delivered", to: deliver.to, note: deliver.note })}>Registrar entrega</Button></div>}
            {stockOn && d.status !== "cancelled" && <Button size="sm" variant="outline" disabled={consume.isPending} onClick={() => consume.mutate()}>Baixar materiais do estoque</Button>}
            {d.status === "delivered" && <p className="text-sm">Entregue a <strong>{d.delivered_to}</strong> em {d.delivered_at ? format(parseISO(d.delivered_at), "dd/MM/yyyy HH:mm") : ""}.</p>}
            {!closed && <div className="flex gap-2 border-t pt-3"><Input aria-label="Motivo do cancelamento da ordem" placeholder="Motivo do cancelamento" value={cancel} onChange={(e) => setCancel(e.target.value)} />
              <Button variant="ghost" disabled={cancel.trim().length < 3} onClick={() => status.mutate({ s: "cancelled", note: cancel })}>Cancelar ordem</Button></div>}
            <WorkOrderIntake salonId={salonId} woId={id} closed={closed} isManager />
            <details><summary className="cursor-pointer text-sm font-medium">Histórico ({d.events.length})</summary>
              <ol className="mt-2 space-y-1 text-sm">{d.events.map((e, i) => <li key={i}>{format(parseISO(e.at), "dd/MM/yyyy HH:mm")} · {WO_STATUS[e.action as Status] ?? e.action}{e.detail ? ` — ${e.detail}` : ""}</li>)}</ol></details>
          </div>
        )}
        <DialogFooter><Button variant="ghost" onClick={onClose}>Fechar</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export default function WorkOrdersPage() {
  const { salonId, loading, catalog } = useSalonContext();
  const [creating, setCreating] = useState(false);
  const [open, setOpen] = useState<string | null>(null);
  const [filter, setFilter] = useState<"active" | "all">("active");
  const list = useQuery({ queryKey: ["work-orders", salonId], enabled: !!salonId, queryFn: () => rpc<Row[]>("wo_list", { p_salon: salonId, p_status: null }) });
  const rows = (list.data ?? []).filter((r) => filter === "all" || (r.status !== "delivered" && r.status !== "cancelled"));
  return (
    <AdminLayout>
      <PageHeader title="Ordens de serviço" description="Acompanhe cada serviço por etapas até a entrega ao cliente." />
      {!salonId ? (loading ? <Skeleton className="h-40 rounded-xl" /> : <p className="text-sm text-muted-foreground">Cadastre seu estabelecimento em Configurações.</p>) : (
        <div className="space-y-6" data-tour="work-orders-list">
          {creating ? <Card><CardContent className="pt-6"><NewOrder salonId={salonId} clients={catalog.clients} onDone={() => setCreating(false)} /></CardContent></Card>
            : <div className="flex flex-wrap items-center gap-3"><Button onClick={() => setCreating(true)}><Plus aria-hidden />Nova ordem</Button>
              <label className="flex items-center gap-2 text-sm">Mostrar<select className="h-10 rounded-md border bg-background px-3" value={filter} onChange={(e) => setFilter(e.target.value as "active" | "all")}>
                <option value="active">Em aberto</option><option value="all">Todas</option></select></label></div>}
          {list.isLoading ? <Skeleton className="h-32 rounded-xl" />
            : list.isError ? <p role="alert" className="text-sm text-destructive">{errorText((list.error as Error).message)}</p>
            : !rows.length ? <EmptyState icon={Wrench} title="Nenhuma ordem em aberto" description="Abra uma ordem ou gere a partir de um orçamento aprovado." />
            : <ul className="divide-y rounded-xl border bg-card" aria-label="Ordens de serviço">
              {rows.map((r) => (
                <li key={r.id}><button type="button" onClick={() => setOpen(r.id)} className="flex w-full flex-wrap items-center justify-between gap-2 p-4 text-left hover:bg-muted/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                  <span className="min-w-0"><span className="font-medium">OS nº {r.number} · {r.title}</span>
                    <span className="block text-sm text-muted-foreground">{r.client_name} · {format(parseISO(r.created_at), "dd/MM/yyyy")} · etapas {r.steps_done}/{r.steps_total}</span></span>
                  <span className="flex items-center gap-3">{r.total_cents > 0 && <span className="font-semibold">{brl(r.total_cents)}</span>}<Badge variant={r.status === "ready" ? "default" : "secondary"}>{WO_STATUS[r.status]}</Badge></span>
                </button></li>
              ))}
            </ul>}
        </div>
      )}
      {open && salonId && <OrderDetail salonId={salonId} id={open} onClose={() => setOpen(null)} />}
    </AdminLayout>
  );
}
