// Somente demo/treinamento: linha do tempo do cliente montada em memória.
// Regra real (permissões, vínculo por telefone, isolamento) em 20261202001500_crm_client_timeline.sql.
import { SALON_ID, type DemoDb, type DemoRow } from "./fixtures";

type R = { data: unknown; error: { message: string } | null };
// Mesma chave de produção (portal_phone_key): só dígitos, sem zeros à esquerda e sem DDI 55.
const digits = (v: unknown) => {
  const d = String(v ?? "").replace(/\D/g, "").replace(/^0+/, "");
  return (d.length === 12 || d.length === 13) && d.startsWith("55") ? d.slice(2) : d;
};

const DEFAULT_STAGES: [string, string, string][] = [
  ["Novo contato", "slate", "open"], ["Em conversa", "blue", "open"], ["Proposta enviada", "amber", "open"], ["Ganho", "green", "won"], ["Perdido", "red", "lost"],
];

function pipelineDemoRpc(db: DemoDb, name: string, args: Record<string, unknown>): R | null {
  if (name !== "crm_pipeline_ensure" && name !== "crm_move_deal") return null;
  if (args.p_salon !== SALON_ID) return { data: null, error: { message: "forbidden" } };
  const stages = (db.crm_pipeline_stages ??= []);
  if (name === "crm_pipeline_ensure") {
    if (stages.some((s) => s.salon_id === SALON_ID)) return { data: 0, error: null };
    DEFAULT_STAGES.forEach(([n, color, kind], i) => stages.push({ id: crypto.randomUUID(), salon_id: SALON_ID, name: n, position: i + 1, color, kind, created_at: new Date().toISOString() }));
    return { data: DEFAULT_STAGES.length, error: null };
  }
  const d = (db.crm_deals ?? []).find((x) => x.id === args.p_deal && x.salon_id === SALON_ID);
  if (!d) return { data: null, error: { message: "deal_not_found" } };
  const to = stages.find((s) => s.id === args.p_stage && s.salon_id === SALON_ID);
  if (!to) return { data: null, error: { message: "stage_not_found" } };
  if (d.stage_id === to.id) return { data: { stage_id: to.id, unchanged: true }, error: null };
  const reason = String(args.p_lost_reason ?? "").trim();
  if (to.kind === "lost" && !reason) return { data: null, error: { message: "lost_reason_required" } };
  const from = stages.find((s) => s.id === d.stage_id);
  const now = new Date().toISOString();
  Object.assign(d, { stage_id: to.id, closed_at: to.kind === "open" ? null : now, lost_reason: to.kind === "lost" ? reason.slice(0, 300) : null, updated_at: now });
  (db.crm_deal_events ??= []).push({ id: crypto.randomUUID(), deal_id: d.id, salon_id: SALON_ID, from_stage: from?.name ?? null, to_stage: to.name, created_at: now });
  return { data: { stage_id: to.id, kind: to.kind }, error: null };
}

export function crmDemoRpc(db: DemoDb, name: string, args: Record<string, unknown>): R | null {
  const pipeline = pipelineDemoRpc(db, name, args);
  if (pipeline) return pipeline;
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
  for (const dl of (db.crm_deals ?? []).filter((x) => x.salon_id === SALON_ID && x.client_id === c.id)) {
    const st = (db.crm_pipeline_stages ?? []).find((s) => s.id === dl.stage_id);
    ev.push({ occurred_at: String(dl.created_at), kind: "deal", title: `Negócio: ${dl.title}`,
      detail: [dl.value != null ? `R$ ${Number(dl.value).toFixed(2).replace(".", ",")}` : null, st?.name].filter(Boolean).join(" · ") || null, status: String(st?.kind ?? ""), ref_id: String(dl.id) });
    for (const e of (db.crm_deal_events ?? []).filter((x) => x.deal_id === dl.id))
      ev.push({ occurred_at: String(e.created_at), kind: "deal_moved", title: `Negócio movido: ${dl.title}`, detail: `${e.from_stage} → ${e.to_stage}`, status: null, ref_id: String(dl.id) });
  }
  const KINDS: Record<string, string> = { legal_guardian: "Responsável legal", dependent: "Dependente", spouse: "Cônjuge", emergency_contact: "Contato de emergência", other: "Outro" };
  for (const r of (db.client_relationships ?? []).filter((x) => x.salon_id === SALON_ID && (x.client_id === c.id || x.related_client_id === c.id))) {
    const mineSide = r.client_id === c.id;
    const other = nameOf("clients", mineSide ? r.related_client_id : r.client_id) ?? "cliente";
    ev.push({ occurred_at: String(r.created_at), kind: "relationship", title: mineSide ? `Vínculo adicionado: ${other}` : `Vinculado a ${other}`,
      detail: KINDS[String(r.kind)] ?? "Outro", status: String(r.kind), ref_id: String(r.id) });
  }
  ev.push({ occurred_at: String(c.created_at), kind: "client_created", title: "Cadastro do cliente", detail: null, status: null, ref_id: String(c.id) });
  ev.sort((x, y) => y.occurred_at.localeCompare(x.occurred_at));
  return { data: ev.slice(0, Number(args.p_limit ?? 100)), error: null };
}
