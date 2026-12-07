import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { format, parseISO } from "date-fns";
import { toast } from "sonner";
import { Plus, Receipt, Trash2 } from "lucide-react";
import { AdminLayout } from "@/components/layouts/AdminLayout";
import { PageHeader, EmptyState } from "@/components/ui/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs as UiTabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { supabase } from "@/integrations/supabase/client";
import { callRpc } from "@/lib/rpcFallback";
import { brl, parseBRL } from "@/features/quotes/money";
import { useSalonContext } from "@/features/quotes/useSalonContext";

/** Comandas (migration 20261202003600): conta do cliente no balcão. Fechar baixa produtos, lança títulos com comissão e registra o pagamento. */
interface TabItem { id: string; kind: "service" | "product"; description: string; quantity: number; unit_cents: number; professional_name: string | null }
interface Tab { id: string; number: number; client_name: string; status: "open" | "closed" | "cancelled"; created_at: string; closed_at: string | null;
  subtotal_cents: number; total_cents: number | null; discount_cents: number; payment_method: string | null; items: TabItem[] }
const METHODS: Record<string, string> = { pix: "Pix", card: "Cartão", cash: "Dinheiro", transfer: "Transferência", other: "Outro" };
const ERRORS: Record<string, string> = {
  forbidden: "Sem permissão. Fechar a comanda exige acesso ao financeiro.", module_disabled: "Comandas precisam do Financeiro completo ativo.",
  insufficient_stock: "Algum produto não tem saldo suficiente.", empty_tab: "A comanda está vazia.", invalid_discount: "Desconto maior que o total.",
  cash_closed: "Abra o caixa para receber em dinheiro.", tab_locked: "Esta comanda já foi fechada ou cancelada.", reason_required: "Informe o motivo.",
  item_not_found: "Item não encontrado.", client_not_found: "Cliente não encontrado.",
};
const errorText = (m = "") => ERRORS[Object.keys(ERRORS).find((k) => m.includes(k)) ?? ""] ?? "Não foi possível concluir. Tente de novo.";
const select = "block h-10 w-full rounded-md border bg-background px-3 text-sm";
async function rpc<T>(fn: string, args: Record<string, unknown>): Promise<T> {
  const r = await callRpc<T>(supabase, fn, args);
  if (r.error) throw new Error(r.error.message ?? "");
  return r.data as T;
}

function OpenTab({ salonId, tab }: { salonId: string; tab: Tab }) {
  const qc = useQueryClient();
  const { catalog } = useSalonContext();
  const pros = useQuery({ queryKey: ["tab-pros", salonId], queryFn: async () => (await supabase.from("professionals").select("id, name").eq("salon_id", salonId).order("name")).data ?? [] });
  const [add, setAdd] = useState({ kind: "service", ref: "", pro: "", qty: "1" });
  const [close, setClose] = useState({ discount: "", method: "pix" });
  const [cancel, setCancel] = useState("");
  const refresh = () => void qc.invalidateQueries({ queryKey: ["tabs", salonId] });
  const fail = (e: Error) => toast.error(errorText(e.message));
  const addItem = useMutation({ mutationFn: () => rpc("tab_add_item", { p_salon: salonId, p_tab: tab.id, p_kind: add.kind, p_ref: add.ref, p_professional: add.pro || null, p_quantity: Number(add.qty), p_unit_cents: null }),
    onSuccess: () => { setAdd({ ...add, ref: "", qty: "1" }); refresh(); }, onError: fail });
  const remove = useMutation({ mutationFn: (id: string) => rpc("tab_remove_item", { p_salon: salonId, p_item: id }), onSuccess: refresh, onError: fail });
  const disc = close.discount.trim() ? parseBRL(close.discount) : 0;
  const doClose = useMutation({ mutationFn: () => rpc<{ total_cents: number }>("tab_close", { p_salon: salonId, p_tab: tab.id, p_discount_cents: disc, p_method: close.method }),
    onSuccess: (r) => { toast.success(`Comanda fechada: ${brl(r.total_cents)} recebidos.`); refresh(); }, onError: fail });
  const doCancel = useMutation({ mutationFn: () => rpc("tab_cancel", { p_salon: salonId, p_tab: tab.id, p_reason: cancel }), onSuccess: () => { toast.success("Comanda cancelada."); refresh(); }, onError: fail });
  const list = add.kind === "service" ? catalog.services : catalog.products;
  return (
    <Card data-testid="open-tab"><CardContent className="space-y-3 pt-5">
      <div className="flex flex-wrap items-center justify-between gap-2"><p className="font-medium">Comanda nº {tab.number} · {tab.client_name}</p>
        <span className="text-lg font-semibold" data-testid="tab-subtotal">{brl(tab.subtotal_cents)}</span></div>
      {tab.items.length ? <ul className="divide-y text-sm" aria-label={`Itens da comanda ${tab.number}`}>{tab.items.map((i) => (
        <li key={i.id} className="flex items-center justify-between gap-2 py-1.5"><span>{i.description} × {i.quantity}{i.professional_name ? ` · ${i.professional_name}` : ""}</span>
          <span className="flex items-center gap-2">{brl(i.quantity * i.unit_cents)}<Button size="icon" variant="ghost" aria-label={`Remover ${i.description}`} onClick={() => remove.mutate(i.id)}><Trash2 aria-hidden /></Button></span></li>))}</ul>
        : <p className="text-sm text-muted-foreground">Sem itens.</p>}
      <form aria-label={`Adicionar à comanda ${tab.number}`} className="grid gap-2 sm:grid-cols-[8rem_1fr_1fr_5rem_auto] sm:items-end" onSubmit={(e) => { e.preventDefault(); if (add.ref) addItem.mutate(); }}>
        <div className="space-y-1"><Label htmlFor={`k-${tab.id}`}>Tipo</Label><select id={`k-${tab.id}`} className={select} value={add.kind} onChange={(e) => setAdd({ ...add, kind: e.target.value, ref: "" })}>
          <option value="service">Serviço</option><option value="product">Produto</option></select></div>
        <div className="space-y-1"><Label htmlFor={`r-${tab.id}`}>Item</Label><select id={`r-${tab.id}`} className={select} value={add.ref} onChange={(e) => setAdd({ ...add, ref: e.target.value })}>
          <option value="">Escolha</option>{list.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select></div>
        <div className="space-y-1"><Label htmlFor={`p-${tab.id}`}>Profissional</Label><select id={`p-${tab.id}`} className={select} value={add.pro} onChange={(e) => setAdd({ ...add, pro: e.target.value })}>
          <option value="">Sem comissão</option>{(pros.data ?? []).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></div>
        <div className="space-y-1"><Label htmlFor={`q-${tab.id}`}>Qtd.</Label><Input id={`q-${tab.id}`} type="number" min={1} value={add.qty} onChange={(e) => setAdd({ ...add, qty: e.target.value })} /></div>
        <Button type="submit" variant="outline" disabled={!add.ref || !(Number(add.qty) >= 1) || addItem.isPending}><Plus aria-hidden />Adicionar</Button>
      </form>
      <form aria-label={`Fechar comanda ${tab.number}`} className="grid gap-2 border-t pt-3 sm:grid-cols-[1fr_1fr_auto] sm:items-end" onSubmit={(e) => { e.preventDefault(); doClose.mutate(); }}>
        <div className="space-y-1"><Label htmlFor={`d-${tab.id}`}>Desconto (R$)</Label><Input id={`d-${tab.id}`} inputMode="decimal" value={close.discount} onChange={(e) => setClose({ ...close, discount: e.target.value })} /></div>
        <div className="space-y-1"><Label htmlFor={`m-${tab.id}`}>Pagamento</Label><select id={`m-${tab.id}`} className={select} value={close.method} onChange={(e) => setClose({ ...close, method: e.target.value })}>
          {Object.entries(METHODS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></div>
        <Button type="submit" disabled={!tab.items.length || disc === null || doClose.isPending}><Receipt aria-hidden />Fechar e receber {brl(Math.max(tab.subtotal_cents - (disc ?? 0), 0))}</Button>
      </form>
      <div className="flex gap-2"><Input aria-label={`Motivo para cancelar a comanda ${tab.number}`} placeholder="Motivo para cancelar" value={cancel} onChange={(e) => setCancel(e.target.value)} />
        <Button variant="ghost" disabled={cancel.trim().length < 3 || doCancel.isPending} onClick={() => doCancel.mutate()}>Cancelar comanda</Button></div>
    </CardContent></Card>
  );
}

export default function TabsPage() {
  const { salonId, loading, catalog } = useSalonContext();
  const qc = useQueryClient();
  const [client, setClient] = useState("");
  const open = useQuery({ queryKey: ["tabs", salonId, "open"], enabled: !!salonId, queryFn: () => rpc<Tab[]>("tab_list", { p_salon: salonId, p_status: "open" }) });
  const closed = useQuery({ queryKey: ["tabs", salonId, "closed"], enabled: !!salonId, queryFn: () => rpc<Tab[]>("tab_list", { p_salon: salonId, p_status: "closed" }) });
  const create = useMutation({ mutationFn: () => rpc<string>("tab_open", { p_salon: salonId, p_client: client, p_appointment: null }),
    onSuccess: () => { setClient(""); void qc.invalidateQueries({ queryKey: ["tabs", salonId] }); }, onError: (e: Error) => toast.error(errorText(e.message)) });
  return (
    <AdminLayout>
      <PageHeader title="Comandas" description="Serviços e produtos do cliente no balcão. Ao fechar: estoque, comissão e recebimento lançados juntos." />
      {!salonId ? (loading ? <Skeleton className="h-40 rounded-xl" /> : <p className="text-sm text-muted-foreground">Cadastre seu estabelecimento em Configurações.</p>) : (
        <UiTabs defaultValue="abertas" data-tour="tabs-list">
          <TabsList><TabsTrigger value="abertas">Abertas</TabsTrigger><TabsTrigger value="fechadas">Fechadas</TabsTrigger></TabsList>
          <TabsContent value="abertas" className="space-y-4 pt-4">
            <form aria-label="Abrir comanda" className="flex flex-wrap items-end gap-2" onSubmit={(e) => { e.preventDefault(); if (client) create.mutate(); }}>
              <div className="min-w-56 space-y-1"><Label htmlFor="tab-client">Cliente</Label><select id="tab-client" className={select} value={client} onChange={(e) => setClient(e.target.value)}>
                <option value="">Escolha</option>{catalog.clients.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></div>
              <Button type="submit" disabled={!client || create.isPending}><Plus aria-hidden />Abrir comanda</Button>
            </form>
            {open.isLoading ? <Skeleton className="h-32 rounded-xl" /> : open.isError ? <p role="alert" className="text-sm text-destructive">{errorText((open.error as Error).message)}</p>
              : !open.data?.length ? <EmptyState icon={Receipt} title="Nenhuma comanda aberta" description="Abra uma comanda quando o cliente chegar ou a partir do agendamento." />
              : open.data.map((t) => <OpenTab key={t.id} salonId={salonId} tab={t} />)}
          </TabsContent>
          <TabsContent value="fechadas" className="pt-4">
            {!closed.data?.length ? <EmptyState icon={Receipt} title="Nenhuma comanda fechada nos últimos 60 dias" description="As comandas fechadas aparecem aqui." />
              : <ul className="divide-y rounded-xl border bg-card text-sm" aria-label="Comandas fechadas">{closed.data.map((t) => (
                  <li key={t.id} className="flex flex-wrap justify-between gap-2 p-3"><span>Nº {t.number} · {t.client_name} · {t.closed_at ? format(parseISO(t.closed_at), "dd/MM HH:mm") : ""}</span>
                    <span className="flex items-center gap-2"><strong>{brl(t.total_cents ?? 0)}</strong><Badge variant="secondary">{METHODS[t.payment_method ?? ""] ?? t.payment_method}</Badge></span></li>))}</ul>}
          </TabsContent>
        </UiTabs>
      )}
    </AdminLayout>
  );
}
