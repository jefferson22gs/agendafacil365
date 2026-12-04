// Somente demo/treinamento: importação de clientes em memória. Regra real em 20261202001900_crm_import.sql
// (crm_import_preview / crm_import_clients). Mesmo contrato de retorno; mesma chave de telefone (portal_phone_key).
// Registrar no rpc() de mockSupabase.ts como crmDemoRpc, chamando persist() quando name === "crm_import_clients".
import { SALON_ID, type DemoDb } from "@/features/training/demo/fixtures";

type R = { data: unknown; error: { message: string } | null };
type Row = { row?: number; name?: string; phone?: string | null; email?: string | null; birth_date?: string | null; notes?: string | null };
const digits = (v: unknown) => { const d = String(v ?? "").replace(/\D/g, "").replace(/^0+/, ""); return (d.length === 12 || d.length === 13) && d.startsWith("55") ? d.slice(2) : d; };

function classify(db: DemoDb, rows: Row[]) {
  const clients = (db.clients ?? []).filter((c) => c.salon_id === SALON_ID);
  const seenP = new Set<string>(), seenE = new Set<string>();
  return rows.map((r, i) => {
    const row = typeof r.row === "number" ? r.row : i + 1;
    const name = String(r.name ?? "").trim(), phone = r.phone || null, email = r.email ? String(r.email).trim().toLowerCase() : null;
    const base = { row, name, phone, email, birth_date: r.birth_date || null, notes: r.notes || null };
    const bad = !name || name.length > 120 ? "invalid_name" : !phone && !email ? "missing_contact"
      : phone && !/^\+[1-9]\d{7,14}$/.test(phone) ? "invalid_phone" : email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email) ? "invalid_email" : null;
    if (bad) return { ...base, status: "invalid", reason: bad, client_id: null, client_name: null };
    const pk = phone ? digits(phone) : null;
    if ((pk && seenP.has(pk)) || (email && seenE.has(email))) return { ...base, status: "duplicate_in_file", reason: "duplicate_in_file", client_id: null, client_name: null };
    if (pk) seenP.add(pk); if (email) seenE.add(email);
    const byP = pk ? clients.filter((c) => digits(c.phone_normalized ?? c.phone) === pk) : [];
    const byE = email ? clients.filter((c) => String(c.email ?? "").trim().toLowerCase() === email) : [];
    if (byP.length > 1 || byE.length > 1) return { ...base, status: "ambiguous", reason: byP.length > 1 ? "phone_shared" : "email_shared", client_id: null, client_name: null };
    if (byP[0] && byE[0] && byP[0].id !== byE[0].id) return { ...base, status: "conflict", reason: "phone_email_mismatch", client_id: null, client_name: null };
    const hit = byP[0] ?? byE[0];
    return hit ? { ...base, status: "existing", reason: null, client_id: hit.id as string, client_name: hit.name as string }
      : { ...base, status: "new", reason: null, client_id: null, client_name: null };
  });
}

export function crmImportDemoRpc(db: DemoDb, name: string, args: Record<string, unknown>): R | null {
  if (name !== "crm_import_preview" && name !== "crm_import_clients") return null;
  if (args.p_salon !== SALON_ID) return { data: null, error: { message: "forbidden" } };
  const rows = args.p_rows;
  if (!Array.isArray(rows) || rows.length < 1 || rows.length > 1000) return { data: null, error: { message: "invalid_rows" } };
  const list = classify(db, rows as Row[]);
  if (name === "crm_import_preview") return { data: list.map(({ row, status, reason, client_id, client_name }) => ({ row, status, reason, client_id, client_name })), error: null };
  const now = new Date().toISOString();
  const out = { batch_id: crypto.randomUUID(), created: 0, updated: 0, skipped: 0, invalid: 0, results: [] as unknown[] };
  for (const r of list) {
    let status = "skipped", id: string | null = null, reason = r.reason;
    if (r.status === "new") {
      id = crypto.randomUUID();
      (db.clients ??= []).push({ id, salon_id: SALON_ID, user_id: null, name: r.name, phone: r.phone, phone_normalized: r.phone, email: r.email, birth_date: r.birth_date,
        notes: r.notes, preferences: {}, total_visits: 0, total_spent: 0, loyalty_points: 0, last_visit_at: null, created_at: now, updated_at: now, is_active: true });
      status = "created"; out.created++;
    } else if (r.status === "existing" && args.p_fill_existing === true) {
      const c = (db.clients ?? []).find((x) => x.id === r.client_id)!;
      id = r.client_id; let changed = false;
      const fill = (k: string, v: unknown) => { if (v && (c[k] == null || String(c[k]).trim() === "")) { c[k] = v; changed = true; } };
      if (!c.phone && !c.phone_normalized && r.phone) { c.phone = r.phone; c.phone_normalized = r.phone; changed = true; }
      fill("email", r.email); fill("birth_date", r.birth_date); fill("notes", r.notes);
      if (changed) { status = "updated"; out.updated++; } else { status = "unchanged"; out.skipped++; }
    } else if (r.status === "invalid") { status = "invalid"; out.invalid++; }
    else { out.skipped++; if (r.status === "existing") { id = r.client_id; reason = "already_exists"; } }
    out.results.push({ row: r.row, status, reason, client_id: id });
  }
  return { data: out, error: null };
}
