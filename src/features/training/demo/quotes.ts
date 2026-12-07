// Somente demo/treinamento: orçamentos e ordens de serviço (20261202002700) em memória, com as mesmas mensagens de erro do banco.
// Regras reais (versão congelada, hash, aprovação parcial, OS só com itens aprovados) na migration e em tests/db/quotes-work-orders.test.cjs.
import { SALON_ID, type DemoDb, type DemoRow } from "./fixtures";

type R = { data: unknown; error: { message: string } | null };
const err = (message: string): R => ({ data: null, error: { message } });
const ok = (data: unknown): R => ({ data, error: null });
const now = () => new Date().toISOString();
const itemTotal = (q: number, u: number, d = 0) => Math.max(Math.round(q * u) - d, 0);
const fakeHash = (s: string) => { let h = 0; for (const c of s) h = (Math.imul(h, 31) + c.charCodeAt(0)) | 0; return Math.abs(h).toString(16).padStart(8, "0").repeat(8); };

function seed(db: DemoDb) {
  if (db.quotes) return;
  db.quotes = []; db.work_orders = [];
}

// Ativo (animal/veículo) só do mesmo cliente, como qo_check_links no banco.
const assetOk = (db: DemoDb, asset: unknown, client: unknown) => !asset || (db.crm_assets ?? []).some((a) => a.id === asset && a.client_id === client);
const clientName = (db: DemoDb, id: unknown) => String((db.clients ?? []).find((c) => c.id === id)?.name ?? "");
const log = (r: DemoRow, action: string, detail: string | null = null) => (r.events as DemoRow[]).push({ action, at: now(), detail });

function validItems(items: unknown): DemoRow[] | null {
  if (!Array.isArray(items) || items.length === 0 || items.length > 100) return null;
  for (const i of items as DemoRow[]) {
    if (!["service", "product", "custom"].includes(String(i.kind)) || !String(i.description ?? "").trim()) return null;
    if (!(Number(i.quantity) > 0) || !(Number(i.unit_cents) >= 0)) return null;
  }
  return items as DemoRow[];
}

function quoteStatus(q: DemoRow) {
  return q.status === "sent" && q.token_expires_at && String(q.token_expires_at) < now() ? "expired" : String(q.status);
}

function decide(q: DemoRow, ids: string[], name: string, note: string | null): R {
  const v = q.version as DemoRow, items = v.items as DemoRow[];
  const all = items.map((i) => i.id);
  if (ids.some((x) => !all.includes(x))) return err("invalid_items");
  const full = items.filter((i) => !i.optional).every((i) => ids.includes(String(i.id)));
  const status = ids.length === 0 ? "rejected" : full ? "approved" : "partially_approved";
  const total = ids.length === 0 ? 0 : Math.max(items.filter((i) => ids.includes(String(i.id))).reduce((s, i) => s + Number(i.total_cents), 0) - (full ? Number(v.discount_cents) : 0), 0);
  Object.assign(v, { approved_item_ids: ids, approved_total_cents: total });
  Object.assign(q, { status, decided_at: now(), decided_name: name, decision_note: note });
  log(q, status, note);
  return ok({ status, approved_total_cents: total, at: q.decided_at });
}

export function quotesDemoRpc(db: DemoDb, name: string, args: Record<string, unknown>): R | null {
  if (!name.startsWith("quote_") && !name.startsWith("wo_")) return null;
  seed(db);
  const quotes = db.quotes!, orders = db.work_orders!;
  if (name === "quote_public_get" || name === "quote_public_decide") return err("invalid_link"); // a demo não envia links reais
  if (args.p_salon !== SALON_ID) return err("forbidden");

  if (name === "quote_list") return ok([...quotes].sort((a, b) => Number(b.number) - Number(a.number)).map((q) => ({
    id: q.id, number: q.number, title: q.title, client_id: q.client_id, client_name: clientName(db, q.client_id), status: quoteStatus(q),
    total_cents: (q.version as DemoRow | null)?.approved_total_cents ?? (q.version as DemoRow | null)?.total_cents ?? q.draft_total,
    valid_until: q.valid_until, created_at: q.created_at, decided_at: q.decided_at,
    work_order_id: orders.find((w) => w.quote_id === q.id && w.status !== "cancelled")?.id ?? null })));
  if (name === "quote_save") {
    if (!(db.clients ?? []).some((c) => c.id === args.p_client)) return err("client_not_found");
    const title = String(args.p_title ?? "").trim(); const disc = Number(args.p_discount_cents ?? 0);
    if (title.length < 2 || title.length > 160 || disc < 0) return err("invalid_quote");
    if (!assetOk(db, args.p_asset, args.p_client)) return err("cross_tenant_crm");
    const items = validItems(args.p_items); if (!items) return err("invalid_items");
    const rows: (DemoRow & { total_cents: number })[] = items.map((i) => ({ ...i, id: crypto.randomUUID(), total_cents: itemTotal(Number(i.quantity), Number(i.unit_cents), Number(i.discount_cents ?? 0)) }));
    const draft_total = Math.max(rows.filter((i) => !i.optional).reduce((s, i) => s + i.total_cents, 0) - disc, 0);
    const q: DemoRow = { id: crypto.randomUUID(), number: quotes.length + 1, client_id: args.p_client, title, notes: args.p_notes ?? null, valid_until: args.p_valid_until ?? null,
      asset_id: args.p_asset ?? null, discount_cents: disc, items: rows, draft_total, status: "draft", version: null, created_at: now(), decided_at: null, decided_name: null, decision_note: null, token_expires_at: null, events: [] };
    log(q, "created"); quotes.push(q);
    return ok(q.id);
  }
  if (name.startsWith("quote_")) {
    const q = quotes.find((x) => x.id === args.p_quote); if (!q) return err("quote_not_found");
    if (name === "quote_get") return ok({ ...q, status: quoteStatus(q), client_name: clientName(db, q.client_id) });
    if (name === "quote_send") {
      if (!["draft", "sent"].includes(String(q.status))) return err("quote_locked");
      if (q.status === "draft") {
        const items = q.items as DemoRow[], sub = items.filter((i) => !i.optional).reduce((s, i) => s + Number(i.total_cents), 0);
        q.version = { items, subtotal_cents: sub, discount_cents: q.discount_cents, total_cents: Math.max(sub - Number(q.discount_cents), 0),
          content_hash: fakeHash(String(q.title) + JSON.stringify(items)), approved_item_ids: null, approved_total_cents: null };
      }
      log(q, q.status === "sent" ? "link_renewed" : "sent");
      Object.assign(q, { status: "sent", token_expires_at: new Date(Date.now() + 7 * 86400000).toISOString() });
      return ok({ token: "0".repeat(64), expires_at: q.token_expires_at });
    }
    if (name === "quote_reopen") {
      if (!["sent", "expired"].includes(quoteStatus(q))) return err("quote_locked");
      Object.assign(q, { status: "draft", version: null, token_expires_at: null }); log(q, "reopened"); return ok(true);
    }
    if (name === "quote_cancel") {
      if (String(args.p_reason ?? "").trim().length < 3) return err("reason_required");
      if (!["draft", "sent", "expired"].includes(quoteStatus(q))) return err("quote_locked");
      q.status = "cancelled"; log(q, "cancelled", String(args.p_reason)); return ok(true);
    }
    if (name === "quote_record_decision") {
      const note = String(args.p_note ?? "").trim(); if (note.length < 3) return err("reason_required");
      if (q.status === "draft") quotesDemoRpc(db, "quote_send", { p_salon: SALON_ID, p_quote: q.id });
      if (!["sent", "expired"].includes(quoteStatus(q))) return err("already_answered");
      return decide(q, (args.p_item_ids as string[]) ?? [], clientName(db, q.client_id), "Registrado pela equipe: " + note);
    }
    return null;
  }

  const listRow = (w: DemoRow) => ({ id: w.id, number: w.number, title: w.title, client_id: w.client_id, client_name: clientName(db, w.client_id), status: w.status,
    total_cents: w.total_cents, created_at: w.created_at, quote_id: w.quote_id, steps_total: (w.steps as DemoRow[]).length,
    steps_done: (w.steps as DemoRow[]).filter((s) => s.done_at).length });
  const mkSteps = (steps: unknown) => ((steps as string[] | null) ?? []).map((s) => String(s).trim()).filter(Boolean).map((label) => ({ id: crypto.randomUUID(), label, done_at: null }));
  if (name === "wo_list") return ok([...orders].sort((a, b) => Number(b.number) - Number(a.number)).map(listRow));
  if (name === "wo_from_quote") {
    const q = quotes.find((x) => x.id === args.p_quote); if (!q) return err("quote_not_found");
    if (!["approved", "partially_approved"].includes(String(q.status))) return err("quote_not_approved");
    if (orders.some((w) => w.quote_id === q.id && w.status !== "cancelled")) return err("already_converted");
    const v = q.version as DemoRow, ids = v.approved_item_ids as string[];
    const w: DemoRow = { id: crypto.randomUUID(), number: orders.length + 1, client_id: q.client_id, asset_id: q.asset_id ?? null, quote_id: q.id, title: q.title, status: "open",
      total_cents: v.approved_total_cents, items: (v.items as DemoRow[]).filter((i) => ids.includes(String(i.id))), steps: mkSteps(args.p_steps),
      created_at: now(), delivered_to: null, delivered_at: null, events: [] };
    log(w, "created", `A partir do orçamento nº ${q.number}`); log(q, "converted"); orders.push(w);
    return ok(w.id);
  }
  if (name === "wo_create") {
    if (!(db.clients ?? []).some((c) => c.id === args.p_client)) return err("client_not_found");
    const title = String(args.p_title ?? "").trim(); if (title.length < 2 || title.length > 160) return err("invalid_work_order");
    const raw = (args.p_items as DemoRow[] | null) ?? []; const items = raw.length ? validItems(raw) : [];
    if (!items) return err("invalid_items");
    const rows: (DemoRow & { total_cents: number })[] = items.map((i) => ({ ...i, id: crypto.randomUUID(), total_cents: itemTotal(Number(i.quantity), Number(i.unit_cents), Number(i.discount_cents ?? 0)) }));
    if (!assetOk(db, args.p_asset, args.p_client)) return err("cross_tenant_crm");
    const w: DemoRow = { id: crypto.randomUUID(), number: orders.length + 1, client_id: args.p_client, asset_id: args.p_asset ?? null, quote_id: null, title, status: "open",
      total_cents: rows.reduce((s, i) => s + i.total_cents, 0), items: rows, steps: mkSteps(args.p_steps), created_at: now(), delivered_to: null, delivered_at: null, events: [] };
    log(w, "created"); orders.push(w);
    return ok(w.id);
  }
  if (name === "wo_toggle_step") {
    const w = orders.find((x) => (x.steps as DemoRow[]).some((s) => s.id === args.p_step)); if (!w) return err("step_not_found");
    if (["delivered", "cancelled"].includes(String(w.status))) return err("work_order_locked");
    const s = (w.steps as DemoRow[]).find((x) => x.id === args.p_step)!;
    s.done_at = args.p_done ? now() : null; log(w, args.p_done ? "step_done" : "step_undone", String(s.label));
    return ok(!!args.p_done);
  }
  if (name === "wo_list_templates") return ok(db.wo_checklist_templates ??= [{ id: "demo-tpl-1", name: "Entrada do veículo", asset_kind: "veiculos", version: 1,
    items: [{ label: "Riscos ou amassados", kind: "check" }, { label: "Objetos deixados no carro", kind: "text" }, { label: "Nível de combustível", kind: "text" }] }]);
  if (name === "wo_save_template") {
    const items = args.p_items as DemoRow[]; const n = String(args.p_name ?? "").trim();
    if (n.length < 2 || !Array.isArray(items) || !items.length || items.some((i) => !String(i.label ?? "").trim() || !["check", "text"].includes(String(i.kind)))) return err("invalid_template");
    const id = crypto.randomUUID(); (db.wo_checklist_templates ??= []).push({ id, name: n, asset_kind: args.p_asset_kind ?? null, items, version: 1 }); return ok(id);
  }
  const w = orders.find((x) => x.id === args.p_wo); if (!w) return err("work_order_not_found");
  const extra = (w.intake_data ??= { intake: null, photos: [], pickup_people: [] }) as { intake: DemoRow | null; photos: DemoRow[]; pickup_people: DemoRow[] };
  if (name === "wo_intake_get") return ok(extra);
  if (name === "wo_record_intake") {
    if (["delivered", "cancelled"].includes(String(w.status))) return err("work_order_locked");
    if (extra.intake) return err("intake_exists");
    const t = (db.wo_checklist_templates ?? []).find((x) => x.id === args.p_template); if (!t) return err("template_not_found");
    const items = t.items as DemoRow[]; const ans = args.p_answers as DemoRow[];
    if (!Array.isArray(ans) || ans.length !== items.length) return err("invalid_answers");
    extra.intake = { template_name: `${t.name} (v${t.version})`, answers: items.map((it, n) => ({ label: it.label, kind: it.kind, value: ans[n].value })),
      notes: args.p_notes ?? null, client_ack_name: args.p_client_ack ?? null, created_at: now() };
    log(w, "intake", String(t.name)); return ok(true);
  }
  if (name === "wo_reserve_photo") return err("invalid_photo"); // a demo não guarda arquivos
  if (name === "wo_set_pickup_people") {
    if (["delivered", "cancelled"].includes(String(w.status))) return err("work_order_locked");
    const ps = args.p_people as DemoRow[];
    if (!Array.isArray(ps) || ps.length > 5 || ps.some((p) => String(p.name ?? "").trim().length < 3)) return err("invalid_people");
    extra.pickup_people = ps.map((p) => ({ name: String(p.name).trim(), document_last4: null })); return ok(ps.length);
  }
  if (name === "wo_get") return ok({ ...w, client_name: clientName(db, w.client_id) });
  if (name === "wo_set_status") {
    const s = String(args.p_status), note = args.p_note ? String(args.p_note) : null, to = args.p_delivered_to ? String(args.p_delivered_to).trim() : "";
    if (["delivered", "cancelled"].includes(String(w.status))) return err("work_order_locked");
    if (!["open", "in_progress", "waiting_parts", "waiting_client", "ready", "delivered", "cancelled"].includes(s)) return err("invalid_status");
    if (s === "delivered" && (w.status !== "ready" || to.length < 3)) return err("delivery_requires_ready_and_name");
    const norm = (x: unknown) => String(x ?? "").trim().replace(/s+/g, " ").toLowerCase();
    if (s === "delivered" && extra.pickup_people.length && norm(to) !== norm(clientName(db, w.client_id)) && !extra.pickup_people.some((p) => norm(p.name) === norm(to))) return err("pickup_not_authorized");
    if (s === "cancelled" && (note ?? "").trim().length < 3) return err("reason_required");
    w.status = s;
    if (s === "delivered") Object.assign(w, { delivered_to: to, delivered_at: now() });
    log(w, s, to || note);
    return ok({ status: s });
  }
  return null;
}
