// Somente demo/treinamento: delegação verificada em memória (mesmas mensagens de erro do banco).
// Regras reais (identidade, vínculo a cada uso, prazo, revogação, hash do código) em 20261202002100_crm_delegations.sql.
import { SALON_ID, USER_ID, type DemoDb, type DemoRow } from "./fixtures";

type R = { data: unknown; error: { message: string } | null };
const err = (message: string): R => ({ data: null, error: { message } });
const NAMES = ["crm_delegation_request", "crm_delegation_review", "crm_delegation_revoke", "crm_delegations_for_client", "crm_delegation_accept",
  "my_delegations", "delegated_services", "delegated_slots", "delegated_book", "delegated_upcoming", "delegated_notices"];

export function delegationsDemoRpc(db: DemoDb, name: string, args: Record<string, unknown>): R | null {
  if (!NAMES.includes(name)) return null;
  const grants = (db.crm_delegations ??= []);
  const clients = db.clients ?? [];
  const rels = db.client_relationships ?? [];
  const nameOf = (id: unknown) => String(clients.find((c) => c.id === id)?.name ?? "");
  const relOk = (g: DemoRow) => rels.some((r) => r.client_id === g.represented_client_id && r.related_client_id === g.delegate_client_id && (g.scope === "book" ? r.can_book : r.receives_notices));
  const usable = (id: unknown, scope: string) => grants.find((g) => g.id === id && g.scope === scope && g.status === "active" && g.delegate_user_id === USER_ID
    && Date.now() < Date.parse(String(g.expires_at)) && relOk(g));
  const now = new Date().toISOString();

  if (name === "crm_delegation_request") {
    if (args.p_salon !== SALON_ID) return err("forbidden");
    const g = { id: crypto.randomUUID(), salon_id: SALON_ID, represented_client_id: args.p_represented, delegate_client_id: args.p_delegate, scope: args.p_scope,
      evidence: String(args.p_evidence ?? "").trim(), expires_at: args.p_expires_at, status: "pending", created_at: now };
    if (!relOk(g)) return err("relationship_required");
    if (g.evidence.length < 10) return err("evidence_required");
    if (grants.some((x) => x.represented_client_id === g.represented_client_id && x.delegate_client_id === g.delegate_client_id && x.scope === g.scope
      && ["pending", "approved", "active"].includes(String(x.status)))) return err("duplicate key value");
    grants.push(g); return { data: g.id, error: null };
  }
  if (name === "crm_delegation_review") {
    const g = grants.find((x) => x.id === args.p_delegation);
    if (!g) return err("delegation_not_found");
    if (!["pending", "approved"].includes(String(g.status))) return err("delegation_closed");
    if (!args.p_approve) { g.status = "rejected"; g.code = null; return { data: { status: "rejected" }, error: null }; }
    const code = crypto.randomUUID().replace(/-/g, "").slice(0, 12).toUpperCase();
    Object.assign(g, { status: "approved", code });
    return { data: { status: "approved", accept_code: code, code_expires_at: new Date(Date.now() + 72 * 3600_000).toISOString() }, error: null };
  }
  if (name === "crm_delegation_revoke") {
    const g = grants.find((x) => x.id === args.p_delegation);
    if (!g) return err("delegation_not_found");
    if (String(args.p_reason ?? "").trim().length < 3) return err("reason_required");
    Object.assign(g, { status: "revoked", revoke_reason: String(args.p_reason).trim(), code: null });
    return { data: { status: "revoked" }, error: null };
  }
  if (name === "crm_delegations_for_client") {
    return { data: grants.filter((g) => g.represented_client_id === args.p_client || g.delegate_client_id === args.p_client).map((g) => ({
      id: g.id, scope: g.scope, represented_client_id: g.represented_client_id, delegate_client_id: g.delegate_client_id,
      represented_name: nameOf(g.represented_client_id), delegate_name: nameOf(g.delegate_client_id), evidence: g.evidence,
      status: g.status === "active" && Date.now() >= Date.parse(String(g.expires_at)) ? "expired" : g.status,
      accepted: !!g.delegate_user_id, expires_at: g.expires_at, code_expires_at: null, revoke_reason: g.revoke_reason ?? null })), error: null };
  }
  if (name === "crm_delegation_accept") {
    const g = grants.find((x) => x.status === "approved" && x.code && x.code === String(args.p_code ?? "").trim().toUpperCase());
    if (!g) return { data: { ok: false, reason: "invalid_or_expired_code" }, error: null };
    Object.assign(g, { status: "active", delegate_user_id: USER_ID, code: null });
    return { data: { ok: true, delegation_id: g.id, scope: g.scope }, error: null };
  }
  if (name === "my_delegations") {
    return { data: grants.filter((g) => usable(g.id, String(g.scope))).map((g) => ({ id: g.id, scope: g.scope, salon_name: "Studio Bella",
      represented: nameOf(g.represented_client_id).split(" ")[0], expires_at: g.expires_at })), error: null };
  }
  if (name === "delegated_notices") return { data: [], error: null };
  const g = usable(args.p_delegation, "book");
  if (!g) return err("delegation_not_usable");
  if (name === "delegated_services") {
    return { data: { services: (db.services ?? []).filter((s) => s.salon_id === SALON_ID).map((s) => ({ id: s.id, name: s.name, duration: s.duration_minutes })),
      professionals: (db.professionals ?? []).filter((p) => p.salon_id === SALON_ID).map((p) => ({ id: p.id, name: p.name })) }, error: null };
  }
  if (name === "delegated_slots") return { data: ["09:00", "10:00", "11:00", "14:00"], error: null };
  if (name === "delegated_upcoming") {
    return { data: (db.appointments ?? []).filter((a) => a.client_id === g.represented_client_id && a.notes === "Agendado por pessoa autorizada")
      .map((a) => ({ date: a.date, start_time: String(a.start_time).slice(0, 5), service: String((db.services ?? []).find((s) => s.id === a.service_id)?.name ?? ""), status: a.status })), error: null };
  }
  // delegated_book
  const svc = (db.services ?? []).find((s) => s.id === args.p_service);
  const start = String(args.p_start);
  const [h, m] = start.split(":").map(Number);
  const end = `${String(Math.floor((h * 60 + m + Number(svc?.duration_minutes ?? 30)) / 60)).padStart(2, "0")}:${String((h * 60 + m + Number(svc?.duration_minutes ?? 30)) % 60).padStart(2, "0")}`;
  const appts = (db.appointments ??= []);
  const dup = appts.find((a) => a.request_key === args.p_request_key);
  if (dup) return { data: { id: dup.id, status: dup.status, duplicate: true }, error: null };
  const id = crypto.randomUUID();
  appts.push({ id, salon_id: SALON_ID, client_id: g.represented_client_id, client_name: nameOf(g.represented_client_id), service_id: args.p_service,
    professional_id: args.p_professional, date: args.p_date, start_time: start, end_time: end, status: "pending", price: svc?.price ?? 0, final_price: svc?.price ?? 0,
    notes: "Agendado por pessoa autorizada", request_key: args.p_request_key, created_at: now, updated_at: now });
  return { data: { id, status: "pending", duplicate: false }, error: null };
}
