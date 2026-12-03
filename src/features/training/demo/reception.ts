// Somente demo/treinamento: fila de recepção em memória sobre os agendamentos fictícios de hoje.
// Regras reais (transições, permissões, dia, módulo) estão em 20261202001100_reception.sql.
import { SALON_ID, type DemoDb } from "./fixtures";

type R = { data: unknown; error: { message: string } | null };
const FLOW: Record<string, string[]> = {
  none: ["arrived", "no_show"], arrived: ["waiting", "in_service", "no_show"], waiting: ["in_service", "arrived"],
  in_service: ["awaiting_payment", "done", "waiting"], awaiting_payment: ["done", "in_service"],
};
const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };

export function receptionDemoRpc(db: DemoDb, name: string, args: Record<string, unknown>): R | null {
  if (!["reception_queue", "advance_reception", "reception_call_board"].includes(name)) return null;
  if (args.p_salon !== SALON_ID) return { data: null, error: { message: "forbidden" } };
  const checkins = (db.appointment_checkins ??= []);
  const stageOf = (id: unknown) => checkins.find((c) => c.appointment_id === id)?.stage as string | undefined;
  const todays = (db.appointments ?? []).filter((a) => a.salon_id === SALON_ID && a.date === today());
  const nameOf = (t: string, id: unknown) => (db[t] ?? []).find((x) => x.id === id)?.name as string | undefined;

  if (name === "advance_reception") {
    const a = todays.find((x) => x.id === args.p_appointment);
    if (!a) return { data: null, error: { message: "not_today" } };
    const cur = stageOf(a.id), next = String(args.p_stage);
    if (cur === next) return { data: next, error: null };
    if (!(FLOW[cur ?? "none"] ?? []).includes(next)) return { data: null, error: { message: `invalid_transition ${cur ?? "none"}->${next}` } };
    const row = checkins.find((c) => c.appointment_id === a.id);
    const now = new Date().toISOString();
    if (row) { row.stage = next; } else checkins.push({ appointment_id: a.id, stage: next, arrived_at: now });
    if (next === "done") a.status = "completed";
    if (next === "no_show") a.status = "no_show";
    if (next === "arrived" && a.status === "pending") a.status = "confirmed";
    return { data: next, error: null };
  }
  if (name === "reception_call_board") {
    return { data: todays.filter((a) => ["waiting", "arrived", "in_service"].includes(stageOf(a.id) ?? "")).map((a) => ({
      label: String(a.client_name ?? "?").split(" ").slice(0, 2).map((w) => `${w[0]?.toUpperCase()}.`).join(" "),
      stage: stageOf(a.id), professional_name: nameOf("professionals", a.professional_id) ?? null })), error: null };
  }
  const order: Record<string, number> = { in_service: 0, awaiting_payment: 1, waiting: 2, arrived: 2 };
  const rows = todays.filter((a) => ["pending", "confirmed"].includes(String(a.status)) || stageOf(a.id)).map((a) => ({
    appointment_id: a.id, start_time: a.start_time, end_time: a.end_time, client_name: a.client_name,
    service_name: nameOf("services", a.service_id) ?? null, professional_name: nameOf("professionals", a.professional_id) ?? null,
    appointment_status: a.status, stage: stageOf(a.id) ?? null,
    wait_minutes: ["arrived", "waiting"].includes(stageOf(a.id) ?? "") ? 0 : null, late_minutes: null,
  }));
  rows.sort((x, y) => (order[x.stage ?? ""] ?? (x.stage ? 4 : 3)) - (order[y.stage ?? ""] ?? (y.stage ? 4 : 3)) || String(x.start_time).localeCompare(String(y.start_time)));
  return { data: rows, error: null };
}
