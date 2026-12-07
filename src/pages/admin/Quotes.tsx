import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { format, parseISO } from "date-fns";
import { toast } from "sonner";
import { ClipboardList, Copy, FilePlus2, Plus, Send, Trash2, Wrench, XCircle } from "lucide-react";
import { AdminLayout } from "@/components/layouts/AdminLayout";
import { PageHeader, EmptyState } from "@/components/ui/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { supabase } from "@/integrations/supabase/client";
import { callRpc } from "@/lib/rpcFallback";
import { brl, lineTotal, parseBRL } from "@/features/quotes/money";
import { useSalonContext } from "@/features/quotes/useSalonContext";
import { AssetLabel, AssetPicker } from "@/features/quotes/AssetPicker";

/** Orçamentos (RPCs quote_* da migration 20261202002700). Valores em centavos; o banco calcula e congela os totais. */
type Status = "draft" | "sent" | "approved" | "partially_approved" | "rejected" | "expired" | "cancelled";
interface Row { id: string; number: number; title: string; client_name: string; status: Status; total_cents: number; valid_until: string | null; created_at: string; work_order_id: string | null }
interface Item { key: string; kind: "service" | "product" | "custom"; ref: string; description: string; quantity: string; unit: string; optional: boolean }
interface Detail {
  id: string; number: number; title: string; status: Status; client_id: string; asset_id: string | null;
  version: { items: { id: string; description: string; quantity: number; unit_cents: number; total_cents: number; optional: boolean }[]; total_cents: number; approved_item_ids: string[] | null; approved_total_cents: number | null } | null;
  decided_name: string | null; decided_at: string | null; decision_note: string | null; events: { action: string; at: string; detail: string | null }[];
}

const STATUS: Record<Status, { label: string; variant: "default" | "secondary" | "outline" | "destructive" }> = {
  draft: { label: "Rascunho", variant: "outline" }, sent: { label: "Aguardando cliente", variant: "secondary" },
  approved: { label: "Aprovado", variant: "default" }, partially_approved: { label: "Aprovado em parte", variant: "default" },
  rejected: { label: "Recusado", variant: "destructive" }, expired: { label: "Link vencido", variant: "outline" }, cancelled: { label: "Cancelado", variant: "outline" },
};
const ERRORS: Record<string, string> = {
  forbidden: "Sem permissão para esta ação.", module_disabled: "O módulo Orçamentos não está ativo no seu estabelecimento.",
  invalid_items: "Revise os itens: descrição, quantidade maior que zero e valor válido.", invalid_quote: "Revise o título e a validade.",
  quote_locked: "Este orçamento não pode mais ser alterado.", reason_required: "Informe o motivo.", already_answered: "O cliente já respondeu.",
  already_converted: "Já existe uma ordem de serviço para este orçamento.", quote_not_approved: "O orçamento precisa estar aprovado.",
  client_not_found: "Cliente não encontrado.", cross_tenant_crm: "Um item ou vínculo não é deste estabelecimento.",
};
const errorText = (m = "") => ERRORS[Object.keys(ERRORS).find((k) => m.includes(k)) ?? ""] ?? "Não foi possível concluir. Tente de novo.";
const newItem = (): Item => ({ key: crypto.randomUUID(), kind: "custom", ref: "", description: "", quantity: "1", unit: "", optional: false });
const select = "block h-10 w-full rounded-md border bg-background px-3 text-sm";

async function rpc<T>(fn: string, args: Record<string, unknown>): Promise<T> {
  const r = await callRpc<T>(supabase, fn, args);
  if (r.error) throw new Error(r.error.message ?? "");
  return r.data as T;
}

function QuoteEditor({ salonId, catalog, onDone }: { salonId: string; catalog: ReturnType<typeof useSalonContext>["catalog"]; onDone: () => void }) {
  const qc = useQueryClient();
  const [client, setClient] = useState("");
  const [asset, setAsset] = useState("");
  const [title, setTitle] = useState("");
  const [validUntil, setValidUntil] = useState("");
  const [discount, setDiscount] = useState("");
  const [notes, setNotes] = useState("");
  const [items, setItems] = useState<Item[]>([newItem()]);
  const set = (k: string, patch: Partial<Item>) => setItems((xs) => xs.map((x) => (x.key === k ? { ...x, ...patch } : x)));
  const pick = (k: string, kind: Item["kind"], ref: string) => {
    const src = kind === "service" ? catalog.services : kind === "product" ? catalog.products : [];
    const it = src.find((s) => s.id === ref);
    set(k, { kind, ref, description: it?.name ?? "", unit: it?.price != null ? String(it.price).replace(".", ",") : "" });
  };
  const parsed = items.map((i) => ({ ...i, q: Number(i.quantity.replace(",", ".")), u: parseBRL(i.unit) }));
  const disc = discount.trim() ? parseBRL(discount) : 0;
  const valid = !!client && title.trim().length >= 2 && disc !== null && parsed.every((i) => i.description.trim() && i.q > 0 && i.u !== null && (i.kind === "custom" || i.ref));
  const subtotal = parsed.filter((i) => !i.optional).reduce((s, i) => s + lineTotal(i.q || 0, i.u ?? 0), 0);
  const save = useMutation({
    mutationFn: () => rpc<string>("quote_save", {
      p_salon: salonId, p_quote: null, p_client: client, p_title: title, p_discount_cents: disc ?? 0, p_valid_until: validUntil || null, p_notes: notes || null, p_asset: asset || null,
      p_items: parsed.map((i) => ({ kind: i.kind, service_id: i.kind === "service" ? i.ref : null, product_id: i.kind === "product" ? i.ref : null,
        description: i.description.trim(), quantity: i.q, unit_cents: i.u, discount_cents: 0, optional: i.optional })),
    }),
    onSuccess: () => { toast.success("Orçamento salvo como rascunho."); void qc.invalidateQueries({ queryKey: ["quotes", salonId] }); onDone(); },
    onError: (e: Error) => toast.error(errorText(e.message)),
  });
  return (
    <form className="space-y-4" aria-label="Novo orçamento" onSubmit={(e) => { e.preventDefault(); if (valid) save.mutate(); }}>
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="space-y-1"><Label htmlFor="q-client">Cliente</Label>
          <select id="q-client" className={select} value={client} onChange={(e) => { setClient(e.target.value); setAsset(""); }}>
            <option value="">Escolha o cliente</option>{catalog.clients.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select></div>
        <AssetPicker id="q-asset" salonId={salonId} clientId={client} value={asset} onChange={setAsset} />
        <div className="space-y-1"><Label htmlFor="q-title">Título</Label><Input id="q-title" maxLength={160} value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Ex.: Polimento e vitrificação" /></div>
      </div>
      <fieldset className="space-y-3"><legend className="text-sm font-medium">Itens</legend>
        {items.map((i, n) => (
          <div key={i.key} className="grid gap-2 rounded-lg border p-3 sm:grid-cols-[8rem_1fr_5rem_8rem_auto] sm:items-end" data-testid="quote-item">
            <div className="space-y-1"><Label htmlFor={`k-${i.key}`}>Tipo</Label>
              <select id={`k-${i.key}`} className={select} value={i.kind} onChange={(e) => set(i.key, { kind: e.target.value as Item["kind"], ref: "" })}>
                <option value="custom">Livre</option><option value="service">Serviço</option>{catalog.products.length > 0 && <option value="product">Produto</option>}
              </select></div>
            <div className="space-y-1"><Label htmlFor={`d-${i.key}`}>Descrição</Label>
              {i.kind === "custom" ? <Input id={`d-${i.key}`} maxLength={300} value={i.description} onChange={(e) => set(i.key, { description: e.target.value })} />
                : <select id={`d-${i.key}`} className={select} value={i.ref} onChange={(e) => pick(i.key, i.kind, e.target.value)}>
                    <option value="">Escolha</option>{(i.kind === "service" ? catalog.services : catalog.products).map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                  </select>}</div>
            <div className="space-y-1"><Label htmlFor={`q-${i.key}`}>Qtd.</Label><Input id={`q-${i.key}`} inputMode="decimal" value={i.quantity} onChange={(e) => set(i.key, { quantity: e.target.value })} /></div>
            <div className="space-y-1"><Label htmlFor={`u-${i.key}`}>Valor unitário (R$)</Label><Input id={`u-${i.key}`} inputMode="decimal" value={i.unit} onChange={(e) => set(i.key, { unit: e.target.value })} aria-invalid={!!i.unit && parsed[n].u === null} /></div>
            <div className="flex items-center gap-2">
              <label className="flex items-center gap-1 text-xs"><input type="checkbox" checked={i.optional} onChange={(e) => set(i.key, { optional: e.target.checked })} />Opcional</label>
              {items.length > 1 && <Button type="button" variant="ghost" size="icon" aria-label={`Remover item ${n + 1}`} onClick={() => setItems((xs) => xs.filter((x) => x.key !== i.key))}><Trash2 aria-hidden /></Button>}
            </div>
          </div>
        ))}
        <Button type="button" variant="outline" size="sm" onClick={() => setItems((xs) => [...xs, newItem()])}><Plus aria-hidden />Adicionar item</Button>
      </fieldset>
      <div className="grid gap-3 sm:grid-cols-3">
        <div className="space-y-1"><Label htmlFor="q-discount">Desconto geral (R$)</Label><Input id="q-discount" inputMode="decimal" value={discount} onChange={(e) => setDiscount(e.target.value)} /></div>
        <div className="space-y-1"><Label htmlFor="q-valid">Válido até</Label><Input id="q-valid" type="date" value={validUntil} onChange={(e) => setValidUntil(e.target.value)} /></div>
        <div className="self-end text-right"><p className="text-sm text-muted-foreground">Total (sem opcionais)</p><p className="text-xl font-semibold" data-testid="quote-total">{brl(Math.max(subtotal - (disc ?? 0), 0))}</p></div>
      </div>
      <div className="space-y-1"><Label htmlFor="q-notes">Observações para o cliente</Label><Textarea id="q-notes" maxLength={4000} value={notes} onChange={(e) => setNotes(e.target.value)} /></div>
      <div className="flex gap-2"><Button type="submit" disabled={!valid || save.isPending}>Salvar rascunho</Button><Button type="button" variant="ghost" onClick={onDone}>Cancelar</Button></div>
    </form>
  );
}

function QuoteDetail({ salonId, id, onClose }: { salonId: string; id: string; onClose: () => void }) {
  const qc = useQueryClient();
  const [link, setLink] = useState<string | null>(null);
  const [record, setRecord] = useState<{ ids: string[]; note: string } | null>(null);
  const [cancel, setCancel] = useState("");
  const q = useQuery({ queryKey: ["quote", salonId, id], queryFn: () => rpc<Detail>("quote_get", { p_salon: salonId, p_quote: id }) });
  const refresh = () => { void qc.invalidateQueries({ queryKey: ["quote", salonId, id] }); void qc.invalidateQueries({ queryKey: ["quotes", salonId] }); };
  const fail = (e: Error) => toast.error(errorText(e.message));
  const send = useMutation({ mutationFn: () => rpc<{ token: string }>("quote_send", { p_salon: salonId, p_quote: id, p_days: 7 }),
    onSuccess: (r) => { setLink(`${window.location.origin}/orcamento/${r.token}`); refresh(); }, onError: fail });
  const decide = useMutation({ mutationFn: (r: { ids: string[]; note: string }) => rpc("quote_record_decision", { p_salon: salonId, p_quote: id, p_item_ids: r.ids, p_note: r.note }),
    onSuccess: () => { toast.success("Decisão registrada."); setRecord(null); refresh(); }, onError: fail });
  const toOrder = useMutation({ mutationFn: () => rpc("wo_from_quote", { p_salon: salonId, p_quote: id, p_steps: null, p_assigned: null, p_due: null }),
    onSuccess: () => { toast.success("Ordem de serviço criada com os itens aprovados."); refresh(); }, onError: fail });
  const doCancel = useMutation({ mutationFn: () => rpc("quote_cancel", { p_salon: salonId, p_quote: id, p_reason: cancel }),
    onSuccess: () => { toast.success("Orçamento cancelado."); refresh(); }, onError: fail });
  const reopen = useMutation({ mutationFn: () => rpc("quote_reopen", { p_salon: salonId, p_quote: id }), onSuccess: refresh, onError: fail });
  const d = q.data;
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader><DialogTitle>{d ? `Orçamento nº ${d.number} — ${d.title}` : "Orçamento"}</DialogTitle>
          <DialogDescription>{d ? STATUS[d.status].label : "Carregando…"}</DialogDescription></DialogHeader>
        {!d ? <Skeleton className="h-40" /> : (
          <div className="space-y-4">
            <AssetLabel salonId={salonId} clientId={d.client_id} assetId={d.asset_id} />
            {d.version ? (
              <table className="w-full text-sm"><thead><tr className="text-left text-muted-foreground"><th className="py-1">Item</th><th>Qtd.</th><th className="text-right">Total</th></tr></thead>
                <tbody>{d.version.items.map((i) => {
                  const approved = d.version!.approved_item_ids?.includes(i.id);
                  return <tr key={i.id} className="border-t"><td className="py-1.5">{i.description}{i.optional && <span className="text-xs text-muted-foreground"> (opcional)</span>}{approved && <Badge className="ml-2" variant="default">Aprovado</Badge>}</td>
                    <td>{i.quantity}</td><td className="text-right">{brl(i.total_cents)}</td></tr>;
                })}</tbody></table>
            ) : <p className="text-sm text-muted-foreground">Rascunho: os itens ficam fixos quando você gerar o link para o cliente.</p>}
            {d.version && <p className="text-right font-semibold">Total enviado: {brl(d.version.total_cents)}{d.version.approved_total_cents != null && <> · Aprovado: {brl(d.version.approved_total_cents)}</>}</p>}
            {d.decided_at && <p className="text-sm">Decisão de <strong>{d.decided_name}</strong> em {format(parseISO(d.decided_at), "dd/MM/yyyy HH:mm")}{d.decision_note ? ` — ${d.decision_note}` : ""}.</p>}
            <div className="flex flex-wrap gap-2">
              {(d.status === "draft" || d.status === "sent") && <Button size="sm" onClick={() => send.mutate()} disabled={send.isPending}><Send aria-hidden />{d.status === "draft" ? "Enviar para aprovação" : "Gerar novo link"}</Button>}
              {(d.status === "draft" || d.status === "sent" || d.status === "expired") && d.version && <Button size="sm" variant="outline" onClick={() => setRecord({ ids: d.version!.items.filter((i) => !i.optional).map((i) => i.id), note: "" })}>Registrar decisão do cliente</Button>}
              {(d.status === "sent" || d.status === "expired") && <Button size="sm" variant="ghost" onClick={() => reopen.mutate()}>Voltar para rascunho</Button>}
              {(d.status === "approved" || d.status === "partially_approved") && <Button size="sm" onClick={() => toOrder.mutate()} disabled={toOrder.isPending}><Wrench aria-hidden />Gerar ordem de serviço</Button>}
            </div>
            {(d.status === "draft" || d.status === "sent" || d.status === "expired") && (
              <div className="flex gap-2 border-t pt-3"><Input aria-label="Motivo do cancelamento" placeholder="Motivo do cancelamento" value={cancel} onChange={(e) => setCancel(e.target.value)} />
                <Button variant="ghost" disabled={cancel.trim().length < 3 || doCancel.isPending} onClick={() => doCancel.mutate()}><XCircle aria-hidden />Cancelar orçamento</Button></div>)}
            <details><summary className="cursor-pointer text-sm font-medium">Histórico ({d.events.length})</summary>
              <ol className="mt-2 space-y-1 text-sm">{d.events.map((e, i) => <li key={i}>{format(parseISO(e.at), "dd/MM/yyyy HH:mm")} · {e.action}{e.detail ? ` — ${e.detail}` : ""}</li>)}</ol></details>
          </div>
        )}
        {link && <div className="space-y-2 rounded-lg border p-3" role="status">
          <p className="text-sm font-medium">Link de aprovação (aparece só agora, vale 7 dias, uso único):</p>
          <div className="flex gap-2"><Input readOnly value={link} aria-label="Link de aprovação" onFocus={(e) => e.currentTarget.select()} />
            <Button variant="outline" onClick={() => { void navigator.clipboard?.writeText(link); toast.success("Link copiado."); }}><Copy aria-hidden />Copiar</Button></div></div>}
        {record && d?.version && <div className="space-y-2 rounded-lg border p-3">
          <p className="text-sm font-medium">Itens que o cliente aprovou</p>
          {d.version.items.map((i) => <label key={i.id} className="flex items-center gap-2 text-sm"><input type="checkbox" checked={record.ids.includes(i.id)}
            onChange={(e) => setRecord({ ...record, ids: e.target.checked ? [...record.ids, i.id] : record.ids.filter((x) => x !== i.id) })} />{i.description} — {brl(i.total_cents)}</label>)}
          <Input aria-label="Como o cliente decidiu" placeholder="Ex.: aprovou por telefone em 06/12" value={record.note} onChange={(e) => setRecord({ ...record, note: e.target.value })} />
          <div className="flex gap-2"><Button size="sm" disabled={record.note.trim().length < 3 || decide.isPending} onClick={() => decide.mutate(record)}>Registrar</Button><Button size="sm" variant="ghost" onClick={() => setRecord(null)}>Voltar</Button></div></div>}
        <DialogFooter><Button variant="ghost" onClick={onClose}>Fechar</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export default function QuotesPage() {
  const { salonId, loading, catalog } = useSalonContext();
  const [creating, setCreating] = useState(false);
  const [open, setOpen] = useState<string | null>(null);
  const list = useQuery({ queryKey: ["quotes", salonId], enabled: !!salonId, queryFn: () => rpc<Row[]>("quote_list", { p_salon: salonId, p_status: null }) });
  return (
    <AdminLayout>
      <PageHeader title="Orçamentos" description="Monte o orçamento, envie o link e o cliente aprova tudo ou só parte dos itens." />
      {!salonId ? (loading ? <Skeleton className="h-40 rounded-xl" /> : <p className="text-sm text-muted-foreground">Cadastre seu estabelecimento em Configurações.</p>) : (
        <div className="space-y-6" data-tour="quotes-list">
          {creating ? <Card><CardContent className="pt-6"><QuoteEditor salonId={salonId} catalog={catalog} onDone={() => setCreating(false)} /></CardContent></Card>
            : <Button onClick={() => setCreating(true)}><FilePlus2 aria-hidden />Novo orçamento</Button>}
          {list.isLoading ? <Skeleton className="h-32 rounded-xl" />
            : list.isError ? <p role="alert" className="text-sm text-destructive">{errorText((list.error as Error).message)}</p>
            : !list.data?.length ? <EmptyState icon={ClipboardList} title="Nenhum orçamento ainda" description="Crie o primeiro orçamento para um cliente." />
            : <ul className="divide-y rounded-xl border bg-card" aria-label="Orçamentos">
              {list.data.map((r) => (
                <li key={r.id}><button type="button" onClick={() => setOpen(r.id)} className="flex w-full flex-wrap items-center justify-between gap-2 p-4 text-left hover:bg-muted/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                  <span className="min-w-0"><span className="font-medium">Nº {r.number} · {r.title}</span><span className="block text-sm text-muted-foreground">{r.client_name} · {format(parseISO(r.created_at), "dd/MM/yyyy")}{r.work_order_id ? " · OS gerada" : ""}</span></span>
                  <span className="flex items-center gap-3"><span className="font-semibold">{brl(r.total_cents)}</span><Badge variant={STATUS[r.status].variant}>{STATUS[r.status].label}</Badge></span>
                </button></li>
              ))}
            </ul>}
        </div>
      )}
      {open && salonId && <QuoteDetail salonId={salonId} id={open} onClose={() => setOpen(null)} />}
    </AdminLayout>
  );
}
