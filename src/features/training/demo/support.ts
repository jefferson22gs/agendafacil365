// Somente demo/treinamento: modo suporte (20261202003300) do lado da empresa. A demo traz um pedido pendente fictício.
import { SALON_ID, type DemoDb, type DemoRow } from "./fixtures";

type R = { data: unknown; error: { message: string } | null };
const err = (message: string): R => ({ data: null, error: { message } });
const ok = (data: unknown): R => ({ data, error: null });
const now = () => new Date().toISOString();

export function supportDemoRpc(db: DemoDb, name: string, args: Record<string, unknown>): R | null {
  if (name === "staff_list" || name === "staff_set_role" || name === "my_permissions") return staffDemo(db, name, args);
  if (!["support_status", "support_decide", "support_end"].includes(name) && !name.startsWith("sa_support_")) return null;
  if (name.startsWith("sa_support_")) return err("forbidden"); // a demo não tem Super Admin
  if (args.p_salon !== SALON_ID) return err("forbidden");
  const sessions = (db.support_sessions ??= [{ id: "demo-support-1", status: "pending", reason: "Ajudar a configurar a lista de espera", minutes: 60, expires_at: null, created_at: now() }]);
  const events = (db.support_events ??= [{ action: "requested", at: now(), detail: "Ajudar a configurar a lista de espera" }]);
  const open = sessions.find((s) => s.status === "pending" || s.status === "active") ?? null;
  const log = (action: string, detail: string | null = null) => events.unshift({ action, at: now(), detail } as DemoRow);
  if (name === "support_status") return ok({ open, history: events });
  if (name === "support_decide") {
    const s = sessions.find((x) => x.id === args.p_session);
    if (!s || s.status !== "pending") return err("support_not_pending");
    if (args.p_approve) Object.assign(s, { status: "active", expires_at: new Date(Date.now() + Number(s.minutes) * 60000).toISOString() });
    else s.status = "denied";
    log(args.p_approve ? "approved" : "denied");
    return ok(s.status);
  }
  if (!open || open.status !== "active") return ok(false);
  open.status = "ended"; log("ended", "Encerrada pela empresa");
  return ok(true);
}

function staffDemo(db: DemoDb, name: string, args: Record<string, unknown>): R {
  if (args.p_salon !== SALON_ID) return err("forbidden");
  const roles = (db.staff_roles ??= []);
  const pros = (db.professionals ?? []).filter((p) => p.salon_id === SALON_ID && p.user_id);
  if (name === "my_permissions") return ok(["clients.manage", "finance.manage", "memberships.manage", "reports.read", "schedule.manage", "stock.manage", "work_orders.manage"]);
  if (name === "staff_list") return ok(pros.map((p) => ({ user_id: p.user_id, base_role: "professional", name: p.name, role: roles.find((r) => r.user_id === p.user_id)?.role ?? null })));
  if (!pros.some((p) => p.user_id === args.p_user)) return err("not_staff");
  const i = roles.findIndex((r) => r.user_id === args.p_user);
  if (i >= 0) roles.splice(i, 1);
  if (args.p_role) roles.push({ user_id: args.p_user, role: args.p_role });
  return ok(args.p_role ?? null);
}
