// Somente demo/treinamento: turmas em memória com as mesmas regras visíveis do servidor (lotação, duplicidade, cancelamento).
// A garantia real (trava, conflitos com agenda/bloqueios, permissões) está em 20261202001000_group_sessions.sql.
import { SALON_ID, type DemoDb, type DemoRow } from "./fixtures";

type R = { data: unknown; error: { code?: string; message: string } | null };
const err = (message: string): R => ({ data: null, error: { message } });

export function groupsDemoRpc(db: DemoDb, name: string, args: Record<string, unknown>): R | null {
  if (!["create_group_series", "list_group_sessions", "enroll_group_client", "cancel_group_session"].includes(name)) return null;
  if (args.p_salon !== SALON_ID) return err("forbidden");
  const sessions = (db.group_sessions ??= []);
  const enrollments = (db.group_enrollments ??= []);
  const series = (db.group_series ??= []);
  const enrolled = (id: unknown) => enrollments.filter((e) => e.session_id === id).length;

  if (name === "list_group_sessions") {
    const name = (t: string, id: unknown) => (db[t] ?? []).find((x) => x.id === id)?.name ?? "";
    return { data: [...sessions].sort((a, b) => `${a.session_date}${a.start_time}`.localeCompare(`${b.session_date}${b.start_time}`))
      .map((s) => ({ ...s, enrolled: enrolled(s.id), service_name: name("services", s.service_id), professional_name: name("professionals", s.professional_id) })), error: null };
  }
  if (name === "create_group_series") {
    const found = series.find((s) => s.request_key === args.p_key);
    if (found) return { data: found.id, error: null };
    const weeks = Number(args.p_weeks), capacity = Number(args.p_capacity);
    if (!(weeks >= 1 && weeks <= 52 && capacity >= 1 && capacity <= 200)) return err("invalid_series");
    const id = crypto.randomUUID();
    series.push({ id, request_key: args.p_key });
    const first = new Date(`${args.p_first_date}T12:00:00`);
    for (let i = 0; i < weeks; i++) {
      const d = new Date(first.getTime() + i * 7 * 86400000);
      const row: DemoRow = { id: crypto.randomUUID(), salon_id: SALON_ID, series_id: id, professional_id: args.p_professional, service_id: args.p_service,
        session_date: d.toISOString().slice(0, 10), start_time: `${String(args.p_start).slice(0, 5)}:00`, capacity, status: "scheduled" };
      sessions.push(row);
    }
    return { data: id, error: null };
  }
  const s = sessions.find((x) => x.id === args.p_session);
  if (!s) return err("session_not_found");
  if (name === "cancel_group_session") { const ok = s.status === "scheduled"; s.status = "cancelled"; return { data: ok, error: null }; }
  if (s.status !== "scheduled") return err("session_closed");
  if (enrollments.some((e) => e.session_id === s.id && e.client_id === args.p_client)) return { data: false, error: null };
  if (enrolled(s.id) >= Number(s.capacity)) return err("session_full");
  enrollments.push({ id: crypto.randomUUID(), session_id: s.id, client_id: args.p_client, status: "enrolled" });
  return { data: true, error: null };
}
