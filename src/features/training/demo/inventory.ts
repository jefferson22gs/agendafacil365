// Somente demo/treinamento: estoque profissional (20261202002900/2910) em memória, com as mesmas mensagens de erro do banco.
// Regras reais (opt-in, travas, FEFO, idempotência, consumo único) nas migrations e em tests/db/inventory.test.cjs.
import { SALON_ID, type DemoDb, type DemoRow } from "./fixtures";
import { demoBillPurchase } from "./finance";

type R = { data: unknown; error: { message: string } | null };
const err = (message: string): R => ({ data: null, error: { message } });
const ok = (data: unknown): R => ({ data, error: null });
const now = () => new Date().toISOString();
const localYmd = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const today = () => localYmd(new Date());
const plusDays = (n: number) => localYmd(new Date(Date.now() + n * 86400000));

type Inv = { suppliers: DemoRow[]; orders: DemoRow[]; lots: DemoRow[]; moves: DemoRow[]; requests: Map<string, { action: string; target: unknown; result: unknown }>; recipes: DemoRow[]; consumed: Map<string, unknown> };
const STATE = new WeakMap<DemoDb, Inv>();

export function seedInventoryDemo(db: DemoDb): Inv {
  let s = STATE.get(db);
  if (s) return s;
  s = { suppliers: [], orders: [], lots: [], moves: [], requests: new Map(), recipes: [], consumed: new Map() };
  STATE.set(db, s);
  const products = (db.products ??= []);
  for (const p of products) Object.assign(p, { item_kind: p.item_kind ?? "resale", unit: p.unit ?? "un", min_stock: p.min_stock ?? 3, cost_cents: p.cost_cents ?? Math.round(Number(p.price) * 45) });
  products.push({ id: "demo-inv-tinta", salon_id: SALON_ID, name: "Tintura 7.0", price: 0, stock: 4, item_kind: "supply", unit: "un", min_stock: 6, cost_cents: 1890, is_active: false, category: "Insumos" },
    { id: "demo-inv-luva", salon_id: SALON_ID, name: "Luva nitrílica", price: 0, stock: 40, item_kind: "supply", unit: "par", min_stock: 20, cost_cents: 90, is_active: false, category: "Insumos" });
  s.suppliers.push({ id: "demo-sup-1", name: "Distribuidora Beleza Pura", document: null, phone: null });
  s.lots.push({ id: "demo-lot-1", product_id: "demo-inv-tinta", code: "TN-2412", expires_on: plusDays(20), quantity: 4, created_at: now() });
  return s;
}

function move(db: DemoDb, s: Inv, productId: unknown, kind: string, qty: number, lotId: unknown, reason: unknown, ref?: string): R | number {
  const p = (db.products ?? []).find((x) => x.id === productId && x.salon_id === SALON_ID);
  if (!p) return err("product_not_found");
  const st = Number(p.stock ?? 0);
  if (st + qty < 0) return err("insufficient_stock");
  if (lotId) { const l = s.lots.find((x) => x.id === lotId)!; if (Number(l.quantity) + qty < 0) return err("insufficient_stock"); l.quantity = Number(l.quantity) + qty; }
  p.stock = st + qty;
  s.moves.unshift({ id: crypto.randomUUID(), product_id: p.id, kind, quantity: qty, stock_after: p.stock, lot_id: lotId ?? null, reason: reason || null, ref_type: ref ?? "manual", at: now() });
  return Number(p.stock);
}

function take(db: DemoDb, s: Inv, productId: unknown, qty: number, kind: string, reason: unknown, ref?: string): R | number {
  const p = (db.products ?? []).find((x) => x.id === productId);
  if (!p) return err("product_not_found");
  if (Number(p.stock ?? 0) < qty) return err("insufficient_stock");
  let left = qty, last = Number(p.stock);
  for (const l of s.lots.filter((x) => x.product_id === productId && Number(x.quantity) > 0 && (!x.expires_on || String(x.expires_on) >= today()))
    .sort((a, b) => String(a.expires_on ?? "9999").localeCompare(String(b.expires_on ?? "9999")))) {
    if (!left) break;
    const t = Math.min(left, Number(l.quantity));
    const r = move(db, s, productId, kind, -t, l.id, reason, ref); if (typeof r !== "number") return r;
    last = r; left -= t;
  }
  if (left) { const r = move(db, s, productId, kind, -left, null, reason, ref); if (typeof r !== "number") return r; last = r; }
  return last;
}

function once(s: Inv, key: unknown, action: string, target: unknown, run: () => R): R {
  const k = String(key ?? "");
  if (k.length < 8) return err("invalid_request_key");
  const prev = s.requests.get(k);
  if (prev) return prev.action === action && prev.target === target ? ok(prev.result) : err("request_key_conflict");
  const r = run();
  if (!r.error) s.requests.set(k, { action, target, result: r.data });
  return r;
}

const reason = (v: unknown) => String(v ?? "").trim().length >= 3;

export function inventoryDemoRpc(db: DemoDb, name: string, args: Record<string, unknown>): R | null {
  if (!name.startsWith("inv_")) return null;
  if (args.p_salon !== SALON_ID) return err("forbidden");
  const s = seedInventoryDemo(db);
  const products = (db.products ?? []).filter((p) => p.salon_id === SALON_ID);
  const pname = (id: unknown) => products.find((p) => p.id === id);

  if (name === "inv_overview") return ok({
    items: [...products].sort((a, b) => String(a.name).localeCompare(String(b.name))).map((p) => ({ id: p.id, name: p.name, kind: p.item_kind, unit: p.unit, stock: Number(p.stock ?? 0),
      min_stock: p.min_stock, cost_cents: p.cost_cents ?? null, price: p.price, low: Number(p.min_stock) > 0 && Number(p.stock ?? 0) <= Number(p.min_stock),
      next_expiry: s.lots.filter((l) => l.product_id === p.id && Number(l.quantity) > 0).map((l) => l.expires_on).filter(Boolean).sort()[0] ?? null })),
    suppliers: s.suppliers,
    orders: s.orders.map((o) => ({ ...o, total_cents: (o.items as DemoRow[]).reduce((t, i) => t + Number(i.quantity) * Number(i.unit_cost_cents), 0),
      received_cents: (o.items as DemoRow[]).reduce((t, i) => t + Number(i.received) * Number(i.unit_cost_cents), 0),
      billed: (db.fin_entries ?? []).some((e) => e.source === "purchase" && e.source_id === o.id && e.status !== "cancelled") })),
    expiring: s.lots.filter((l) => Number(l.quantity) > 0 && l.expires_on && String(l.expires_on) <= plusDays(30))
      .map((l) => ({ product_id: l.product_id, name: pname(l.product_id)?.name, lot: l.code, expires_on: l.expires_on, quantity: l.quantity, expired: String(l.expires_on) < today() })),
    finance_enabled: true,
  });
  if (name === "inv_upsert_item") {
    const n = String(args.p_name ?? "").trim();
    if (n.length < 2 || !["resale", "supply", "both"].includes(String(args.p_kind)) || !["un", "ml", "g", "cm", "par", "cx"].includes(String(args.p_unit)) || Number(args.p_min_stock ?? 0) < 0) return err("invalid_item");
    if (args.p_product) {
      const p = pname(args.p_product); if (!p) return err("product_not_found");
      Object.assign(p, { name: n, item_kind: args.p_kind, unit: args.p_unit, min_stock: Number(args.p_min_stock ?? 0), cost_cents: args.p_cost_cents ?? p.cost_cents, price: args.p_price ?? p.price });
      return ok(p.id);
    }
    const id = crypto.randomUUID();
    (db.products ??= []).push({ id, salon_id: SALON_ID, name: n, price: args.p_price ?? 0, stock: 0, item_kind: args.p_kind, unit: args.p_unit, min_stock: Number(args.p_min_stock ?? 0),
      cost_cents: args.p_cost_cents ?? null, is_active: args.p_kind !== "supply", category: null });
    return ok(id);
  }
  if (name === "inv_add_supplier") {
    const n = String(args.p_name ?? "").trim(); if (n.length < 2) return err("invalid_supplier");
    if (s.suppliers.some((x) => String(x.name).toLowerCase() === n.toLowerCase())) return err("supplier_exists");
    const id = crypto.randomUUID(); s.suppliers.push({ id, name: n, document: args.p_document ?? null, phone: args.p_phone ?? null }); return ok(id);
  }
  if (name === "inv_create_po") {
    const sup = s.suppliers.find((x) => x.id === args.p_supplier); if (!sup) return err("supplier_not_found");
    const items = args.p_items as DemoRow[];
    if (!Array.isArray(items) || !items.length || items.some((i) => !(Number(i.quantity) >= 1) || !(Number(i.unit_cost_cents) >= 0))) return err("invalid_items");
    if (items.some((i) => !pname(i.product_id))) return err("product_not_found");
    const id = crypto.randomUUID();
    s.orders.unshift({ id, number: s.orders.length + 1, supplier_name: sup.name, status: "ordered", created_at: now(),
      items: items.map((i) => ({ id: crypto.randomUUID(), product_id: i.product_id, name: pname(i.product_id)!.name, unit: pname(i.product_id)!.unit, quantity: Number(i.quantity), received: 0, unit_cost_cents: Number(i.unit_cost_cents) })) });
    return ok(id);
  }
  if (name === "inv_receive") return once(s, args.p_request_key, "receive", args.p_po, () => {
    const o = s.orders.find((x) => x.id === args.p_po); if (!o) return err("po_not_found");
    if (!["ordered", "partial"].includes(String(o.status))) return err("po_locked");
    const lines = args.p_lines as DemoRow[]; if (!Array.isArray(lines) || !lines.length) return err("invalid_items");
    for (const ln of lines) {
      const it = (o.items as DemoRow[]).find((i) => i.id === ln.item_id); if (!it) return err("invalid_items");
      const q = Number(ln.quantity); if (!(q >= 1)) return err("invalid_quantity");
      if (q > Number(it.quantity) - Number(it.received)) return err("exceeds_ordered");
      if (ln.expires_on && String(ln.expires_on) < today()) return err("lot_expired");
      if (ln.expires_on && !ln.lot) return err("lot_required");
    }
    for (const ln of lines) {
      const it = (o.items as DemoRow[]).find((i) => i.id === ln.item_id)!;
      let lotId: unknown = null;
      if (ln.lot) {
        let l = s.lots.find((x) => x.product_id === it.product_id && x.code === ln.lot);
        if (!l) { l = { id: crypto.randomUUID(), product_id: it.product_id, code: ln.lot, expires_on: ln.expires_on ?? null, quantity: 0, created_at: now() }; s.lots.push(l); }
        lotId = l.id;
      }
      move(db, s, it.product_id, "receipt", Number(ln.quantity), lotId, `Pedido nº ${o.number}`, "purchase_order");
      it.received = Number(it.received) + Number(ln.quantity);
      pname(it.product_id)!.cost_cents = it.unit_cost_cents;
    }
    const remaining = (o.items as DemoRow[]).reduce((t, i) => t + Number(i.quantity) - Number(i.received), 0);
    o.status = remaining ? "partial" : "received";
    return ok({ status: o.status, remaining });
  });
  if (name === "inv_close_po") {
    if (!reason(args.p_reason)) return err("reason_required");
    const o = s.orders.find((x) => x.id === args.p_po); if (!o) return err("po_not_found");
    if (!["ordered", "partial"].includes(String(o.status))) return err("po_locked");
    o.status = o.status === "ordered" ? "cancelled" : "closed"; return ok(o.status);
  }
  if (name === "inv_adjust") {
    if (!reason(args.p_reason)) return err("reason_required");
    const d = Number(args.p_delta); if (!d) return err("invalid_quantity");
    return once(s, args.p_request_key, "adjust", args.p_product, () => {
      const r = d > 0 ? move(db, s, args.p_product, "adjustment", d, null, args.p_reason) : take(db, s, args.p_product, -d, "adjustment", args.p_reason);
      return typeof r === "number" ? ok({ stock: r }) : r;
    });
  }
  if (name === "inv_return") {
    const q = Number(args.p_qty); if (!(q > 0) || !["to_supplier", "from_customer"].includes(String(args.p_direction))) return err("invalid_quantity");
    if (!reason(args.p_reason)) return err("reason_required");
    return once(s, args.p_request_key, "return", args.p_product, () => {
      const r = args.p_direction === "from_customer" ? move(db, s, args.p_product, "return_customer", q, null, args.p_reason) : take(db, s, args.p_product, q, "return_supplier", args.p_reason);
      return typeof r === "number" ? ok({ stock: r }) : r;
    });
  }
  if (name === "inv_movements_list") return ok(s.moves.filter((m) => !args.p_product || m.product_id === args.p_product).slice(0, Number(args.p_limit ?? 100))
    .map((m) => ({ ...m, name: pname(m.product_id)?.name, unit: pname(m.product_id)?.unit, lot: s.lots.find((l) => l.id === m.lot_id)?.code ?? null })));
  if (name === "inv_usage_report") {
    const month = today().slice(0, 8) + "01";
    const out = s.moves.filter((m) => Number(m.quantity) < 0 && String(m.at).slice(0, 10) >= month);
    const ids = [...new Set(out.map((m) => m.product_id))];
    return ok({ from: month, to: today(), rows: ids.map((id) => {
      const sum = (k: string[]) => -out.filter((m) => m.product_id === id && k.includes(String(m.kind))).reduce((t, m) => t + Number(m.quantity), 0);
      const p = pname(id)!;
      return { product_id: id, name: p.name, unit: p.unit, consumption: sum(["consumption"]), sale: sum(["sale"]), adjustment: sum(["adjustment", "count"]), returned: sum(["return_supplier"]), cost_cents: sum(["consumption"]) * Number(p.cost_cents ?? 0) };
    }) });
  }
  if (name === "inv_recipes") return ok((db.services ?? []).filter((x) => x.salon_id === SALON_ID).map((sv) => ({ service_id: sv.id, service_name: sv.name,
    items: s.recipes.filter((r) => r.service_id === sv.id).map((r) => ({ product_id: r.product_id, name: pname(r.product_id)?.name, unit: pname(r.product_id)?.unit, quantity: r.quantity })) })));
  if (name === "inv_set_recipe") {
    if (!(db.services ?? []).some((x) => x.id === args.p_service)) return err("service_not_found");
    const items = args.p_items as DemoRow[];
    if (!Array.isArray(items) || items.some((i) => !(Number(i.quantity) >= 1))) return err("invalid_items");
    if (items.some((i) => !pname(i.product_id))) return err("product_not_found");
    s.recipes = s.recipes.filter((r) => r.service_id !== args.p_service).concat(items.map((i) => ({ service_id: args.p_service, product_id: i.product_id, quantity: Number(i.quantity) })));
    return ok(items.length);
  }
  if (name === "inv_consume") {
    const k = `${args.p_ref_type}:${args.p_ref_id}`;
    if (s.consumed.has(k)) return ok({ status: "already_consumed", items: s.consumed.get(k) });
    const need = new Map<unknown, number>();
    if (args.p_ref_type === "work_order") {
      const w = (db.work_orders ?? []).find((x) => x.id === args.p_ref_id); if (!w || w.status === "cancelled") return err("work_order_not_found");
      for (const i of w.items as DemoRow[]) {
        if (i.kind === "product") need.set(i.product_id, (need.get(i.product_id) ?? 0) + Math.ceil(Number(i.quantity)));
        if (i.kind === "service") for (const r of s.recipes.filter((x) => x.service_id === i.service_id)) need.set(r.product_id, (need.get(r.product_id) ?? 0) + Number(r.quantity) * Math.ceil(Number(i.quantity)));
      }
    } else {
      const a = (db.appointments ?? []).find((x) => x.id === args.p_ref_id); if (!a || a.status !== "completed") return err("appointment_not_completed");
      for (const r of s.recipes.filter((x) => x.service_id === a.service_id)) need.set(r.product_id, (need.get(r.product_id) ?? 0) + Number(r.quantity));
    }
    if (!need.size) return err("no_recipe");
    for (const [id, q] of need) if (Number(pname(id)?.stock ?? 0) < q) return err("insufficient_stock");
    for (const [id, q] of need) take(db, s, id, q, "consumption", null, String(args.p_ref_type));
    const items = [...need].map(([id, q]) => ({ product_id: id, name: pname(id)?.name, quantity: q, unit: pname(id)?.unit }));
    s.consumed.set(k, items);
    return ok({ status: "consumed", items });
  }
  if (name === "inv_bill_po") {
    const o = s.orders.find((x) => x.id === args.p_po); if (!o) return err("po_not_found");
    const total = (o.items as DemoRow[]).reduce((t, i) => t + Number(i.received) * Number(i.unit_cost_cents), 0);
    if (total <= 0) return err("nothing_received");
    if ((db.fin_entries ?? []).some((e) => e.source === "purchase" && e.source_id === o.id && e.status !== "cancelled")) return err("already_billed");
    return demoBillPurchase(db, { description: `Compra nº ${o.number} — ${o.supplier_name}`, total, n: Number(args.p_installments ?? 1), supplier: String(o.supplier_name), poId: o.id });
  }
  return null;
}
