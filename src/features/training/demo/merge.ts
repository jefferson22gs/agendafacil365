// Somente demo/treinamento: fusão de cadastros em memória. Regras reais (transação, versão da prévia, mapa de referências,
// delegações, opt-out, snapshot) em 20261202002200_crm_client_merge.sql.
import { SALON_ID, type DemoDb, type DemoRow } from "./fixtures";

type R = { data: unknown; error: { message: string } | null };
const err = (message: string): R => ({ data: null, error: { message } });
const key = (v: unknown) => { const d = String(v ?? "").replace(/\D/g, "").replace(/^0+/, ""); return (d.length === 12 || d.length === 13) && d.startsWith("55") ? d.slice(2) : d; };
const REFS: [string, string][] = [["appointments", "client_id"], ["payments", "client_id"], ["crm_tasks", "client_id"], ["crm_deals", "client_id"],
  ["crm_client_tags", "client_id"], ["waitlist", "client_id"], ["crm_assets", "client_id"], ["reviews", "client_id"]];

export function mergeDemoRpc(db: DemoDb, name: string, args: Record<string, unknown>): R | null {
  if (!["crm_merge_candidates", "crm_merge_preview", "crm_merge_clients", "crm_merge_history"].includes(name)) return null;
  if (args.p_salon !== SALON_ID) return err("forbidden");
  const all = (db.clients ?? []).filter((c) => c.salon_id === SALON_ID && !c.merged_into);
  const merges = (db.crm_client_merges ??= []);
  const version = (a: DemoRow, b: DemoRow) => JSON.stringify([a, b]).length + ":" + String(a.updated_at) + String(b.updated_at) + String(a.email) + String(b.email);

  if (name === "crm_merge_candidates") {
    const out: unknown[] = [];
    for (let i = 0; i < all.length; i++) for (let j = i + 1; j < all.length; j++) {
      const a = all[i], b = all[j], reasons: string[] = [];
      if (key(a.phone).length >= 10 && key(a.phone) === key(b.phone)) reasons.push("phone");
      if (a.email && String(a.email).toLowerCase() === String(b.email ?? "").toLowerCase()) reasons.push("email");
      if (String(a.name).toLowerCase() === String(b.name).toLowerCase()) reasons.push("name");
      if (reasons.length) out.push({ a: a.id, b: b.id, a_name: a.name, b_name: b.name, reasons });
    }
    return { data: out.slice(0, 50), error: null };
  }
  if (name === "crm_merge_history") return { data: merges, error: null };
  const k = all.find((c) => c.id === args.p_keep), a = all.find((c) => c.id === args.p_absorb);
  if (!k || !a) return err(merges.some((m) => m.absorbed === args.p_absorb || m.absorbed === args.p_keep) ? "already_merged" : "client_not_found");
  const references: Record<string, number> = {};
  for (const [t, c] of REFS) { const n = (db[t] ?? []).filter((r) => r[c] === a.id).length; if (n) references[`${t}.${c}`] = n; }
  const conflicts = (k.marketing_opt_out ?? false) !== (a.marketing_opt_out ?? false)
    ? [{ type: "marketing_preferences_differ", blocking: false, result: "opt_out" }] : [];
  const side = (c: DemoRow) => ({ id: c.id, name: c.name, phone: c.phone ?? null, email: c.email ?? null, birth_date: c.birth_date ?? null, notes: c.notes ?? null,
    created_at: c.created_at, marketing_opt_out: !!c.marketing_opt_out, marketing_consent: false });
  if (name === "crm_merge_preview") return { data: { keep: side(k), absorb: side(a), references, conflicts, version: version(k, a), blocked: false }, error: null };
  // crm_merge_clients
  const dup = merges.find((m) => m.request_key === args.p_request_key);
  if (dup) return { data: { merge_id: dup.id, duplicate: true, moved: dup.moved }, error: null };
  if (args.p_version !== version(k, a)) return err("stale_preview");
  for (const [t, c] of REFS) for (const r of db[t] ?? []) if (r[c] === a.id) r[c] = k.id;
  Object.assign(k, { email: k.email || a.email, phone: k.phone || a.phone, notes: [k.notes, a.notes].filter(Boolean).join("\n— Do cadastro unido: ") || null,
    marketing_opt_out: !!(k.marketing_opt_out || a.marketing_opt_out), updated_at: new Date().toISOString() });
  Object.assign(a, { merged_into: k.id, merged_at: new Date().toISOString() });
  const m = { id: crypto.randomUUID(), request_key: args.p_request_key, absorbed: a.id, kept_client_id: k.id, kept_name: k.name, absorbed_name: a.name,
    moved: references, reason: args.p_reason ?? null, created_at: new Date().toISOString() };
  merges.push(m);
  return { data: { merge_id: m.id, duplicate: false, moved: references }, error: null };
}
