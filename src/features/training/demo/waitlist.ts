// Somente demo/treinamento: ofertas da lista de espera em memória, sem envio de mensagem.
// Regras reais (grade oficial, trava, prazos, permissões, módulo) estão em 20261202001200_waitlist_offers.sql.
import { SALON_ID, type DemoDb, type DemoRow } from "./fixtures";

type R = { data: unknown; error: { message: string } | null };
const err = (message: string): R => ({ data: null, error: { message } });
const NAMES = ["waitlist_overview", "offer_waitlist_slot", "respond_waitlist_offer", "set_waitlist_auto_offer"];
const pad = (n: number) => String(n).padStart(2, "0");
const ymd = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

export function waitlistDemoRpc(db: DemoDb, name: string, args: Record<string, unknown>): R | null {
  if (!NAMES.includes(name)) return null;
  if (args.p_salon !== SALON_ID) return err("forbidden");
  const offers = (db.waitlist_offers ??= []);
  const entries = (db.waitlist ??= []);
  const appts = (db.appointments ??= []);
  const settings = ((db.waitlist_settings ??= [{ id: "auto", enabled: false }])[0]);
  const nameOf = (t: string, id: unknown) => (db[t] ?? []).find((x) => x.id === id)?.name as string | undefined;
  const now = new Date();
  const today = ymd(now), nowHm = `${pad(now.getHours())}:${pad(now.getMinutes())}`;
  const busy = (a: DemoRow) => appts.some((x) => x.id !== a.id && x.professional_id === a.professional_id && x.date === a.date
    && ["pending", "confirmed"].includes(String(x.status)) && String(x.start_time) < String(a.end_time) && String(x.end_time) > String(a.start_time));
  const open = appts.filter((a) => a.status === "cancelled" && (String(a.date) > today || (a.date === today && String(a.start_time) > nowHm)) && !busy(a))
    .sort((a, b) => `${a.date}${a.start_time}`.localeCompare(`${b.date}${b.start_time}`)).slice(0, 20);
  const pendingFor = (a: DemoRow) => offers.find((o) => o.status === "pending" && o.professional_id === a.professional_id && o.date === a.date && o.start_time === a.start_time);
  const fits = (e: DemoRow, a: DemoRow) => ["waiting", "notified"].includes(String(e.status ?? "waiting"))
    && (!e.professional_id || e.professional_id === a.professional_id) && (!e.preferred_date || e.preferred_date === a.date);

  if (name === "set_waitlist_auto_offer") { settings.enabled = !!args.p_enabled; return { data: settings.enabled, error: null }; }

  if (name === "offer_waitlist_slot") {
    const a = open.find((x) => x.id === args.p_appointment);
    if (!a) return err("slot_not_free");
    const existing = pendingFor(a);
    if (existing) return { data: { offer_id: existing.id, existing: true }, error: null };
    const e = [...entries].filter((x) => fits(x, a) && !offers.some((o) => o.waitlist_id === x.id && (o.status === "pending" || o.source === a.id)))
      .sort((x, y) => Number(y.priority ?? 0) - Number(x.priority ?? 0) || String(x.created_at).localeCompare(String(y.created_at)))[0];
    if (!e) return { data: { offer_id: null, reason: "no_match" }, error: null };
    const o = { id: `offer-${offers.length + 1}`, source: a.id, waitlist_id: e.id, professional_id: a.professional_id, service_id: e.service_id ?? a.service_id,
      date: a.date, start_time: a.start_time, end_time: a.end_time, status: "pending", origin: "manual",
      expires_at: new Date(now.getTime() + 2 * 3600_000).toISOString(), created_at: now.toISOString() };
    offers.push(o); e.status = "notified";
    return { data: { offer_id: o.id, waitlist_id: e.id, client_name: e.client_name, expires_at: o.expires_at }, error: null };
  }

  if (name === "respond_waitlist_offer") {
    const o = offers.find((x) => x.id === args.p_offer);
    if (!o) return err("offer_not_found");
    if (o.status !== "pending") return err("offer_closed");
    const e = entries.find((x) => x.id === o.waitlist_id);
    if (args.p_action === "accept") {
      const id = `00000000-0000-4000-8000-${String(90000 + appts.length).padStart(12, "0")}`;
      const price = Number((db.services ?? []).find((s) => s.id === o.service_id)?.price ?? 0);
      appts.push({ id, salon_id: SALON_ID, service_id: o.service_id, professional_id: o.professional_id, client_id: e?.client_id ?? null,
        client_name: e?.client_name, client_phone: e?.client_phone, date: o.date, start_time: o.start_time, end_time: o.end_time,
        status: "confirmed", price, discount: 0, final_price: price, notes: "Vaga da lista de espera", created_at: now.toISOString(), updated_at: now.toISOString() });
      o.status = "accepted"; o.booked_appointment_id = id; if (e) e.status = "scheduled";
      return { data: { status: "accepted", appointment_id: id }, error: null };
    }
    o.status = args.p_action === "decline" ? "declined" : "cancelled";
    if (e && e.status === "notified") e.status = "waiting";
    return { data: { status: o.status }, error: null };
  }

  // waitlist_overview
  return {
    data: {
      auto_offer: settings.enabled,
      waiting: entries.filter((e) => ["waiting", "notified"].includes(String(e.status ?? "waiting"))).length,
      open_slots: open.map((a) => ({ appointment_id: a.id, date: a.date, start_time: String(a.start_time).slice(0, 5), end_time: String(a.end_time).slice(0, 5),
        service_name: nameOf("services", a.service_id) ?? null, professional_name: nameOf("professionals", a.professional_id) ?? null,
        pending_offer: !!pendingFor(a), candidates: entries.filter((e) => fits(e, a)).length })),
      offers: [...offers].reverse().map((o) => {
        const e = entries.find((x) => x.id === o.waitlist_id);
        return { id: o.id, status: o.status, origin: o.origin, date: o.date, start_time: String(o.start_time).slice(0, 5), end_time: String(o.end_time).slice(0, 5),
          expires_at: o.expires_at, client_name: e?.client_name ?? null, client_phone: e?.client_phone ?? null,
          service_name: nameOf("services", o.service_id) ?? null, professional_name: nameOf("professionals", o.professional_id) ?? null,
          booked_appointment_id: o.booked_appointment_id ?? null };
      }),
    },
    error: null,
  };
}
