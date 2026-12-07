import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { format, parseISO } from "date-fns";
import { toast } from "sonner";
import { AlertTriangle, Boxes, PackagePlus, Plus, Trash2, Truck } from "lucide-react";
import { AdminLayout } from "@/components/layouts/AdminLayout";
import { PageHeader, EmptyState } from "@/components/ui/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { supabase } from "@/integrations/supabase/client";
import { callRpc } from "@/lib/rpcFallback";
import { brl, parseBRL } from "@/features/quotes/money";
import { useSalonContext } from "@/features/quotes/useSalonContext";

/** Estoque profissional (RPCs inv_* das migrations 20261202002900/2910). Módulo liberado pela plataforma; só dono e administrador. */
type ItemKind = "resale" | "supply" | "both";
interface Item { id: string; name: string; kind: ItemKind; unit: string; stock: number; min_stock: number; cost_cents: number | null; price: number; low: boolean; next_expiry: string | null }
interface OrderItem { id: string; product_id: string; name: string; unit: string; quantity: number; received: number; unit_cost_cents: number }
interface Order { id: string; number: number; supplier_name: string; status: "ordered" | "partial" | "received" | "closed" | "cancelled"; created_at: string;
  total_cents: number; received_cents: number | null; billed: boolean | null; items: OrderItem[] }
interface Overview { items: Item[]; suppliers: { id: string; name: string; document: string | null; phone: string | null }[]; orders: Order[];
  expiring: { product_id: string; name: string; lot: string; expires_on: string; quantity: number; expired: boolean }[]; finance_enabled: boolean }
interface Movement { id: string; name: string; unit: string; kind: string; quantity: number; stock_after: number; lot: string | null; reason: string | null; at: string }

const KIND: Record<ItemKind, string> = { resale: "Revenda", supply: "Insumo", both: "Revenda e insumo" };
const UNITS = ["un", "ml", "g", "cm", "par", "cx"];
const PO_STATUS: Record<Order["status"], string> = { ordered: "Aguardando entrega", partial: "Recebido em parte", received: "Recebido", closed: "Encerrado", cancelled: "Cancelado" };
const MOVE: Record<string, string> = { receipt: "Entrada (compra)", sale: "Venda", consumption: "Consumo", return_supplier: "Devolução ao fornecedor",
  return_customer: "Devolução de cliente", adjustment: "Ajuste", count: "Inventário" };
const ERRORS: Record<string, string> = {
  forbidden: "Somente o dono e administradores usam o estoque.", module_disabled: "O estoque ainda não foi liberado para o seu estabelecimento. Fale com o suporte.",
  invalid_item: "Revise nome, tipo, unidade e valores.", supplier_exists: "Já existe um fornecedor com esse nome.", invalid_supplier: "Informe o nome do fornecedor.",
  invalid_items: "Revise os itens: produto, quantidade e custo.", exceeds_ordered: "A quantidade é maior que o restante do pedido.",
  lot_expired: "Esse lote já venceu.", lot_required: "Informe o lote quando houver validade.", lot_expiry_mismatch: "Esse lote já existe com outra validade.",
  insufficient_stock: "Saldo insuficiente.", reason_required: "Informe o motivo.", po_locked: "Este pedido não pode mais ser alterado.",
  invalid_quantity: "Informe uma quantidade válida.", nothing_received: "Nada foi recebido neste pedido.", already_billed: "Este pedido já foi lançado em contas a pagar.",
  request_key_conflict: "Operação repetida com dados diferentes. Recarregue a página.", product_not_found: "Produto não encontrado.",
};
const errorText = (m = "") => ERRORS[Object.keys(ERRORS).find((k) => m.includes(k)) ?? ""] ?? "Não foi possível concluir. Tente de novo.";
const select = "block h-10 w-full rounded-md border bg-background px-3 text-sm";
const day = (d: string) => format(parseISO(d), "dd/MM/yyyy");
const key = () => crypto.randomUUID();

async function rpc<T>(fn: string, args: Record<string, unknown>): Promise<T> {
  const r = await callRpc<T>(supabase, fn, args);
  if (r.error) throw new Error(r.error.message ?? "");
  return r.data as T;
}
function useRefresh(salonId: string) {
  const qc = useQueryClient();
  return () => { for (const k of ["inv-overview", "inv-moves", "inv-usage", "inv-recipes"]) void qc.invalidateQueries({ queryKey: [k, salonId] }); };
}

function ItemForm({ salonId, item, onDone }: { salonId: string; item?: Item; onDone: () => void }) {
  const refresh = useRefresh(salonId);
  const [f, setF] = useState({ name: item?.name ?? "", kind: item?.kind ?? "supply" as ItemKind, unit: item?.unit ?? "un", min: String(item?.min_stock ?? 0),
    cost: item?.cost_cents != null ? (item.cost_cents / 100).toFixed(2).replace(".", ",") : "", price: item ? String(item.price).replace(".", ",") : "" });
  const cost = f.cost.trim() ? parseBRL(f.cost) : null, price = f.price.trim() ? parseBRL(f.price) : null;
  const valid = f.name.trim().length >= 2 && Number(f.min) >= 0 && (!f.cost.trim() || cost !== null) && (!f.price.trim() || price !== null);
  const save = useMutation({
    mutationFn: () => rpc<string>("inv_upsert_item", { p_salon: salonId, p_product: item?.id ?? null, p_name: f.name, p_kind: f.kind, p_unit: f.unit,
      p_min_stock: Number(f.min), p_cost_cents: cost, p_price: price !== null ? price / 100 : null }),
    onSuccess: () => { toast.success(item ? "Item atualizado." : "Item cadastrado."); refresh(); onDone(); },
    onError: (e: Error) => toast.error(errorText(e.message)),
  });
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });
  return (
    <form className="space-y-3" aria-label={item ? "Editar item" : "Novo item"} onSubmit={(e) => { e.preventDefault(); if (valid) save.mutate(); }}>
      <div className="grid gap-3 sm:grid-cols-3">
        <div className="space-y-1 sm:col-span-2"><Label htmlFor="it-name">Nome</Label><Input id="it-name" maxLength={120} value={f.name} onChange={set("name")} placeholder="Ex.: Tintura 7.0, Luva nitrílica" /></div>
        <div className="space-y-1"><Label htmlFor="it-kind">Tipo</Label><select id="it-kind" className={select} value={f.kind} onChange={set("kind")}>
          {Object.entries(KIND).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></div>
        <div className="space-y-1"><Label htmlFor="it-unit">Unidade</Label><select id="it-unit" className={select} value={f.unit} onChange={set("unit")}>
          {UNITS.map((u) => <option key={u} value={u}>{u}</option>)}</select></div>
        <div className="space-y-1"><Label htmlFor="it-min">Estoque mínimo</Label><Input id="it-min" type="number" min={0} value={f.min} onChange={set("min")} /></div>
        <div className="space-y-1"><Label htmlFor="it-cost">Custo por unidade (R$)</Label><Input id="it-cost" inputMode="decimal" value={f.cost} onChange={set("cost")} aria-invalid={!!f.cost && cost === null} /></div>
        {f.kind !== "supply" && <div className="space-y-1"><Label htmlFor="it-price">Preço de venda (R$)</Label><Input id="it-price" inputMode="decimal" value={f.price} onChange={set("price")} /></div>}
      </div>
      <p className="text-xs text-muted-foreground">O saldo muda só por compras, consumo, ajustes e inventário — assim tudo fica no histórico.</p>
      <div className="flex gap-2"><Button type="submit" disabled={!valid || save.isPending}>Salvar item</Button><Button type="button" variant="ghost" onClick={onDone}>Cancelar</Button></div>
    </form>
  );
}

function AdjustDialog({ salonId, item, onClose }: { salonId: string; item: Item; onClose: () => void }) {
  const refresh = useRefresh(salonId);
  const [f, setF] = useState({ mode: "out", qty: "", reason: "", req: key() });
  const qty = Number(f.qty);
  const run = useMutation({
    mutationFn: () => f.mode === "out" || f.mode === "in"
      ? rpc("inv_adjust", { p_salon: salonId, p_product: item.id, p_delta: f.mode === "out" ? -qty : qty, p_reason: f.reason, p_lot: null, p_request_key: f.req })
      : rpc("inv_return", { p_salon: salonId, p_product: item.id, p_direction: f.mode, p_qty: qty, p_reason: f.reason, p_lot: null, p_request_key: f.req }),
    onSuccess: () => { toast.success("Movimentação registrada."); refresh(); onClose(); },
    onError: (e: Error) => toast.error(errorText(e.message)),
  });
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent><DialogHeader><DialogTitle>Movimentar {item.name}</DialogTitle><DialogDescription>Saldo atual: {item.stock} {item.unit}</DialogDescription></DialogHeader>
        <div className="space-y-3">
          <div className="space-y-1"><Label htmlFor="adj-mode">Tipo</Label><select id="adj-mode" className={select} value={f.mode} onChange={(e) => setF({ ...f, mode: e.target.value })}>
            <option value="out">Ajuste: saída (perda, quebra, uso interno)</option><option value="in">Ajuste: entrada</option>
            <option value="to_supplier">Devolução ao fornecedor</option><option value="from_customer">Devolução de cliente</option></select></div>
          <div className="space-y-1"><Label htmlFor="adj-qty">Quantidade ({item.unit})</Label><Input id="adj-qty" type="number" min={1} value={f.qty} onChange={(e) => setF({ ...f, qty: e.target.value })} /></div>
          <div className="space-y-1"><Label htmlFor="adj-reason">Motivo</Label><Input id="adj-reason" maxLength={300} value={f.reason} onChange={(e) => setF({ ...f, reason: e.target.value })} /></div>
        </div>
        <DialogFooter><Button variant="ghost" onClick={onClose}>Cancelar</Button>
          <Button disabled={!(qty >= 1) || f.reason.trim().length < 3 || run.isPending} onClick={() => run.mutate()}>Confirmar</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function Items({ salonId, data }: { salonId: string; data: Overview }) {
  const [creating, setCreating] = useState(false);
  const [editing, setEditing] = useState<Item | null>(null);
  const [adjust, setAdjust] = useState<Item | null>(null);
  const [q, setQ] = useState(""); const [kind, setKind] = useState("all");
  const rows = data.items.filter((i) => (kind === "all" || (kind === "low" ? i.low : i.kind === kind || i.kind === "both")) && i.name.toLowerCase().includes(q.trim().toLowerCase()));
  return (
    <div className="space-y-4">
      {(data.items.some((i) => i.low) || data.expiring.length > 0) && <Card className="border-warning/40" role="status" aria-label="Alertas de estoque"><CardContent className="space-y-1 pt-5 text-sm">
        {data.items.filter((i) => i.low).map((i) => <p key={i.id} className="flex items-center gap-2"><AlertTriangle aria-hidden className="h-4 w-4 text-warning" />Repor {i.name}: {i.stock} {i.unit} (mínimo {i.min_stock})</p>)}
        {data.expiring.map((l) => <p key={l.product_id + l.lot} className="flex items-center gap-2"><AlertTriangle aria-hidden className="h-4 w-4 text-destructive" />
          {l.name}, lote {l.lot}: {l.quantity} {l.expired ? "vencido" : "vence"} em {day(l.expires_on)}</p>)}
      </CardContent></Card>}
      {creating || editing ? <Card><CardContent className="pt-6"><ItemForm salonId={salonId} item={editing ?? undefined} onDone={() => { setCreating(false); setEditing(null); }} /></CardContent></Card>
        : <div className="flex flex-wrap items-center gap-3"><Button onClick={() => setCreating(true)}><Plus aria-hidden />Novo item</Button>
            <Input className="max-w-xs" aria-label="Buscar item" placeholder="Buscar item" value={q} onChange={(e) => setQ(e.target.value)} />
            <select aria-label="Filtrar itens" className="h-10 rounded-md border bg-background px-3 text-sm" value={kind} onChange={(e) => setKind(e.target.value)}>
              <option value="all">Todos</option><option value="supply">Insumos</option><option value="resale">Revenda</option><option value="low">Abaixo do mínimo</option></select></div>}
      {!rows.length ? <EmptyState icon={Boxes} title="Nenhum item" description="Cadastre insumos (tinturas, luvas, óleo) e produtos de revenda." />
        : <ul className="divide-y rounded-xl border bg-card" aria-label="Itens de estoque">{rows.map((i) => (
            <li key={i.id} className="flex flex-wrap items-center justify-between gap-2 p-4">
              <span className="min-w-0"><span className="font-medium">{i.name}</span><span className="block text-sm text-muted-foreground">{KIND[i.kind]} · mínimo {i.min_stock} {i.unit}
                {i.cost_cents != null ? ` · custo ${brl(i.cost_cents)}` : ""}{i.next_expiry ? ` · validade ${day(i.next_expiry)}` : ""}</span></span>
              <span className="flex items-center gap-2"><strong data-testid={`stock-${i.name}`}>{i.stock} {i.unit}</strong>{i.low && <Badge variant="destructive">Repor</Badge>}
                <Button size="sm" variant="outline" onClick={() => setAdjust(i)}>Movimentar</Button><Button size="sm" variant="ghost" onClick={() => setEditing(i)}>Editar</Button></span>
            </li>))}</ul>}
      {adjust && <AdjustDialog salonId={salonId} item={adjust} onClose={() => setAdjust(null)} />}
    </div>
  );
}

function NewOrder({ salonId, data, onDone }: { salonId: string; data: Overview; onDone: () => void }) {
  const refresh = useRefresh(salonId);
  const [supplier, setSupplier] = useState(data.suppliers[0]?.id ?? "");
  const [newSup, setNewSup] = useState("");
  const [lines, setLines] = useState([{ k: key(), product: "", qty: "1", cost: "" }]);
  const addSup = useMutation({ mutationFn: () => rpc<string>("inv_add_supplier", { p_salon: salonId, p_name: newSup, p_document: null, p_phone: null }),
    onSuccess: (id) => { toast.success("Fornecedor cadastrado."); setSupplier(id); setNewSup(""); refresh(); }, onError: (e: Error) => toast.error(errorText(e.message)) });
  const parsed = lines.map((l) => ({ ...l, q: Number(l.qty), c: parseBRL(l.cost) }));
  const valid = !!supplier && parsed.every((l) => l.product && l.q >= 1 && l.c !== null);
  const total = parsed.reduce((s, l) => s + (l.q || 0) * (l.c ?? 0), 0);
  const save = useMutation({
    mutationFn: () => rpc<string>("inv_create_po", { p_salon: salonId, p_supplier: supplier, p_note: null,
      p_items: parsed.map((l) => ({ product_id: l.product, quantity: l.q, unit_cost_cents: l.c })) }),
    onSuccess: () => { toast.success("Pedido de compra criado."); refresh(); onDone(); }, onError: (e: Error) => toast.error(errorText(e.message)),
  });
  const set = (k: string, patch: Partial<(typeof lines)[number]>) => setLines((xs) => xs.map((x) => (x.k === k ? { ...x, ...patch } : x)));
  return (
    <form className="space-y-4" aria-label="Novo pedido de compra" onSubmit={(e) => { e.preventDefault(); if (valid) save.mutate(); }}>
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="space-y-1"><Label htmlFor="po-sup">Fornecedor</Label><select id="po-sup" className={select} value={supplier} onChange={(e) => setSupplier(e.target.value)}>
          <option value="">Escolha</option>{data.suppliers.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></div>
        <div className="space-y-1"><Label htmlFor="po-newsup">Ou cadastre um fornecedor</Label>
          <div className="flex gap-2"><Input id="po-newsup" maxLength={160} value={newSup} onChange={(e) => setNewSup(e.target.value)} />
            <Button type="button" variant="outline" disabled={newSup.trim().length < 2 || addSup.isPending} onClick={() => addSup.mutate()}>Adicionar</Button></div></div>
      </div>
      <fieldset className="space-y-2"><legend className="text-sm font-medium">Itens</legend>
        {lines.map((l, n) => (
          <div key={l.k} className="grid gap-2 sm:grid-cols-[1fr_6rem_8rem_auto] sm:items-end" data-testid="po-line">
            <div className="space-y-1"><Label htmlFor={`pp-${l.k}`}>Item</Label><select id={`pp-${l.k}`} className={select} value={l.product} onChange={(e) => set(l.k, { product: e.target.value })}>
              <option value="">Escolha</option>{data.items.map((i) => <option key={i.id} value={i.id}>{i.name} ({i.unit})</option>)}</select></div>
            <div className="space-y-1"><Label htmlFor={`pq-${l.k}`}>Qtd.</Label><Input id={`pq-${l.k}`} type="number" min={1} value={l.qty} onChange={(e) => set(l.k, { qty: e.target.value })} /></div>
            <div className="space-y-1"><Label htmlFor={`pc-${l.k}`}>Custo unit. (R$)</Label><Input id={`pc-${l.k}`} inputMode="decimal" value={l.cost} onChange={(e) => set(l.k, { cost: e.target.value })} /></div>
            {lines.length > 1 ? <Button type="button" variant="ghost" size="icon" aria-label={`Remover item ${n + 1}`} onClick={() => setLines((xs) => xs.filter((x) => x.k !== l.k))}><Trash2 aria-hidden /></Button> : <span />}
          </div>))}
        <Button type="button" variant="outline" size="sm" onClick={() => setLines((xs) => [...xs, { k: key(), product: "", qty: "1", cost: "" }])}><Plus aria-hidden />Adicionar item</Button>
      </fieldset>
      <p className="text-right font-semibold">Total do pedido: {brl(total)}</p>
      <div className="flex gap-2"><Button type="submit" disabled={!valid || save.isPending}>Criar pedido</Button><Button type="button" variant="ghost" onClick={onDone}>Cancelar</Button></div>
    </form>
  );
}

function ReceiveDialog({ salonId, order, financeEnabled, onClose }: { salonId: string; order: Order; financeEnabled: boolean; onClose: () => void }) {
  const refresh = useRefresh(salonId);
  const open = order.items.filter((i) => i.received < i.quantity);
  const [rows, setRows] = useState(() => Object.fromEntries(open.map((i) => [i.id, { qty: String(i.quantity - i.received), lot: "", exp: "" }])));
  const [req] = useState(key);
  const [reason, setReason] = useState("");
  const lines = open.map((i) => ({ i, ...rows[i.id] })).filter((r) => Number(r.qty) > 0);
  const valid = lines.length > 0 && lines.every((r) => Number(r.qty) <= r.i.quantity - r.i.received && (!r.exp || r.lot.trim()));
  const receive = useMutation({
    mutationFn: () => rpc<{ status: string; remaining: number }>("inv_receive", { p_salon: salonId, p_po: order.id, p_request_key: req,
      p_lines: lines.map((r) => ({ item_id: r.i.id, quantity: Number(r.qty), lot: r.lot || null, expires_on: r.exp || null })) }),
    onSuccess: (r) => { toast.success(r.status === "received" ? "Pedido recebido por completo." : `Recebimento parcial registrado. Faltam ${r.remaining}.`); refresh(); onClose(); },
    onError: (e: Error) => toast.error(errorText(e.message)),
  });
  const close = useMutation({ mutationFn: () => rpc<string>("inv_close_po", { p_salon: salonId, p_po: order.id, p_reason: reason }),
    onSuccess: () => { toast.success("Pedido encerrado."); refresh(); onClose(); }, onError: (e: Error) => toast.error(errorText(e.message)) });
  const bill = useMutation({ mutationFn: () => rpc("inv_bill_po", { p_salon: salonId, p_po: order.id, p_installments: 1, p_first_due: null }),
    onSuccess: () => { toast.success("Compra lançada em contas a pagar."); refresh(); onClose(); }, onError: (e: Error) => toast.error(errorText(e.message)) });
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader><DialogTitle>Pedido nº {order.number} — {order.supplier_name}</DialogTitle><DialogDescription>{PO_STATUS[order.status]} · total {brl(order.total_cents)}</DialogDescription></DialogHeader>
        <ul className="space-y-1 text-sm">{order.items.map((i) => <li key={i.id}>{i.name}: {i.received}/{i.quantity} {i.unit} · {brl(i.unit_cost_cents)} cada</li>)}</ul>
        {open.length > 0 && (order.status === "ordered" || order.status === "partial") && (
          <form aria-label="Receber mercadoria" className="space-y-3 border-t pt-3" onSubmit={(e) => { e.preventDefault(); if (valid) receive.mutate(); }}>
            {open.map((i) => (
              <div key={i.id} className="grid gap-2 sm:grid-cols-[1fr_6rem_7rem_9rem] sm:items-end">
                <p className="text-sm font-medium">{i.name}<span className="block text-xs text-muted-foreground">faltam {i.quantity - i.received} {i.unit}</span></p>
                <div className="space-y-1"><Label htmlFor={`rq-${i.id}`}>Recebido</Label><Input id={`rq-${i.id}`} type="number" min={0} max={i.quantity - i.received}
                  value={rows[i.id].qty} onChange={(e) => setRows({ ...rows, [i.id]: { ...rows[i.id], qty: e.target.value } })} /></div>
                <div className="space-y-1"><Label htmlFor={`rl-${i.id}`}>Lote</Label><Input id={`rl-${i.id}`} maxLength={60} value={rows[i.id].lot} onChange={(e) => setRows({ ...rows, [i.id]: { ...rows[i.id], lot: e.target.value } })} /></div>
                <div className="space-y-1"><Label htmlFor={`re-${i.id}`}>Validade</Label><Input id={`re-${i.id}`} type="date" value={rows[i.id].exp} onChange={(e) => setRows({ ...rows, [i.id]: { ...rows[i.id], exp: e.target.value } })} /></div>
              </div>))}
            <Button type="submit" disabled={!valid || receive.isPending}><Truck aria-hidden />Confirmar recebimento</Button>
          </form>)}
        {(order.status === "ordered" || order.status === "partial") && <div className="flex gap-2 border-t pt-3">
          <Input aria-label="Motivo para encerrar o pedido" placeholder="Motivo para encerrar (o restante não virá)" value={reason} onChange={(e) => setReason(e.target.value)} />
          <Button variant="ghost" disabled={reason.trim().length < 3 || close.isPending} onClick={() => close.mutate()}>Encerrar pedido</Button></div>}
        {financeEnabled && (order.received_cents ?? 0) > 0 && !order.billed && <Button variant="outline" disabled={bill.isPending} onClick={() => bill.mutate()}>Lançar em contas a pagar ({brl(order.received_cents ?? 0)})</Button>}
        {order.billed && <p className="text-sm text-muted-foreground">Já lançado em contas a pagar.</p>}
        <DialogFooter><Button variant="ghost" onClick={onClose}>Fechar</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function Orders({ salonId, data }: { salonId: string; data: Overview }) {
  const [creating, setCreating] = useState(false);
  const [open, setOpen] = useState<string | null>(null);
  const order = data.orders.find((o) => o.id === open);
  return (
    <div className="space-y-4">
      {creating ? <Card><CardContent className="pt-6"><NewOrder salonId={salonId} data={data} onDone={() => setCreating(false)} /></CardContent></Card>
        : <Button onClick={() => setCreating(true)} disabled={!data.items.length}><PackagePlus aria-hidden />Novo pedido de compra</Button>}
      {!data.orders.length ? <EmptyState icon={Truck} title="Nenhum pedido" description="Crie um pedido para o fornecedor e registre a entrega quando chegar." />
        : <ul className="divide-y rounded-xl border bg-card" aria-label="Pedidos de compra">{data.orders.map((o) => (
            <li key={o.id}><button type="button" onClick={() => setOpen(o.id)} className="flex w-full flex-wrap items-center justify-between gap-2 p-4 text-left hover:bg-muted/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
              <span><span className="font-medium">Pedido nº {o.number} · {o.supplier_name}</span><span className="block text-sm text-muted-foreground">{day(o.created_at)} · {o.items.length} {o.items.length === 1 ? "item" : "itens"}</span></span>
              <span className="flex items-center gap-3"><strong>{brl(o.total_cents)}</strong><Badge variant={o.status === "received" ? "default" : "secondary"}>{PO_STATUS[o.status]}</Badge></span>
            </button></li>))}</ul>}
      {order && <ReceiveDialog salonId={salonId} order={order} financeEnabled={data.finance_enabled} onClose={() => setOpen(null)} />}
    </div>
  );
}

function Movements({ salonId }: { salonId: string }) {
  const q = useQuery({ queryKey: ["inv-moves", salonId], queryFn: () => rpc<Movement[]>("inv_movements_list", { p_salon: salonId, p_product: null, p_limit: 200 }) });
  const usage = useQuery({ queryKey: ["inv-usage", salonId], queryFn: () => rpc<{ rows: { product_id: string; name: string; unit: string; consumption: number; sale: number; adjustment: number; returned: number; cost_cents: number }[] }>("inv_usage_report", { p_salon: salonId, p_from: null, p_to: null }) });
  return (
    <div className="space-y-6">
      <Card><CardHeader className="pb-2"><CardTitle className="text-base">Saídas no mês</CardTitle></CardHeader><CardContent>
        {!usage.data?.rows.length ? <p className="text-sm text-muted-foreground">Sem saídas neste mês.</p>
          : <table className="w-full text-sm" aria-label="Relatório de consumo"><thead><tr className="text-left text-muted-foreground"><th className="py-1">Item</th><th className="text-right">Consumo</th><th className="text-right">Ajustes</th><th className="text-right">Devolvido</th><th className="text-right">Custo do consumo</th></tr></thead>
              <tbody>{usage.data.rows.map((r) => <tr key={r.product_id} className="border-t"><td className="py-1.5">{r.name}</td><td className="text-right">{r.consumption} {r.unit}</td>
                <td className="text-right">{r.adjustment}</td><td className="text-right">{r.returned}</td><td className="text-right">{brl(r.cost_cents)}</td></tr>)}</tbody></table>}
      </CardContent></Card>
      {q.isLoading ? <Skeleton className="h-32 rounded-xl" /> : !q.data?.length ? <EmptyState icon={Boxes} title="Sem movimentações" description="Entradas, saídas e ajustes aparecem aqui." />
        : <ul className="divide-y rounded-xl border bg-card text-sm" aria-label="Movimentações">{q.data.map((m) => (
            <li key={m.id} className="flex flex-wrap justify-between gap-2 p-3"><span>{format(parseISO(m.at), "dd/MM HH:mm")} · {MOVE[m.kind] ?? m.kind} · {m.name}{m.lot ? ` · lote ${m.lot}` : ""}{m.reason ? ` · ${m.reason}` : ""}</span>
              <span className={m.quantity < 0 ? "text-destructive" : ""}>{m.quantity > 0 ? "+" : ""}{m.quantity} {m.unit} → {m.stock_after}</span></li>))}</ul>}
    </div>
  );
}

function Recipes({ salonId, data }: { salonId: string; data: Overview }) {
  const refresh = useRefresh(salonId);
  const q = useQuery({ queryKey: ["inv-recipes", salonId], queryFn: () => rpc<{ service_id: string; service_name: string; items: { product_id: string; name: string; unit: string; quantity: number }[] }[]>("inv_recipes", { p_salon: salonId }) });
  const [edit, setEdit] = useState<{ service: string; items: { product: string; qty: string }[] } | null>(null);
  const supplies = useMemo(() => data.items.filter((i) => i.kind !== "resale"), [data.items]);
  const save = useMutation({ mutationFn: () => rpc("inv_set_recipe", { p_salon: salonId, p_service: edit!.service, p_items: edit!.items.filter((i) => i.product).map((i) => ({ product_id: i.product, quantity: Number(i.qty) })) }),
    onSuccess: () => { toast.success("Ficha técnica salva."); setEdit(null); refresh(); }, onError: (e: Error) => toast.error(errorText(e.message)) });
  return (
    <div className="space-y-3">
      <p className="text-sm text-muted-foreground">Quanto de cada insumo um serviço gasta. Ao concluir o atendimento ou a ordem de serviço, use "Baixar materiais" para descontar do estoque — uma vez só.</p>
      {!q.data?.length ? <EmptyState icon={Boxes} title="Sem serviços" description="Cadastre serviços para montar as fichas técnicas." />
        : <ul className="divide-y rounded-xl border bg-card" aria-label="Fichas técnicas">{q.data.map((r) => (
            <li key={r.service_id} className="space-y-2 p-4">
              <div className="flex flex-wrap items-center justify-between gap-2"><span className="font-medium">{r.service_name}</span>
                <Button size="sm" variant="outline" onClick={() => setEdit({ service: r.service_id, items: r.items.length ? r.items.map((i) => ({ product: i.product_id, qty: String(i.quantity) })) : [{ product: "", qty: "1" }] })}>Editar ficha</Button></div>
              <p className="text-sm text-muted-foreground">{r.items.length ? r.items.map((i) => `${i.name}: ${i.quantity} ${i.unit}`).join(" · ") : "Sem materiais."}</p>
              {edit?.service === r.service_id && <form aria-label={`Ficha técnica de ${r.service_name}`} className="space-y-2 rounded-lg border p-3" onSubmit={(e) => { e.preventDefault(); save.mutate(); }}>
                {edit.items.map((it, n) => <div key={n} className="grid grid-cols-[1fr_6rem] gap-2">
                  <select aria-label={`Material ${n + 1}`} className={select} value={it.product} onChange={(e) => setEdit({ ...edit, items: edit.items.map((x, j) => (j === n ? { ...x, product: e.target.value } : x)) })}>
                    <option value="">Escolha</option>{supplies.map((s) => <option key={s.id} value={s.id}>{s.name} ({s.unit})</option>)}</select>
                  <Input aria-label={`Quantidade do material ${n + 1}`} type="number" min={1} value={it.qty} onChange={(e) => setEdit({ ...edit, items: edit.items.map((x, j) => (j === n ? { ...x, qty: e.target.value } : x)) })} /></div>)}
                <div className="flex flex-wrap gap-2"><Button type="button" size="sm" variant="ghost" onClick={() => setEdit({ ...edit, items: [...edit.items, { product: "", qty: "1" }] })}><Plus aria-hidden />Material</Button>
                  <Button type="submit" size="sm" disabled={edit.items.some((i) => i.product && !(Number(i.qty) >= 1)) || save.isPending}>Salvar ficha</Button>
                  <Button type="button" size="sm" variant="ghost" onClick={() => setEdit(null)}>Cancelar</Button></div>
              </form>}
            </li>))}</ul>}
    </div>
  );
}

export default function InventoryPage() {
  const { salonId, loading } = useSalonContext();
  const q = useQuery({ queryKey: ["inv-overview", salonId], enabled: !!salonId, queryFn: () => rpc<Overview>("inv_overview", { p_salon: salonId }) });
  return (
    <AdminLayout>
      <PageHeader title="Estoque" description="Insumos e produtos, compras com lote e validade, movimentações e ficha técnica dos serviços." />
      {!salonId ? (loading ? <Skeleton className="h-40 rounded-xl" /> : <p className="text-sm text-muted-foreground">Cadastre seu estabelecimento em Configurações.</p>)
        : q.isLoading ? <Skeleton className="h-40 rounded-xl" />
        : q.isError ? <p role="alert" className="text-sm text-destructive">{errorText((q.error as Error).message)}</p>
        : <Tabs defaultValue="itens" data-tour="inventory-tabs">
            <TabsList className="flex-wrap"><TabsTrigger value="itens">Itens</TabsTrigger><TabsTrigger value="compras">Compras</TabsTrigger>
              <TabsTrigger value="movimentos">Movimentações</TabsTrigger><TabsTrigger value="fichas">Ficha técnica</TabsTrigger></TabsList>
            <TabsContent value="itens" className="pt-4"><Items salonId={salonId} data={q.data!} /></TabsContent>
            <TabsContent value="compras" className="pt-4"><Orders salonId={salonId} data={q.data!} /></TabsContent>
            <TabsContent value="movimentos" className="pt-4"><Movements salonId={salonId} /></TabsContent>
            <TabsContent value="fichas" className="pt-4"><Recipes salonId={salonId} data={q.data!} /></TabsContent>
          </Tabs>}
    </AdminLayout>
  );
}
