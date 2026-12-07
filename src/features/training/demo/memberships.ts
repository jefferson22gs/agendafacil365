// Somente demo/treinamento: matrículas (20261202003100) em memória, com as mesmas mensagens de erro do banco.
// Regras reais (crédito único por presença, reposição limitada, mensalidade única por mês) em tests/db/memberships.cases.cjs.
import { SALON_ID, type DemoDb, type DemoRow } from "./fixtures";
import { demoBillMembership } from "./finance";

type R = { data: unknown; error: { message: string } | null };
const err = (message: string): R => ({ data: null, error: { message } });
const ok = (data: unknown): R => ({ data, error: null });
// Data local (a tela usa o dia local; toISOString daria o dia seguinte à noite no Brasil).
const localYmd = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const today = () => localYmd(new Date());
const plus = (d: string, n: number) => localYmd(new Date(new Date(`${d}T12:00:00`).getTime() + n * 86400000));

type Mb = { plans: DemoRow[]; memberships: DemoRow[]; attendance: Map<unknown, DemoRow>; charges: DemoRow[] };
const STATE = new WeakMap<DemoDb, Mb>();

function seed(db: DemoDb): Mb {
  let s = STATE.get(db);
  if (s) return s;
  s = { plans: [], memberships: [], attendance: new Map(), charges: [] };
  STATE.set(db, s);
  const clients = (db.clients ?? []).filter((c) => c.salon_id === SALON_ID);
  const pro = (db.professionals ?? [])[0], svc = (db.services ?? []).find((x) => x.salon_id === SALON_ID);
  s.plans.push({ id: "demo-plan-1", name: "Mensal 2x por semana", kind: "monthly", price_cents: 22000, classes_per_week: 2, credits: null, validity_days: null, makeups_per_month: 1 },
    { id: "demo-plan-2", name: "Pacote 8 aulas", kind: "credits", price_cents: 36000, classes_per_week: null, credits: 8, validity_days: 60, makeups_per_month: 0 });
  if (clients.length >= 2) {
    s.memberships.push({ id: "demo-mb-1", client_id: clients[0].id, plan_id: "demo-plan-1", status: "active", starts_on: plus(today(), -40), ends_on: null, credits_left: null, makeups_left: 1, price_cents: 22000 },
      { id: "demo-mb-2", client_id: clients[1].id, plan_id: "demo-plan-2", status: "active", starts_on: plus(today(), -10), ends_on: plus(today(), 50), credits_left: 5, makeups_left: 0, price_cents: 36000 });
    if (pro && svc) {
      const sid = "demo-class-today";
      (db.group_sessions ??= []).push({ id: sid, salon_id: SALON_ID, professional_id: pro.id, service_id: svc.id, session_date: today(), start_time: "07:00:00", end_time: "08:00:00", capacity: 8, status: "scheduled" });
      (db.group_enrollments ??= []).push({ id: "demo-enr-1", session_id: sid, client_id: clients[0].id, status: "enrolled" }, { id: "demo-enr-2", session_id: sid, client_id: clients[1].id, status: "enrolled" });
    }
  }
  return s;
}

const clientName = (db: DemoDb, id: unknown) => String((db.clients ?? []).find((c) => c.id === id)?.name ?? "");

export function membershipsDemoRpc(db: DemoDb, name: string, args: Record<string, unknown>): R | null {
  if (!name.startsWith("mb_")) return null;
  if (args.p_salon !== SALON_ID) return err("forbidden");
  const s = seed(db);
  const plan = (id: unknown) => s.plans.find((p) => p.id === id);
  const activeFor = (client: unknown) => s.memberships.filter((m) => m.client_id === client && m.status === "active")
    .sort((a, b) => Number(Number(b.credits_left ?? 0) > 0) - Number(Number(a.credits_left ?? 0) > 0))[0];

  if (name === "mb_overview") return ok({
    plans: s.plans,
    memberships: s.memberships.map((m) => ({ ...m, client_name: clientName(db, m.client_id), plan_name: plan(m.plan_id)?.name, kind: plan(m.plan_id)?.kind,
      attended_30d: [...s.attendance.values()].filter((a) => a.membership_id === m.id && a.status === "present").length })),
    charges: Object.values(s.charges.reduce<Record<string, { period: string; count: number; total_cents: number }>>((acc, c) => {
      const k = String(c.period); acc[k] ??= { period: k, count: 0, total_cents: 0 }; acc[k].count++; acc[k].total_cents += Number(c.amount_cents); return acc; }, {}))
      .sort((a, b) => b.period.localeCompare(a.period)),
    finance_enabled: true,
  });
  if (name === "mb_save_plan") {
    const n = String(args.p_name ?? "").trim(), kind = String(args.p_kind), price = Number(args.p_price_cents);
    if (n.length < 2 || !["monthly", "credits"].includes(kind) || !(price >= 0) || (kind === "credits" && (!(Number(args.p_credits) >= 1) || !(Number(args.p_validity_days) >= 1)))) return err("invalid_plan");
    const id = crypto.randomUUID();
    s.plans.push({ id, name: n, kind, price_cents: price, classes_per_week: kind === "monthly" ? args.p_classes_per_week ?? null : null,
      credits: kind === "credits" ? Number(args.p_credits) : null, validity_days: kind === "credits" ? Number(args.p_validity_days) : null, makeups_per_month: Number(args.p_makeups ?? 0) });
    return ok(id);
  }
  if (name === "mb_enroll") {
    if (!(db.clients ?? []).some((c) => c.id === args.p_client)) return err("client_not_found");
    const p = plan(args.p_plan); if (!p) return err("plan_not_found");
    if (s.memberships.some((m) => m.client_id === args.p_client && m.plan_id === p.id && m.status === "active")) return err("already_enrolled");
    const start = String(args.p_starts_on ?? today()), id = crypto.randomUUID();
    s.memberships.push({ id, client_id: args.p_client, plan_id: p.id, status: "active", starts_on: start, ends_on: p.kind === "credits" ? plus(start, Number(p.validity_days)) : null,
      credits_left: p.kind === "credits" ? p.credits : null, makeups_left: p.makeups_per_month, price_cents: p.price_cents });
    return ok(id);
  }
  if (name === "mb_set_status") {
    const m = s.memberships.find((x) => x.id === args.p_membership); if (!m) return err("membership_not_found");
    if (args.p_status !== "active" && String(args.p_reason ?? "").trim().length < 3) return err("reason_required");
    if (m.status === "ended") return err("membership_ended");
    m.status = args.p_status; if (m.status === "ended") m.ends_on = today(); return ok(m.status);
  }
  if (name === "mb_roll_call") {
    const day = String(args.p_date ?? today());
    return ok((db.group_sessions ?? []).filter((g) => g.salon_id === SALON_ID && g.session_date === day && g.status !== "cancelled")
      .sort((a, b) => String(a.start_time).localeCompare(String(b.start_time))).map((g) => ({ session_id: g.id, start_time: g.start_time, capacity: g.capacity, status: g.status,
        service: String((db.services ?? []).find((x) => x.id === g.service_id)?.name ?? ""),
        students: (db.group_enrollments ?? []).filter((e) => e.session_id === g.id && e.status !== "cancelled").map((e) => ({ enrollment_id: e.id, client_name: clientName(db, e.client_id),
          attendance: s.attendance.get(e.id)?.status ?? null, credits_left: activeFor(e.client_id)?.credits_left ?? null })) })));
  }
  if (name === "mb_mark_attendance") {
    const st = String(args.p_status);
    if (!["present", "absent_notice", "absent"].includes(st)) return err("invalid_status");
    const e = (db.group_enrollments ?? []).find((x) => x.id === args.p_enrollment); if (!e || e.status === "cancelled") return err("enrollment_not_found");
    const prev = s.attendance.get(e.id);
    if (prev) return prev.status === st ? ok({ ...prev, repeated: true }) : err("attendance_already_marked");
    const g = (db.group_sessions ?? []).find((x) => x.id === e.session_id)!;
    if (String(g.session_date) > today()) return err("session_in_future");
    const m = activeFor(e.client_id);
    let credit = false, makeup = false;
    if (st === "present" && m && m.credits_left !== null) { if (Number(m.credits_left) < 1) return err("no_credits"); m.credits_left = Number(m.credits_left) - 1; credit = true; }
    if (st === "absent_notice" && m && Number(m.makeups_left) > 0) { m.makeups_left = Number(m.makeups_left) - 1; makeup = true; }
    const row = { status: st, credit_used: credit, makeup, membership_id: m?.id ?? null };
    s.attendance.set(e.id, row);
    e.status = st === "present" ? "attended" : "no_show";
    return ok({ ...row, repeated: false });
  }
  if (name === "mb_generate_charges") {
    const period = String(args.p_period ?? "");
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(period)) return err("invalid_period");
    let created = 0;
    for (const m of s.memberships.filter((x) => x.status === "active" && plan(x.plan_id)?.kind === "monthly")) {
      if (s.charges.some((c) => c.membership_id === m.id && c.period === period)) continue;
      s.charges.push({ membership_id: m.id, period, amount_cents: m.price_cents });
      demoBillMembership(db, { description: `Mensalidade ${period} — ${plan(m.plan_id)?.name}`, total: Number(m.price_cents), client: m.client_id, due: `${period}-10` });
      created++;
    }
    return ok({ period, created, finance: true });
  }
  return null;
}
