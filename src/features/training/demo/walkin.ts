// Somente demo/treinamento: fila de encaixe em memória sobre os dados fictícios.
// Regras reais (ordem de chegada, profissional livre, conflito, permissões) estão em 20261202003700_walkin_queue.sql.
import { SALON_ID, type DemoDb, type DemoRow } from "./fixtures";

type R = { data: unknown; error: { message: string } | null };
const NAMES = ["walkin_add", "walkin_list", "walkin_seat", "walkin_leave"];
const pad = (n: number) => String(n).padStart(2, "0");
const today = () => { const d = new Date(); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
const nowMin = () => { const d = new Date(); return d.getHours() * 60 + d.getMinutes(); };
const hhmm = (m: number) => `${pad(Math.floor(m / 60) % 24)}:${pad(m % 60)}:00`;
const toMin = (t: unknown) => { const [h, m] = String(t ?? "0:0").split(":").map(Number); return h * 60 + (m || 0); };
const err = (message: string): R => ({ data: null, error: { message } });

export function walkinDemoRpc(db: DemoDb, name: string, args: Record<string, unknown>): R | null {
  if (!NAMES.includes(name)) return null;
  if (args.p_salon !== SALON_ID) return err("forbidden");
  const queue = (db.walkin_queue ??= []);
  const services = db.services ?? [], pros = (db.professionals ?? []).filter((p) => p.salon_id === SALON_ID && p.is_active !== false);
  const svc = (id: unknown) => services.find((s) => s.id === id && s.salon_id === SALON_ID);
  const proName = (id: unknown) => pros.find((p) => p.id === id)?.name as string | undefined;
  const todays = () => queue.filter((w) => w.queue_date === today());
  // Livre agora: sem agendamento ativo sobreposto e sem atendimento em andamento (mesma ideia de walkin_free_now).
  const freeNow = (serviceId: unknown, proId: unknown) => {
    const dur = Number(svc(serviceId)?.duration_minutes ?? 0);
    if (dur <= 0) return false;
    const start = nowMin(), end = start + dur;
    const checkins = db.appointment_checkins ?? [];
    return !(db.appointments ?? []).some((a) => a.salon_id === SALON_ID && a.professional_id === proId && a.date === today() && (
      (["pending", "confirmed"].includes(String(a.status)) && start < toMin(a.end_time) && end > toMin(a.start_time))
      || checkins.some((c) => c.appointment_id === a.id && c.stage === "in_service")));
  };

  if (name === "walkin_add") {
    const existing = queue.find((w) => w.request_key === args.p_request_key);
    if (existing) return { data: existing.id, error: null };
    if (!svc(args.p_service)) return err("invalid_service");
    if (args.p_professional && !proName(args.p_professional)) return err("invalid_professional");
    const client = args.p_client ? (db.clients ?? []).find((c) => c.id === args.p_client) : null;
    const nm = String(args.p_name ?? "").trim() || (client?.name as string | undefined) || "";
    if (!nm) return err("name_required");
    const ticket = todays().reduce((m, w) => Math.max(m, Number(w.ticket)), 0) + 1;
    const row: DemoRow = { id: crypto.randomUUID(), salon_id: SALON_ID, queue_date: today(), ticket, client_id: args.p_client ?? null, client_name: nm,
      service_id: args.p_service, professional_id: args.p_professional ?? null, status: "waiting", appointment_id: null, request_key: args.p_request_key,
      created_at: new Date().toISOString(), end_reason: null };
    queue.push(row);
    return { data: row.id, error: null };
  }
  if (name === "walkin_list") {
    const day = todays().sort((a, b) => Number(a.ticket) - Number(b.ticket));
    const waiting = day.filter((w) => w.status === "waiting");
    const rows = [...waiting, ...day.filter((w) => w.status !== "waiting").reverse()].map((w) => ({
      id: w.id, ticket: w.ticket, client_name: w.client_name, status: w.status, service_id: w.service_id, service_name: svc(w.service_id)?.name ?? null,
      duration_minutes: svc(w.service_id)?.duration_minutes ?? null, professional_id: w.professional_id, professional_name: proName(w.professional_id) ?? null,
      appointment_id: w.appointment_id, end_reason: w.end_reason,
      wait_minutes: w.status === "waiting" ? Math.max(0, Math.round((Date.now() - Date.parse(String(w.created_at))) / 60000)) : null,
      ahead: w.status === "waiting" ? waiting.filter((o) => Number(o.ticket) < Number(w.ticket)).length : null,
      free_now: w.status === "waiting" ? pros.filter((p) => (!w.professional_id || p.id === w.professional_id) && freeNow(w.service_id, p.id)).map((p) => ({ id: p.id, name: p.name })) : null,
    }));
    return { data: rows, error: null };
  }
  const w = queue.find((x) => x.id === args.p_entry);
  if (!w) return err("entry_not_found");
  if (name === "walkin_leave") {
    if (w.status === "left") return { data: "left", error: null };
    if (w.status !== "waiting") return err("entry_closed");
    w.status = "left"; w.end_reason = String(args.p_reason ?? "").trim() || "Desistiu";
    return { data: "left", error: null };
  }
  // walkin_seat
  if (w.status === "seated") return { data: { appointment_id: w.appointment_id, repeated: true }, error: null };
  if (w.status !== "waiting") return err("entry_closed");
  const pro = args.p_professional ?? w.professional_id;
  if (!pro) return err("professional_required");
  if (w.professional_id && pro !== w.professional_id) return err("wrong_professional");
  if (!proName(pro)) return err("invalid_professional");
  const before = todays().some((o) => o.status === "waiting" && Number(o.ticket) < Number(w.ticket) && (!o.professional_id || o.professional_id === pro));
  if (before && String(args.p_skip_reason ?? "").trim().length < 3) return err("not_next_in_line");
  if (!freeNow(w.service_id, pro)) return err("professional_busy");
  const s = svc(w.service_id)!, start = nowMin(), price = Number(s.price ?? 0);
  const appt: DemoRow = { id: crypto.randomUUID(), salon_id: SALON_ID, service_id: w.service_id, professional_id: pro, client_id: w.client_id, client_name: w.client_name,
    client_phone: null, date: today(), start_time: hhmm(start), end_time: hhmm(start + Number(s.duration_minutes)), status: "confirmed",
    price, discount: 0, final_price: price, notes: `Encaixe pela fila de chegada (senha ${w.ticket})`, created_at: new Date().toISOString() };
  (db.appointments ??= []).push(appt);
  (db.appointment_checkins ??= []).push({ appointment_id: appt.id, stage: "in_service", arrived_at: w.created_at });
  Object.assign(w, { status: "seated", appointment_id: appt.id, professional_id: pro, skip_reason: args.p_skip_reason ?? null });
  return { data: { appointment_id: appt.id, repeated: false }, error: null };
}
