// Somente demo/treinamento: linha do tempo do cliente montada em memória.
// Regra real (permissões, vínculo por telefone, isolamento) em 20261202001500_crm_client_timeline.sql.
import { SALON_ID, type DemoDb, type DemoRow } from "./fixtures";

type R = { data: unknown; error: { message: string } | null };
// Mesma chave de produção (portal_phone_key): só dígitos, sem zeros à esquerda e sem DDI 55.
const digits = (v: unknown) => {
  const d = String(v ?? "").replace(/\D/g, "").replace(/^0+/, "");
  return (d.length === 12 || d.length === 13) && d.startsWith("55") ? d.slice(2) : d;
};

export function crmDemoRpc(db: DemoDb, name: string, args: Record<string, unknown>): R | null {
  if (name !== "crm_client_timeline") return null;
  if (args.p_salon !== SALON_ID) return { data: null, error: { message: "forbidden" } };
  const c = (db.clients ?? []).find((x) => x.id === args.p_client && x.salon_id === SALON_ID);
  if (!c) return { data: null, error: { message: "client_not_found" } };
  const key = digits(c.phone);
  const owners = (db.clients ?? []).filter((x) => x.salon_id === SALON_ID && digits(x.phone) === key).length;
  const phone = /^[1-9]\d{9,10}$/.test(key) && owners === 1 ? key : ""; // telefone compartilhado: não associa
  const mine = (r: DemoRow, idKey = "client_id", phoneKey = "client_phone") =>
    r[idKey] === c.id || (!r[idKey] && !!phone && digits(r[phoneKey]) === phone);
  const nameOf = (t: string, id: unknown) => (db[t] ?? []).find((x) => x.id === id)?.name as string | undefined;
  const br = (d: unknown) => String(d ?? "").split("-").reverse().join("/");
  const ev: { occurred_at: string; kind: string; title: string; detail: string | null; status: string | null; ref_id: string | null }[] = [];

  const appts = (db.appointments ?? []).filter((a) => a.salon_id === SALON_ID && mine(a));
  for (const a of appts) {
    ev.push({ occurred_at: new Date(`${a.date}T${String(a.start_time ?? "00:00").slice(0, 5)}:00`).toISOString(), kind: "appointment",
      title: nameOf("services", a.service_id) ?? "Atendimento",
      detail: [`${br(a.date)} ${String(a.start_time ?? "").slice(0, 5)}`, nameOf("professionals", a.professional_id),
        a.final_price != null ? `R$ ${Number(a.final_price).toFixed(2).replace(".", ",")}` : null].filter(Boolean).join(" · "),
      status: String(a.status), ref_id: String(a.id) });
    const ch = (db.appointment_checkins ?? []).find((x) => x.appointment_id === a.id && x.arrived_at);
    if (ch) ev.push({ occurred_at: String(ch.arrived_at), kind: "checkin", title: "Chegada registrada na recepção", detail: null, status: String(ch.stage), ref_id: String(a.id) });
  }
  for (const w of (db.waitlist ?? []).filter((x) => x.salon_id === SALON_ID && mine(x))) {
    ev.push({ occurred_at: String(w.created_at), kind: "waitlist", title: "Entrou na lista de espera", detail: nameOf("services", w.service_id) ?? null, status: String(w.status ?? "waiting"), ref_id: String(w.id) });
    for (const o of (db.waitlist_offers ?? []).filter((x) => x.waitlist_id === w.id))
      ev.push({ occurred_at: String(o.created_at), kind: "waitlist_offer", title: "Vaga oferecida da lista de espera", detail: `${br(o.date)} ${String(o.start_time).slice(0, 5)}`, status: String(o.status), ref_id: String(o.id) });
  }
  for (const t of (db.crm_tasks ?? []).filter((x) => x.salon_id === SALON_ID && x.client_id === c.id)) {
    ev.push({ occurred_at: String(t.created_at), kind: "task", title: String(t.title), detail: null, status: String(t.status), ref_id: String(t.id) });
    if (t.status === "done") ev.push({ occurred_at: String(t.done_at ?? t.updated_at), kind: "task_done", title: `Tarefa concluída: ${t.title}`, detail: null, status: "done", ref_id: String(t.id) });
  }
  for (const ct of (db.crm_client_tags ?? []).filter((x) => x.client_id === c.id)) {
    ev.push({ occurred_at: String(ct.created_at), kind: "tag", title: `Etiqueta aplicada: ${nameOf("crm_tags", ct.tag_id) ?? ""}`, detail: null, status: null, ref_id: String(ct.tag_id) });
  }
  ev.push({ occurred_at: String(c.created_at), kind: "client_created", title: "Cadastro do cliente", detail: null, status: null, ref_id: String(c.id) });
  ev.sort((x, y) => y.occurred_at.localeCompare(x.occurred_at));
  return { data: ev.slice(0, Number(args.p_limit ?? 100)), error: null };
}
