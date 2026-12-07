// Somente demo/treinamento: comandas (20261202003600) em memória. Fechar baixa produtos e cria títulos pagos (mesmo formato do banco).
import { SALON_ID, type DemoDb, type DemoRow } from "./fixtures";
import { demoBillTab } from "./finance";

type R = { data: unknown; error: { message: string } | null };
const err = (message: string): R => ({ data: null, error: { message } });
const ok = (data: unknown): R => ({ data, error: null });

export function tabsDemoRpc(db: DemoDb, name: string, args: Record<string, unknown>): R | null {
  if (!name.startsWith("tab_")) return null;
  if (args.p_salon !== SALON_ID) return err("forbidden");
  const tabs = (db.tabs ??= []);
  const clientName = (id: unknown) => String((db.clients ?? []).find((c) => c.id === id)?.name ?? "");
  const proName = (id: unknown) => (db.professionals ?? []).find((p) => p.id === id)?.name ?? null;
  const view = (t: DemoRow) => ({ ...t, client_name: clientName(t.client_id), subtotal_cents: (t.items as DemoRow[]).reduce((s, i) => s + Number(i.quantity) * Number(i.unit_cents), 0),
    items: (t.items as DemoRow[]).map((i) => ({ ...i, professional_name: proName(i.professional_id) })) });
  if (name === "tab_list") return ok(tabs.filter((t) => !args.p_status || t.status === args.p_status).map(view).reverse());
  if (name === "tab_open") {
    if (!(db.clients ?? []).some((c) => c.id === args.p_client)) return err("client_not_found");
    const id = crypto.randomUUID();
    tabs.push({ id, number: tabs.length + 1, client_id: args.p_client, status: "open", created_at: new Date().toISOString(), closed_at: null, discount_cents: 0, total_cents: null, payment_method: null, items: [] });
    return ok(id);
  }
  if (name === "tab_remove_item") {
    for (const t of tabs) if (t.status === "open") t.items = (t.items as DemoRow[]).filter((i) => i.id !== args.p_item);
    return ok(true);
  }
  const t = tabs.find((x) => x.id === args.p_tab); if (!t) return err("tab_not_found");
  if (name === "tab_add_item") {
    if (t.status !== "open") return err("tab_locked");
    const src = args.p_kind === "service" ? db.services : db.products;
    const ref = (src ?? []).find((x) => x.id === args.p_ref && x.salon_id === SALON_ID); if (!ref) return err("item_not_found");
    const id = crypto.randomUUID();
    (t.items as DemoRow[]).push({ id, kind: args.p_kind, product_id: args.p_kind === "product" ? ref.id : null, description: ref.name, quantity: Number(args.p_quantity), unit_cents: Math.round(Number(ref.price ?? 0) * 100), professional_id: args.p_professional ?? null });
    return ok(id);
  }
  if (name === "tab_cancel") {
    if (String(args.p_reason ?? "").trim().length < 3) return err("reason_required");
    if (t.status !== "open") return err("tab_locked");
    t.status = "cancelled"; return ok(true);
  }
  if (name === "tab_close") {
    if (t.status === "closed") return ok({ status: "closed", total_cents: t.total_cents, repeated: true });
    if (t.status !== "open") return err("tab_locked");
    const items = t.items as DemoRow[];
    const sub = items.reduce((s, i) => s + Number(i.quantity) * Number(i.unit_cents), 0);
    if (sub <= 0) return err("empty_tab");
    const disc = Number(args.p_discount_cents ?? 0); if (disc < 0 || disc > sub) return err("invalid_discount");
    const products = items.filter((i) => i.kind === "product");
    const need = new Map<unknown, number>(); for (const i of products) need.set(i.product_id, (need.get(i.product_id) ?? 0) + Number(i.quantity));
    for (const [id, q] of need) { const p = (db.products ?? []).find((x) => x.id === id); if (!p || Number(p.stock ?? 0) < q) return err("insufficient_stock"); }
    for (const [id, q] of need) { const p = (db.products ?? []).find((x) => x.id === id)!; p.stock = Number(p.stock) - q; }
    demoBillTab(db, { description: `Comanda nº ${t.number}`, total: sub - disc, client: t.client_id });
    Object.assign(t, { status: "closed", total_cents: sub - disc, discount_cents: disc, payment_method: args.p_method, closed_at: new Date().toISOString() });
    return ok({ status: "closed", total_cents: sub - disc, repeated: false });
  }
  return null;
}
