import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { format, parseISO } from "date-fns";
import { toast } from "sonner";
import { ArrowDownCircle, ArrowUpCircle, Plus, Undo2, Wallet } from "lucide-react";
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

/** Financeiro 2.0 (RPCs fin_* da migration 20261202002800): contas, parcelas, baixas, estornos, caixa e comissões. Só dono e administrador. */
type Kind = "receivable" | "payable";
type Status = "open" | "partial" | "paid" | "cancelled";
interface Row { id: string; entry_id: string; kind: Kind; description: string; counterparty: string | null; number: number; installments: number;
  due_date: string; amount_cents: number; paid_cents: number; status: Status; overdue: boolean }
interface Entry { id: string; kind: Kind; description: string; status: Status; total_cents: number; client_name: string | null; counterparty: string | null;
  installments: { id: string; number: number; due_date: string; amount_cents: number; paid_cents: number; status: Status }[];
  payments: { id: string; installment_id: string; amount_cents: number; method: string; paid_on: string; note: string | null; reversal_of: string | null; reversed: boolean }[] }

const METHODS: Record<string, string> = { cash: "Dinheiro", pix: "Pix", card: "Cartão", transfer: "Transferência", other: "Outro" };
const STATUS: Record<Status, string> = { open: "Em aberto", partial: "Pago em parte", paid: "Pago", cancelled: "Cancelado" };
const ERRORS: Record<string, string> = {
  forbidden: "Somente o dono e administradores usam o financeiro.", module_disabled: "O módulo Financeiro completo não está ativo no seu estabelecimento.",
  invalid_entry: "Revise descrição, valor, número de parcelas e vencimento.", invalid_amount: "Informe um valor válido.",
  amount_exceeds_balance: "O valor é maior que o saldo da parcela.", cash_closed: "Abra o caixa para lançar em dinheiro.",
  cash_already_open: "Já existe um caixa aberto.", insufficient_cash: "Não há dinheiro suficiente no caixa.",
  reason_required: "Informe o motivo.", has_payments: "Estorne as baixas antes de cancelar.", already_reversed: "Esta baixa já foi estornada.",
  entry_cancelled: "Este lançamento está cancelado.", already_billed: "Esta ordem de serviço já foi lançada.", nothing_to_settle: "Não há comissões pendentes.",
  invalid_date: "A data de pagamento não pode ser futura.", client_not_found: "Cliente não encontrado.", professional_not_found: "Profissional não encontrado.",
};
const errorText = (m = "") => ERRORS[Object.keys(ERRORS).find((k) => m.includes(k)) ?? ""] ?? "Não foi possível concluir. Tente de novo.";
const select = "block h-10 w-full rounded-md border bg-background px-3 text-sm";
const day = (d: string) => format(parseISO(d), "dd/MM/yyyy");

async function rpc<T>(fn: string, args: Record<string, unknown>): Promise<T> {
  const r = await callRpc<T>(supabase, fn, args);
  if (r.error) throw new Error(r.error.message ?? "");
  return r.data as T;
}
function useRefresh(salonId: string) {
  const qc = useQueryClient();
  return () => { for (const k of ["fin-list", "fin-entry", "fin-summary", "fin-cash", "fin-comm", "fin-billable"]) void qc.invalidateQueries({ queryKey: [k, salonId] }); };
}

function Summary({ salonId }: { salonId: string }) {
  const s = useQuery({ queryKey: ["fin-summary", salonId], queryFn: () => rpc<Record<string, number>>("fin_summary", { p_salon: salonId, p_from: null, p_to: null }) });
  if (!s.data) return <Skeleton className="h-24 rounded-xl" />;
  const cards: [string, number, string?][] = [
    ["Recebido no mês", s.data.received_cents], ["Pago no mês", s.data.paid_cents],
    ["A receber", s.data.receivable_open_cents, s.data.receivable_overdue_cents ? `${brl(s.data.receivable_overdue_cents)} vencido` : undefined],
    ["A pagar", s.data.payable_open_cents, s.data.payable_overdue_cents ? `${brl(s.data.payable_overdue_cents)} vencido` : undefined],
  ];
  return (
    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4" data-testid="fin-summary">
      {cards.map(([label, v, extra]) => (
        <Card key={label}><CardContent className="pt-5"><p className="text-sm text-muted-foreground">{label}</p>
          <p className="text-xl font-semibold">{brl(v)}</p>{extra && <p className="text-xs text-destructive">{extra}</p>}</CardContent></Card>
      ))}
    </div>
  );
}

function NewEntry({ salonId, kind, onDone }: { salonId: string; kind: Kind; onDone: () => void }) {
  const { catalog } = useSalonContext();
  const refresh = useRefresh(salonId);
  const pros = useQuery({ queryKey: ["fin-pros", salonId], enabled: kind === "receivable",
    queryFn: async () => (await supabase.from("professionals").select("id, name").eq("salon_id", salonId).order("name")).data ?? [] });
  const [f, setF] = useState({ description: "", total: "", n: "1", due: format(new Date(), "yyyy-MM-dd"), client: "", counterparty: "", category: "", professional: "" });
  const total = parseBRL(f.total), n = Number(f.n);
  const valid = f.description.trim().length >= 2 && total !== null && total > 0 && Number.isInteger(n) && n >= 1 && n <= 60 && total >= n && !!f.due;
  const save = useMutation({
    mutationFn: () => rpc<string>("fin_create_entry", { p_salon: salonId, p_kind: kind, p_description: f.description, p_total_cents: total, p_installments: n,
      p_first_due: f.due, p_client: f.client || null, p_counterparty: f.counterparty || null, p_category: f.category || null,
      p_professional: f.professional || null, p_commission_rate: null }),
    onSuccess: () => { toast.success(kind === "receivable" ? "Conta a receber lançada." : "Conta a pagar lançada."); refresh(); onDone(); },
    onError: (e: Error) => toast.error(errorText(e.message)),
  });
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });
  return (
    <form className="space-y-3" aria-label={kind === "receivable" ? "Nova conta a receber" : "Nova conta a pagar"} onSubmit={(e) => { e.preventDefault(); if (valid) save.mutate(); }}>
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="space-y-1"><Label htmlFor="fe-desc">Descrição</Label><Input id="fe-desc" maxLength={200} value={f.description} onChange={set("description")} /></div>
        {kind === "receivable"
          ? <div className="space-y-1"><Label htmlFor="fe-client">Cliente (opcional)</Label>
              <select id="fe-client" className={select} value={f.client} onChange={set("client")}><option value="">Sem cliente</option>
                {catalog.clients.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></div>
          : <div className="space-y-1"><Label htmlFor="fe-cp">Fornecedor ou favorecido</Label><Input id="fe-cp" maxLength={160} value={f.counterparty} onChange={set("counterparty")} /></div>}
        <div className="space-y-1"><Label htmlFor="fe-total">Valor total (R$)</Label><Input id="fe-total" inputMode="decimal" value={f.total} onChange={set("total")} aria-invalid={!!f.total && total === null} /></div>
        <div className="grid grid-cols-2 gap-3">
          <div className="space-y-1"><Label htmlFor="fe-n">Parcelas</Label><Input id="fe-n" type="number" min={1} max={60} value={f.n} onChange={set("n")} /></div>
          <div className="space-y-1"><Label htmlFor="fe-due">1º vencimento</Label><Input id="fe-due" type="date" value={f.due} onChange={set("due")} /></div>
        </div>
        <div className="space-y-1"><Label htmlFor="fe-cat">Categoria (opcional)</Label><Input id="fe-cat" maxLength={60} value={f.category} onChange={set("category")} placeholder={kind === "payable" ? "Ex.: Aluguel" : "Ex.: Serviços"} /></div>
        {kind === "receivable" && <div className="space-y-1"><Label htmlFor="fe-pro">Profissional (comissão)</Label>
          <select id="fe-pro" className={select} value={f.professional} onChange={set("professional")}><option value="">Sem comissão</option>
            {(pros.data ?? []).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></div>}
      </div>
      {n > 1 && total !== null && total >= n && <p className="text-sm text-muted-foreground">{n} parcelas mensais de cerca de {brl(Math.floor(total / n))}.</p>}
      <div className="flex gap-2"><Button type="submit" disabled={!valid || save.isPending}>Lançar</Button><Button type="button" variant="ghost" onClick={onDone}>Cancelar</Button></div>
    </form>
  );
}

function EntryDialog({ salonId, entryId, onClose }: { salonId: string; entryId: string; onClose: () => void }) {
  const refresh = useRefresh(salonId);
  const q = useQuery({ queryKey: ["fin-entry", salonId, entryId], queryFn: () => rpc<Entry>("fin_entry_get", { p_salon: salonId, p_entry: entryId }) });
  const [pay, setPay] = useState<{ id: string; amount: string; method: string; date: string; note: string } | null>(null);
  const [reverse, setReverse] = useState<{ id: string; reason: string } | null>(null);
  const [cancel, setCancel] = useState("");
  const fail = (e: Error) => toast.error(errorText(e.message));
  const doPay = useMutation({ mutationFn: (p: NonNullable<typeof pay>) => rpc("fin_pay", { p_salon: salonId, p_installment: p.id, p_amount_cents: parseBRL(p.amount),
      p_method: p.method, p_paid_on: p.date, p_note: p.note || null }),
    onSuccess: () => { toast.success("Baixa registrada."); setPay(null); refresh(); }, onError: fail });
  const doReverse = useMutation({ mutationFn: (r: NonNullable<typeof reverse>) => rpc("fin_reverse_payment", { p_salon: salonId, p_payment: r.id, p_reason: r.reason }),
    onSuccess: () => { toast.success("Estorno registrado."); setReverse(null); refresh(); }, onError: fail });
  const doCancel = useMutation({ mutationFn: () => rpc("fin_cancel_entry", { p_salon: salonId, p_entry: entryId, p_reason: cancel }),
    onSuccess: () => { toast.success("Lançamento cancelado."); refresh(); }, onError: fail });
  const d = q.data;
  const net = d ? d.payments.reduce((s, p) => s + Number(p.amount_cents), 0) : 0;
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader><DialogTitle>{d?.description ?? "Lançamento"}</DialogTitle>
          <DialogDescription>{d ? `${d.kind === "receivable" ? "A receber" : "A pagar"} · ${brl(d.total_cents)} · ${STATUS[d.status]}${d.client_name || d.counterparty ? ` · ${d.client_name ?? d.counterparty}` : ""}` : "Carregando…"}</DialogDescription></DialogHeader>
        {!d ? <Skeleton className="h-40" /> : (
          <div className="space-y-4">
            <table className="w-full text-sm"><thead><tr className="text-left text-muted-foreground"><th className="py-1">Parcela</th><th>Vencimento</th><th className="text-right">Valor</th><th className="text-right">Pago</th><th /></tr></thead>
              <tbody>{d.installments.map((i) => (
                <tr key={i.id} className="border-t"><td className="py-1.5">{i.number}/{d.installments.length}</td><td>{day(i.due_date)}</td>
                  <td className="text-right">{brl(i.amount_cents)}</td><td className="text-right">{brl(i.paid_cents)}</td>
                  <td className="text-right">{d.status !== "cancelled" && i.status !== "paid" && <Button size="sm" variant="outline" aria-label={`Dar baixa na parcela ${i.number}`}
                    onClick={() => setPay({ id: i.id, amount: ((i.amount_cents - i.paid_cents) / 100).toFixed(2).replace(".", ","), method: "pix", date: format(new Date(), "yyyy-MM-dd"), note: "" })}>Dar baixa</Button>}</td></tr>
              ))}</tbody></table>
            {pay && <form aria-label="Registrar baixa" className="grid gap-2 rounded-lg border p-3 sm:grid-cols-4 sm:items-end" onSubmit={(e) => { e.preventDefault(); doPay.mutate(pay); }}>
              <div className="space-y-1"><Label htmlFor="pay-amount">Valor (R$)</Label><Input id="pay-amount" inputMode="decimal" value={pay.amount} onChange={(e) => setPay({ ...pay, amount: e.target.value })} /></div>
              <div className="space-y-1"><Label htmlFor="pay-method">Forma</Label><select id="pay-method" className={select} value={pay.method} onChange={(e) => setPay({ ...pay, method: e.target.value })}>
                {Object.entries(METHODS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></div>
              <div className="space-y-1"><Label htmlFor="pay-date">Data</Label><Input id="pay-date" type="date" max={format(new Date(), "yyyy-MM-dd")} value={pay.date} onChange={(e) => setPay({ ...pay, date: e.target.value })} /></div>
              <div className="flex gap-2"><Button type="submit" disabled={!(Number(parseBRL(pay.amount)) > 0) || doPay.isPending}>Confirmar baixa</Button><Button type="button" variant="ghost" onClick={() => setPay(null)}>Voltar</Button></div>
            </form>}
            {d.payments.length > 0 && <div><p className="mb-1 text-sm font-medium">Baixas e estornos</p>
              <ul className="space-y-1 text-sm" aria-label="Baixas">{d.payments.map((p) => (
                <li key={p.id} className="flex flex-wrap items-center justify-between gap-2 border-t py-1.5">
                  <span>{day(p.paid_on)} · {METHODS[p.method] ?? p.method}{p.reversal_of ? " · estorno" : ""}{p.note ? ` · ${p.note}` : ""}</span>
                  <span className="flex items-center gap-2"><span className={Number(p.amount_cents) < 0 ? "text-destructive" : ""}>{brl(p.amount_cents)}</span>
                    {!p.reversal_of && !p.reversed && <Button size="sm" variant="ghost" onClick={() => setReverse({ id: p.id, reason: "" })}><Undo2 aria-hidden />Estornar</Button>}
                    {p.reversed && <Badge variant="outline">Estornada</Badge>}</span>
                </li>))}</ul></div>}
            {reverse && <div className="space-y-2 rounded-lg border p-3"><Label htmlFor="rev-reason">Motivo do estorno</Label>
              <Input id="rev-reason" value={reverse.reason} onChange={(e) => setReverse({ ...reverse, reason: e.target.value })} />
              <div className="flex gap-2"><Button size="sm" disabled={reverse.reason.trim().length < 3 || doReverse.isPending} onClick={() => doReverse.mutate(reverse)}>Confirmar estorno</Button>
                <Button size="sm" variant="ghost" onClick={() => setReverse(null)}>Voltar</Button></div></div>}
            {d.status !== "cancelled" && net === 0 && <div className="flex gap-2 border-t pt-3"><Input aria-label="Motivo do cancelamento" placeholder="Motivo do cancelamento" value={cancel} onChange={(e) => setCancel(e.target.value)} />
              <Button variant="ghost" disabled={cancel.trim().length < 3 || doCancel.isPending} onClick={() => doCancel.mutate()}>Cancelar lançamento</Button></div>}
          </div>
        )}
        <DialogFooter><Button variant="ghost" onClick={onClose}>Fechar</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function Accounts({ salonId, kind }: { salonId: string; kind: Kind }) {
  const [creating, setCreating] = useState(false);
  const [filter, setFilter] = useState("pending");
  const [open, setOpen] = useState<string | null>(null);
  const list = useQuery({ queryKey: ["fin-list", salonId, kind, filter], queryFn: () => rpc<Row[]>("fin_list", { p_salon: salonId, p_kind: kind, p_status: filter === "all" ? null : filter, p_from: null, p_to: null }) });
  return (
    <div className="space-y-4">
      {creating ? <Card><CardContent className="pt-6"><NewEntry salonId={salonId} kind={kind} onDone={() => setCreating(false)} /></CardContent></Card>
        : <div className="flex flex-wrap items-center gap-3">
            <Button onClick={() => setCreating(true)}><Plus aria-hidden />{kind === "receivable" ? "Nova conta a receber" : "Nova conta a pagar"}</Button>
            <label className="flex items-center gap-2 text-sm">Mostrar<select className="h-10 rounded-md border bg-background px-3" value={filter} onChange={(e) => setFilter(e.target.value)}>
              <option value="pending">Em aberto</option><option value="overdue">Vencidas</option><option value="paid">Pagas</option><option value="all">Todas</option></select></label>
          </div>}
      {kind === "receivable" && <BillableOrders salonId={salonId} />}
      {list.isLoading ? <Skeleton className="h-32 rounded-xl" />
        : list.isError ? <p role="alert" className="text-sm text-destructive">{errorText((list.error as Error).message)}</p>
        : !list.data?.length ? <EmptyState icon={Wallet} title="Nada por aqui" description={kind === "receivable" ? "Lance uma conta a receber ou gere a partir de uma ordem de serviço." : "Lance contas como aluguel, fornecedores e despesas fixas."} />
        : <ul className="divide-y rounded-xl border bg-card" aria-label={kind === "receivable" ? "Contas a receber" : "Contas a pagar"}>
            {list.data.map((r) => (
              <li key={r.id}><button type="button" onClick={() => setOpen(r.entry_id)} className="flex w-full flex-wrap items-center justify-between gap-2 p-4 text-left hover:bg-muted/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                <span className="min-w-0"><span className="font-medium">{r.description}{r.installments > 1 ? ` (${r.number}/${r.installments})` : ""}</span>
                  <span className="block text-sm text-muted-foreground">{r.counterparty ?? "—"} · vence {day(r.due_date)}</span></span>
                <span className="flex items-center gap-3"><span className="font-semibold">{brl(r.amount_cents - r.paid_cents)}</span>
                  <Badge variant={r.overdue ? "destructive" : r.status === "paid" ? "default" : "secondary"}>{r.overdue ? "Vencida" : STATUS[r.status]}</Badge></span>
              </button></li>))}
          </ul>}
      {open && <EntryDialog salonId={salonId} entryId={open} onClose={() => setOpen(null)} />}
    </div>
  );
}

function BillableOrders({ salonId }: { salonId: string }) {
  const refresh = useRefresh(salonId);
  const q = useQuery({ queryKey: ["fin-billable", salonId], queryFn: () => rpc<{ id: string; number: number; title: string; total_cents: number; client_name: string }[]>("fin_billable_work_orders", { p_salon: salonId }) });
  const bill = useMutation({ mutationFn: (id: string) => rpc("fin_from_work_order", { p_salon: salonId, p_wo: id, p_installments: 1, p_first_due: null, p_professional: null }),
    onSuccess: () => { toast.success("Ordem de serviço lançada em contas a receber."); refresh(); }, onError: (e: Error) => toast.error(errorText(e.message)) });
  if (!q.data?.length) return null;
  return (
    <Card><CardHeader className="pb-2"><CardTitle className="text-base">Ordens de serviço ainda não lançadas</CardTitle></CardHeader>
      <CardContent><ul className="space-y-2" aria-label="Ordens a lançar">{q.data.map((w) => (
        <li key={w.id} className="flex flex-wrap items-center justify-between gap-2 text-sm"><span>OS nº {w.number} · {w.title} · {w.client_name}</span>
          <span className="flex items-center gap-2"><strong>{brl(w.total_cents)}</strong><Button size="sm" variant="outline" disabled={bill.isPending} onClick={() => bill.mutate(w.id)}>Lançar a receber</Button></span></li>))}</ul>
      </CardContent></Card>
  );
}

interface CashStatus { open: { opened_at: string; opening_cents: number; expected_cents: number; cash_in_cents: number; cash_out_cents: number;
  moves: { kind: string; amount_cents: number; reason: string; at: string }[] } | null;
  recent: { id: string; closed_at: string; expected_cents: number; counted_cents: number; difference_cents: number; note: string | null }[] }

function Cash({ salonId }: { salonId: string }) {
  const refresh = useRefresh(salonId);
  const q = useQuery({ queryKey: ["fin-cash", salonId], queryFn: () => rpc<CashStatus>("fin_cash_status", { p_salon: salonId }) });
  const [opening, setOpening] = useState("0");
  const [move, setMove] = useState({ kind: "withdrawal", amount: "", reason: "" });
  const [close, setClose] = useState({ counted: "", note: "" });
  const fail = (e: Error) => toast.error(errorText(e.message));
  const doOpen = useMutation({ mutationFn: () => rpc("fin_cash_open", { p_salon: salonId, p_opening_cents: parseBRL(opening) }), onSuccess: () => { toast.success("Caixa aberto."); refresh(); }, onError: fail });
  const doMove = useMutation({ mutationFn: () => rpc("fin_cash_move", { p_salon: salonId, p_kind: move.kind, p_amount_cents: parseBRL(move.amount), p_reason: move.reason }),
    onSuccess: () => { toast.success(move.kind === "withdrawal" ? "Sangria registrada." : "Suprimento registrado."); setMove({ kind: "withdrawal", amount: "", reason: "" }); refresh(); }, onError: fail });
  const doClose = useMutation({ mutationFn: () => rpc<{ difference_cents: number }>("fin_cash_close", { p_salon: salonId, p_counted_cents: parseBRL(close.counted), p_note: close.note || null }),
    onSuccess: (r) => { toast.success(r.difference_cents === 0 ? "Caixa fechado sem diferença." : `Caixa fechado com diferença de ${brl(r.difference_cents)}.`); setClose({ counted: "", note: "" }); refresh(); }, onError: fail });
  if (!q.data) return <Skeleton className="h-40 rounded-xl" />;
  const o = q.data.open;
  const counted = parseBRL(close.counted);
  const diff = o && counted !== null ? counted - o.expected_cents : 0;
  return (
    <div className="space-y-4">
      {!o ? (
        <Card><CardContent className="space-y-3 pt-6"><p className="text-sm">O caixa está fechado. Abra com o valor em dinheiro que está na gaveta.</p>
          <div className="flex flex-wrap items-end gap-2"><div className="space-y-1"><Label htmlFor="cash-opening">Valor inicial (R$)</Label><Input id="cash-opening" inputMode="decimal" value={opening} onChange={(e) => setOpening(e.target.value)} /></div>
            <Button disabled={parseBRL(opening) === null || doOpen.isPending} onClick={() => doOpen.mutate()}>Abrir caixa</Button></div></CardContent></Card>
      ) : (
        <Card data-testid="cash-open"><CardHeader className="pb-2"><CardTitle className="text-base">Caixa aberto desde {format(parseISO(o.opened_at), "dd/MM HH:mm")}</CardTitle></CardHeader>
          <CardContent className="space-y-4">
            <dl className="grid gap-2 text-sm sm:grid-cols-4">
              <div><dt className="text-muted-foreground">Abertura</dt><dd>{brl(o.opening_cents)}</dd></div>
              <div><dt className="text-muted-foreground">Entradas em dinheiro</dt><dd>{brl(o.cash_in_cents)}</dd></div>
              <div><dt className="text-muted-foreground">Saídas em dinheiro</dt><dd>{brl(o.cash_out_cents)}</dd></div>
              <div><dt className="text-muted-foreground">Esperado na gaveta</dt><dd className="font-semibold" data-testid="cash-expected">{brl(o.expected_cents)}</dd></div>
            </dl>
            {o.moves.length > 0 && <ul className="space-y-1 text-sm">{o.moves.map((m, i) => <li key={i}>{m.kind === "withdrawal" ? "Sangria" : "Suprimento"} · {brl(m.amount_cents)} · {m.reason}</li>)}</ul>}
            <form aria-label="Sangria ou suprimento" className="grid gap-2 sm:grid-cols-4 sm:items-end" onSubmit={(e) => { e.preventDefault(); doMove.mutate(); }}>
              <div className="space-y-1"><Label htmlFor="mv-kind">Movimento</Label><select id="mv-kind" className={select} value={move.kind} onChange={(e) => setMove({ ...move, kind: e.target.value })}>
                <option value="withdrawal">Sangria (retirada)</option><option value="deposit">Suprimento (entrada)</option></select></div>
              <div className="space-y-1"><Label htmlFor="mv-amount">Valor (R$)</Label><Input id="mv-amount" inputMode="decimal" value={move.amount} onChange={(e) => setMove({ ...move, amount: e.target.value })} /></div>
              <div className="space-y-1"><Label htmlFor="mv-reason">Motivo</Label><Input id="mv-reason" value={move.reason} onChange={(e) => setMove({ ...move, reason: e.target.value })} /></div>
              <Button type="submit" variant="outline" disabled={!(Number(parseBRL(move.amount)) > 0) || move.reason.trim().length < 3 || doMove.isPending}>Registrar</Button>
            </form>
            <form aria-label="Fechar caixa" className="grid gap-2 border-t pt-4 sm:grid-cols-3 sm:items-end" onSubmit={(e) => { e.preventDefault(); doClose.mutate(); }}>
              <div className="space-y-1"><Label htmlFor="cl-counted">Valor contado (R$)</Label><Input id="cl-counted" inputMode="decimal" value={close.counted} onChange={(e) => setClose({ ...close, counted: e.target.value })} /></div>
              <div className="space-y-1"><Label htmlFor="cl-note">Observação{diff !== 0 ? " (obrigatória com diferença)" : ""}</Label><Input id="cl-note" value={close.note} onChange={(e) => setClose({ ...close, note: e.target.value })} /></div>
              <Button type="submit" disabled={counted === null || (diff !== 0 && close.note.trim().length < 3) || doClose.isPending}>Fechar caixa</Button>
              {counted !== null && diff !== 0 && <p className="text-sm text-destructive sm:col-span-3" role="status">Diferença de {brl(diff)}.</p>}
            </form>
          </CardContent></Card>
      )}
      {q.data.recent.length > 0 && <div><p className="mb-2 text-sm font-medium">Fechamentos recentes</p>
        <ul className="divide-y rounded-xl border bg-card text-sm" aria-label="Fechamentos">{q.data.recent.map((r) => (
          <li key={r.id} className="flex flex-wrap justify-between gap-2 p-3"><span>{format(parseISO(r.closed_at), "dd/MM/yyyy HH:mm")}{r.note ? ` · ${r.note}` : ""}</span>
            <span>Contado {brl(r.counted_cents)} · {r.difference_cents === 0 ? "sem diferença" : `diferença ${brl(r.difference_cents)}`}</span></li>))}</ul></div>}
    </div>
  );
}

function Commissions({ salonId }: { salonId: string }) {
  const refresh = useRefresh(salonId);
  const q = useQuery({ queryKey: ["fin-comm", salonId], queryFn: () => rpc<{ professional_id: string; name: string; pending_cents: number; settled_cents: number; base_pending_cents: number }[]>("fin_commissions_summary", { p_salon: salonId }) });
  const settle = useMutation({ mutationFn: (id: string) => rpc("fin_commission_settle", { p_salon: salonId, p_professional: id, p_due: null }),
    onSuccess: () => { toast.success("Comissões fechadas e lançadas em contas a pagar."); refresh(); }, onError: (e: Error) => toast.error(errorText(e.message)) });
  if (!q.data) return <Skeleton className="h-32 rounded-xl" />;
  return (
    <div className="space-y-3">
      <p className="text-sm text-muted-foreground">A comissão nasce quando uma conta a receber com profissional é paga, pela taxa do profissional no momento do lançamento. Estorno desconta a comissão.</p>
      {!q.data.length ? <EmptyState icon={Wallet} title="Nenhuma comissão ainda" description="Lance contas a receber escolhendo o profissional para gerar comissões." />
        : <ul className="divide-y rounded-xl border bg-card" aria-label="Comissões">{q.data.map((c) => (
            <li key={c.professional_id} className="flex flex-wrap items-center justify-between gap-2 p-4">
              <span><span className="font-medium">{c.name}</span><span className="block text-sm text-muted-foreground">Sobre {brl(c.base_pending_cents)} recebidos · já fechado {brl(c.settled_cents)}</span></span>
              <span className="flex items-center gap-3"><strong>{brl(c.pending_cents)}</strong>
                <Button size="sm" variant="outline" disabled={c.pending_cents <= 0 || settle.isPending} onClick={() => settle.mutate(c.professional_id)}>Fechar e lançar a pagar</Button></span>
            </li>))}</ul>}
    </div>
  );
}

export default function FinancePage() {
  const { salonId, loading } = useSalonContext();
  return (
    <AdminLayout>
      <PageHeader title="Contas e caixa" description="Contas a receber e a pagar, parcelas, caixa do dia e comissões. Nada é cobrado automaticamente." />
      {!salonId ? (loading ? <Skeleton className="h-40 rounded-xl" /> : <p className="text-sm text-muted-foreground">Cadastre seu estabelecimento em Configurações.</p>) : (
        <div className="space-y-6" data-tour="finance-tabs">
          <Summary salonId={salonId} />
          <Tabs defaultValue="receber">
            <TabsList className="flex-wrap"><TabsTrigger value="receber"><ArrowDownCircle aria-hidden className="mr-1 h-4 w-4" />A receber</TabsTrigger>
              <TabsTrigger value="pagar"><ArrowUpCircle aria-hidden className="mr-1 h-4 w-4" />A pagar</TabsTrigger>
              <TabsTrigger value="caixa">Caixa</TabsTrigger><TabsTrigger value="comissoes">Comissões</TabsTrigger></TabsList>
            <TabsContent value="receber" className="pt-4"><Accounts salonId={salonId} kind="receivable" /></TabsContent>
            <TabsContent value="pagar" className="pt-4"><Accounts salonId={salonId} kind="payable" /></TabsContent>
            <TabsContent value="caixa" className="pt-4"><Cash salonId={salonId} /></TabsContent>
            <TabsContent value="comissoes" className="pt-4"><Commissions salonId={salonId} /></TabsContent>
          </Tabs>
        </div>
      )}
    </AdminLayout>
  );
}
