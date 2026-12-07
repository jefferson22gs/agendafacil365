// Somente demo/treinamento: Financeiro 2.0 (20261202002800) em memória, com as mesmas mensagens de erro do banco.
// Regras reais (parcelas, baixas imutáveis, estorno único, caixa, comissões) na migration e em tests/db/finance-v2.test.cjs.
import { SALON_ID, type DemoDb, type DemoRow } from "./fixtures";

type R = { data: unknown; error: { message: string } | null };
const err = (message: string): R => ({ data: null, error: { message } });
const ok = (data: unknown): R => ({ data, error: null });
const now = () => new Date().toISOString();
const today = () => new Date().toISOString().slice(0, 10);
const addMonths = (ymd: string, n: number) => { const d = new Date(ymd + "T12:00:00"); d.setMonth(d.getMonth() + n); return d.toISOString().slice(0, 10); };
const split = (total: number, n: number) => Array.from({ length: n }, (_, i) => Math.floor(total / n) + (i < total % n ? 1 : 0));

type Fin = { entries: DemoRow[]; installments: DemoRow[]; payments: DemoRow[]; sessions: DemoRow[]; moves: DemoRow[]; commissions: DemoRow[] };
function state(db: DemoDb): Fin {
  if (!db.fin_entries) {
    db.fin_entries = []; db.fin_installments = []; db.fin_payments = []; db.fin_cash_sessions = []; db.fin_cash_moves = []; db.fin_commissions = [];
    const f = state(db);
    insert(db, f, { kind: "payable", description: "Aluguel do espaço", total: 250000, n: 1, due: addMonths(today(), 0), counterparty: "Imobiliária Centro", category: "Aluguel" });
    insert(db, f, { kind: "receivable", description: "Pacote 4 sessões", total: 48000, n: 2, due: today(), client: (db.clients ?? [])[0]?.id ?? null });
  }
  return { entries: db.fin_entries, installments: db.fin_installments!, payments: db.fin_payments!, sessions: db.fin_cash_sessions!, moves: db.fin_cash_moves!, commissions: db.fin_commissions! };
}

function insert(db: DemoDb, f: Fin, a: { kind: string; description: string; total: number; n: number; due: string; client?: unknown; counterparty?: unknown;
  category?: unknown; professional?: unknown; source?: string; source_id?: unknown }): R {
  if (!["receivable", "payable"].includes(a.kind) || a.description.trim().length < 2 || !(a.total > 0) || !Number.isInteger(a.n) || a.n < 1 || a.n > 60 || a.total < a.n || !a.due) return err("invalid_entry");
  if (a.client && !(db.clients ?? []).some((c) => c.id === a.client)) return err("client_not_found");
  let rate: number | null = null;
  if (a.professional) {
    const p = (db.professionals ?? []).find((x) => x.id === a.professional); if (!p) return err("professional_not_found");
    rate = Number(p.commission_rate ?? 0);
  }
  const id = crypto.randomUUID();
  f.entries.push({ id, kind: a.kind, description: a.description.trim(), total_cents: a.total, status: "open", client_id: a.client ?? null, counterparty: a.counterparty || null,
    category: a.category || null, professional_id: a.professional ?? null, commission_rate: rate, source: a.source ?? "manual", source_id: a.source_id ?? null, created_at: now() });
  split(a.total, a.n).forEach((amount, i) => f.installments.push({ id: crypto.randomUUID(), entry_id: id, number: i + 1, due_date: addMonths(a.due, i), amount_cents: amount, paid_cents: 0, status: "open" }));
  return ok(id);
}

function refresh(f: Fin, entryId: unknown) {
  const e = f.entries.find((x) => x.id === entryId)!; const ins = f.installments.filter((i) => i.entry_id === entryId);
  for (const i of ins) i.status = e.status === "cancelled" ? "cancelled" : Number(i.paid_cents) >= Number(i.amount_cents) ? "paid" : Number(i.paid_cents) > 0 ? "partial" : "open";
  if (e.status !== "cancelled") e.status = ins.every((i) => i.status === "paid") ? "paid" : ins.some((i) => Number(i.paid_cents) > 0) ? "partial" : "open";
}
const openSession = (f: Fin) => f.sessions.find((s) => !s.closed_at);
function expected(f: Fin, s: DemoRow) {
  const pays = f.payments.filter((p) => p.cash_session_id === s.id).reduce((t, p) => t + (f.entries.find((e) => e.id === p.entry_id)!.kind === "receivable" ? 1 : -1) * Number(p.amount_cents), 0);
  const mv = f.moves.filter((m) => m.session_id === s.id).reduce((t, m) => t + (m.kind === "deposit" ? 1 : -1) * Number(m.amount_cents), 0);
  return Number(s.opening_cents) + pays + mv;
}
const nameOf = (db: DemoDb, e: DemoRow) => (e.client_id ? String((db.clients ?? []).find((c) => c.id === e.client_id)?.name ?? "") : null) ?? null;

export function financeDemoRpc(db: DemoDb, name: string, args: Record<string, unknown>): R | null {
  if (!name.startsWith("fin_")) return null;
  if (args.p_salon !== SALON_ID) return err("forbidden");
  const f = state(db);

  if (name === "fin_create_entry") return insert(db, f, { kind: String(args.p_kind), description: String(args.p_description ?? ""), total: Number(args.p_total_cents),
    n: Number(args.p_installments ?? 1), due: String(args.p_first_due ?? today()), client: args.p_client, counterparty: args.p_counterparty, category: args.p_category, professional: args.p_professional });
  if (name === "fin_list") {
    const t = today(), st = args.p_status;
    const rows = f.installments.map((i) => ({ i, e: f.entries.find((e) => e.id === i.entry_id)! }))
      .filter(({ i, e }) => (!args.p_kind || e.kind === args.p_kind) && (!st || (st === "pending" && ["open", "partial"].includes(String(i.status)))
        || (st === "overdue" && ["open", "partial"].includes(String(i.status)) && String(i.due_date) < t) || i.status === st))
      .sort((a, b) => String(a.i.due_date).localeCompare(String(b.i.due_date)) || Number(a.i.number) - Number(b.i.number));
    return ok(rows.map(({ i, e }) => ({ id: i.id, entry_id: e.id, kind: e.kind, description: e.description, category: e.category, counterparty: nameOf(db, e) ?? e.counterparty,
      number: i.number, installments: f.installments.filter((x) => x.entry_id === e.id).length, due_date: i.due_date, amount_cents: i.amount_cents, paid_cents: i.paid_cents,
      status: i.status, overdue: ["open", "partial"].includes(String(i.status)) && String(i.due_date) < t, source: e.source })));
  }
  if (name === "fin_entry_get") {
    const e = f.entries.find((x) => x.id === args.p_entry); if (!e) return err("entry_not_found");
    return ok({ ...e, client_name: nameOf(db, e), installments: f.installments.filter((i) => i.entry_id === e.id).sort((a, b) => Number(a.number) - Number(b.number)),
      payments: f.payments.filter((p) => p.entry_id === e.id).map((p) => ({ ...p, reversed: f.payments.some((r) => r.reversal_of === p.id) })) });
  }
  if (name === "fin_pay") {
    const i = f.installments.find((x) => x.id === args.p_installment); if (!i) return err("installment_not_found");
    const e = f.entries.find((x) => x.id === i.entry_id)!; if (e.status === "cancelled") return err("entry_cancelled");
    const amount = Number(args.p_amount_cents), method = String(args.p_method), date = String(args.p_paid_on ?? today());
    if (!(amount > 0)) return err("invalid_amount");
    if (amount > Number(i.amount_cents) - Number(i.paid_cents)) return err("amount_exceeds_balance");
    if (!["cash", "pix", "card", "transfer", "other"].includes(method)) return err("invalid_method");
    if (date > today()) return err("invalid_date");
    let session: DemoRow | undefined;
    if (method === "cash") { session = openSession(f); if (!session) return err("cash_closed"); if (e.kind === "payable" && expected(f, session) < amount) return err("insufficient_cash"); }
    const pay = { id: crypto.randomUUID(), entry_id: e.id, installment_id: i.id, amount_cents: amount, method, paid_on: date, cash_session_id: session?.id ?? null, reversal_of: null, note: args.p_note ?? null, created_at: now() };
    f.payments.push(pay); i.paid_cents = Number(i.paid_cents) + amount; refresh(f, e.id);
    if (e.kind === "receivable" && e.professional_id && Number(e.commission_rate) > 0)
      f.commissions.push({ id: crypto.randomUUID(), professional_id: e.professional_id, payment_id: pay.id, base_cents: amount, rate: e.commission_rate, amount_cents: Math.round(amount * Number(e.commission_rate) / 100), settlement_entry_id: null });
    return ok({ payment_id: pay.id, installment_status: i.status, entry_status: e.status });
  }
  if (name === "fin_reverse_payment") {
    const reason = String(args.p_reason ?? "").trim(); if (reason.length < 3) return err("reason_required");
    const p = f.payments.find((x) => x.id === args.p_payment && !x.reversal_of); if (!p) return err("payment_not_found");
    if (f.payments.some((x) => x.reversal_of === p.id)) return err("already_reversed");
    const e = f.entries.find((x) => x.id === p.entry_id)!;
    let session: DemoRow | undefined;
    if (p.method === "cash") { session = openSession(f); if (!session) return err("cash_closed"); if (e.kind === "receivable" && expected(f, session) < Number(p.amount_cents)) return err("insufficient_cash"); }
    const rev = { id: crypto.randomUUID(), entry_id: p.entry_id, installment_id: p.installment_id, amount_cents: -Number(p.amount_cents), method: p.method, paid_on: today(), cash_session_id: session?.id ?? null, reversal_of: p.id, note: reason, created_at: now() };
    f.payments.push(rev);
    const i = f.installments.find((x) => x.id === p.installment_id)!; i.paid_cents = Number(i.paid_cents) - Number(p.amount_cents); refresh(f, e.id);
    const c = f.commissions.find((x) => x.payment_id === p.id);
    if (c) f.commissions.push({ ...c, id: crypto.randomUUID(), payment_id: rev.id, base_cents: -Number(c.base_cents), amount_cents: -Number(c.amount_cents), settlement_entry_id: null });
    return ok(rev.id);
  }
  if (name === "fin_cancel_entry") {
    if (String(args.p_reason ?? "").trim().length < 3) return err("reason_required");
    const e = f.entries.find((x) => x.id === args.p_entry); if (!e) return err("entry_not_found");
    if (e.status === "cancelled") return err("entry_cancelled");
    if (f.payments.filter((p) => p.entry_id === e.id).reduce((t, p) => t + Number(p.amount_cents), 0) !== 0) return err("has_payments");
    e.status = "cancelled"; refresh(f, e.id);
    if (e.source === "commission") for (const c of f.commissions) if (c.settlement_entry_id === e.id) c.settlement_entry_id = null;
    return ok(true);
  }
  if (name === "fin_billable_work_orders") return ok((db.work_orders ?? []).filter((w) => w.status !== "cancelled" && Number(w.total_cents) > 0
    && !f.entries.some((e) => e.source === "work_order" && e.source_id === w.id && e.status !== "cancelled"))
    .map((w) => ({ id: w.id, number: w.number, title: w.title, status: w.status, total_cents: w.total_cents, client_name: String((db.clients ?? []).find((c) => c.id === w.client_id)?.name ?? "") })));
  if (name === "fin_from_work_order") {
    const w = (db.work_orders ?? []).find((x) => x.id === args.p_wo); if (!w) return err("work_order_not_found");
    if (w.status === "cancelled" || !(Number(w.total_cents) > 0)) return err("work_order_not_billable");
    if (f.entries.some((e) => e.source === "work_order" && e.source_id === w.id && e.status !== "cancelled")) return err("already_billed");
    return insert(db, f, { kind: "receivable", description: `OS nº ${w.number} — ${w.title}`, total: Number(w.total_cents), n: Number(args.p_installments ?? 1),
      due: String(args.p_first_due ?? today()), client: w.client_id, category: "Ordens de serviço", professional: args.p_professional, source: "work_order", source_id: w.id });
  }
  if (name === "fin_cash_status") {
    const s = openSession(f);
    const sum = (kind: string) => s ? f.payments.filter((p) => p.cash_session_id === s.id && f.entries.find((e) => e.id === p.entry_id)!.kind === kind).reduce((t, p) => t + Number(p.amount_cents), 0) : 0;
    return ok({ open: s ? { id: s.id, opened_at: s.opened_at, opening_cents: s.opening_cents, expected_cents: expected(f, s), cash_in_cents: sum("receivable"), cash_out_cents: sum("payable"),
      moves: f.moves.filter((m) => m.session_id === s.id) } : null,
      recent: f.sessions.filter((x) => x.closed_at).sort((a, b) => String(b.closed_at).localeCompare(String(a.closed_at))).slice(0, 10)
        .map((x) => ({ ...x, difference_cents: Number(x.counted_cents) - Number(x.expected_cents) })) });
  }
  if (name === "fin_cash_open") {
    const v = Number(args.p_opening_cents); if (!(v >= 0)) return err("invalid_amount");
    if (openSession(f)) return err("cash_already_open");
    const id = crypto.randomUUID(); f.sessions.push({ id, opened_at: now(), opening_cents: v, closed_at: null }); return ok(id);
  }
  if (name === "fin_cash_move") {
    const amount = Number(args.p_amount_cents), kind = String(args.p_kind);
    if (!["withdrawal", "deposit"].includes(kind) || !(amount > 0)) return err("invalid_amount");
    if (String(args.p_reason ?? "").trim().length < 3) return err("reason_required");
    const s = openSession(f); if (!s) return err("cash_closed");
    if (kind === "withdrawal" && expected(f, s) < amount) return err("insufficient_cash");
    const id = crypto.randomUUID(); f.moves.push({ id, session_id: s.id, kind, amount_cents: amount, reason: String(args.p_reason).trim(), at: now() }); return ok(id);
  }
  if (name === "fin_cash_close") {
    const counted = Number(args.p_counted_cents); if (!(counted >= 0)) return err("invalid_amount");
    const s = openSession(f); if (!s) return err("cash_closed");
    const exp = expected(f, s);
    if (counted !== exp && String(args.p_note ?? "").trim().length < 3) return err("reason_required");
    Object.assign(s, { closed_at: now(), expected_cents: exp, counted_cents: counted, note: args.p_note || null });
    return ok({ expected_cents: exp, counted_cents: counted, difference_cents: counted - exp });
  }
  if (name === "fin_commissions_summary") {
    const by = new Map<string, DemoRow[]>(); for (const c of f.commissions) by.set(String(c.professional_id), [...(by.get(String(c.professional_id)) ?? []), c]);
    return ok([...by.entries()].map(([id, cs]) => ({ professional_id: id, name: String((db.professionals ?? []).find((p) => p.id === id)?.name ?? "Profissional"),
      pending_cents: cs.filter((c) => !c.settlement_entry_id).reduce((t, c) => t + Number(c.amount_cents), 0),
      settled_cents: cs.filter((c) => c.settlement_entry_id).reduce((t, c) => t + Number(c.amount_cents), 0),
      base_pending_cents: cs.filter((c) => !c.settlement_entry_id).reduce((t, c) => t + Number(c.base_cents), 0), count: cs.length })));
  }
  if (name === "fin_commission_settle") {
    const pending = f.commissions.filter((c) => c.professional_id === args.p_professional && !c.settlement_entry_id);
    const total = pending.reduce((t, c) => t + Number(c.amount_cents), 0); if (total <= 0) return err("nothing_to_settle");
    const pro = String((db.professionals ?? []).find((p) => p.id === args.p_professional)?.name ?? "profissional");
    const r = insert(db, f, { kind: "payable", description: `Comissões — ${pro}`, total, n: 1, due: String(args.p_due ?? today()), counterparty: pro, category: "Comissões", source: "commission" });
    if (r.error) return r; for (const c of pending) c.settlement_entry_id = r.data; return r;
  }
  if (name === "fin_summary") {
    const t = today(), month = t.slice(0, 8) + "01";
    const paidIn = (kind: string) => f.payments.filter((p) => String(p.paid_on) >= month && String(p.paid_on) <= t && f.entries.find((e) => e.id === p.entry_id)!.kind === kind).reduce((s, p) => s + Number(p.amount_cents), 0);
    const open = (kind: string, overdue = false) => f.installments.filter((i) => ["open", "partial"].includes(String(i.status)) && f.entries.find((e) => e.id === i.entry_id)!.kind === kind && (!overdue || String(i.due_date) < t))
      .reduce((s, i) => s + Number(i.amount_cents) - Number(i.paid_cents), 0);
    return ok({ from: month, to: t, received_cents: paidIn("receivable"), paid_cents: paidIn("payable"), receivable_open_cents: open("receivable"), receivable_overdue_cents: open("receivable", true),
      payable_open_cents: open("payable"), payable_overdue_cents: open("payable", true), commissions_pending_cents: f.commissions.filter((c) => !c.settlement_entry_id).reduce((s, c) => s + Number(c.amount_cents), 0) });
  }
  return null;
}

/** Conta a pagar de uma compra recebida (usado pela demo do estoque). */
export function demoBillPurchase(db: DemoDb, a: { description: string; total: number; n: number; supplier: string; poId: unknown }) {
  return insert(db, state(db), { kind: "payable", description: a.description, total: a.total, n: a.n, due: today(), counterparty: a.supplier, category: "Compras", source: "purchase", source_id: a.poId });
}

/** Conta a receber de uma mensalidade (usado pela demo de matrículas). */
export function demoBillMembership(db: DemoDb, a: { description: string; total: number; client: unknown; due: string }) {
  if (!(a.total > 0)) return null;
  return insert(db, state(db), { kind: "receivable", description: a.description, total: a.total, n: 1, due: a.due, client: a.client, category: "Mensalidades", source: "membership", source_id: crypto.randomUUID() });
}

/** Comanda fechada: título a receber já pago (usado pela demo de comandas). */
export function demoBillTab(db: DemoDb, a: { description: string; total: number; client: unknown }) {
  if (!(a.total > 0)) return null;
  const f = state(db);
  const r = insert(db, f, { kind: "receivable", description: a.description, total: a.total, n: 1, due: today(), client: a.client, category: "Comandas", source: "tab", source_id: crypto.randomUUID() });
  if (r.error) return r;
  const inst = f.installments.find((i) => i.entry_id === r.data)!;
  f.payments.push({ id: crypto.randomUUID(), entry_id: r.data, installment_id: inst.id, amount_cents: a.total, method: "pix", paid_on: today(), cash_session_id: null, reversal_of: null, note: a.description, created_at: new Date().toISOString() });
  inst.paid_cents = a.total; refresh(f, r.data);
  return r;
}
