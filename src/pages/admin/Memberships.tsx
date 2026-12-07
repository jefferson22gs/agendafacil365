import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { format, parseISO } from "date-fns";
import { toast } from "sonner";
import { CalendarCheck, IdCard, Plus, Receipt } from "lucide-react";
import { AdminLayout } from "@/components/layouts/AdminLayout";
import { PageHeader, EmptyState } from "@/components/ui/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { supabase } from "@/integrations/supabase/client";
import { callRpc } from "@/lib/rpcFallback";
import { brl, parseBRL } from "@/features/quotes/money";
import { useSalonContext } from "@/features/quotes/useSalonContext";

/** Matrículas (RPCs mb_* da migration 20261202003100): planos, matrículas, chamada com créditos/reposição e mensalidades. */
interface Plan { id: string; name: string; kind: "monthly" | "credits"; price_cents: number; classes_per_week: number | null; credits: number | null; validity_days: number | null; makeups_per_month: number }
interface Membership { id: string; client_name: string; plan_name: string; kind: string; status: "active" | "paused" | "ended"; starts_on: string; ends_on: string | null;
  credits_left: number | null; makeups_left: number; price_cents: number; attended_30d: number }
interface Overview { plans: Plan[]; memberships: Membership[]; charges: { period: string; count: number; total_cents: number }[]; finance_enabled: boolean }
interface RollCall { session_id: string; start_time: string; service: string; capacity: number; students: { enrollment_id: string; client_name: string; attendance: string | null; credits_left: number | null }[] }

const STATUS: Record<Membership["status"], string> = { active: "Ativa", paused: "Pausada", ended: "Encerrada" };
const ATT: Record<string, string> = { present: "Presente", absent_notice: "Faltou (avisou)", absent: "Faltou" };
const ERRORS: Record<string, string> = {
  forbidden: "Sem permissão para esta ação.", module_disabled: "Matrículas não estão ativas no seu estabelecimento.", invalid_plan: "Revise nome, tipo, valor e créditos do plano.",
  already_enrolled: "Este aluno já tem matrícula ativa neste plano.", client_not_found: "Aluno não encontrado.", no_credits: "O aluno não tem créditos. Renove o pacote.",
  attendance_already_marked: "A presença desta aula já foi marcada.", session_in_future: "Só dá para marcar presença em aula de hoje ou passada.",
  reason_required: "Informe o motivo.", membership_ended: "Matrícula encerrada não pode ser reativada. Faça uma nova.", invalid_period: "Competência inválida.",
};
const errorText = (m = "") => ERRORS[Object.keys(ERRORS).find((k) => m.includes(k)) ?? ""] ?? "Não foi possível concluir. Tente de novo.";
const select = "block h-10 w-full rounded-md border bg-background px-3 text-sm";
async function rpc<T>(fn: string, args: Record<string, unknown>): Promise<T> {
  const r = await callRpc<T>(supabase, fn, args);
  if (r.error) throw new Error(r.error.message ?? "");
  return r.data as T;
}
const useRefresh = (salonId: string) => { const qc = useQueryClient(); return () => { void qc.invalidateQueries({ queryKey: ["mb-overview", salonId] }); void qc.invalidateQueries({ queryKey: ["mb-roll", salonId] }); }; };

function PlanForm({ salonId, onDone }: { salonId: string; onDone: () => void }) {
  const refresh = useRefresh(salonId);
  const [f, setF] = useState({ name: "", kind: "monthly", price: "", perWeek: "", credits: "8", days: "60", makeups: "1" });
  const price = parseBRL(f.price);
  const valid = f.name.trim().length >= 2 && price !== null && (f.kind === "monthly" || (Number(f.credits) >= 1 && Number(f.days) >= 1));
  const save = useMutation({ mutationFn: () => rpc("mb_save_plan", { p_salon: salonId, p_plan: null, p_name: f.name, p_kind: f.kind, p_price_cents: price,
      p_classes_per_week: f.perWeek ? Number(f.perWeek) : null, p_credits: f.kind === "credits" ? Number(f.credits) : null, p_validity_days: f.kind === "credits" ? Number(f.days) : null, p_makeups: Number(f.makeups || 0) }),
    onSuccess: () => { toast.success("Plano criado."); refresh(); onDone(); }, onError: (e: Error) => toast.error(errorText(e.message)) });
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });
  return (
    <form className="space-y-3" aria-label="Novo plano" onSubmit={(e) => { e.preventDefault(); if (valid) save.mutate(); }}>
      <div className="grid gap-3 sm:grid-cols-3">
        <div className="space-y-1 sm:col-span-2"><Label htmlFor="pl-name">Nome</Label><Input id="pl-name" maxLength={80} value={f.name} onChange={set("name")} placeholder="Ex.: Pilates 2x por semana" /></div>
        <div className="space-y-1"><Label htmlFor="pl-kind">Tipo</Label><select id="pl-kind" className={select} value={f.kind} onChange={set("kind")}>
          <option value="monthly">Mensal</option><option value="credits">Pacote de aulas</option></select></div>
        <div className="space-y-1"><Label htmlFor="pl-price">{f.kind === "monthly" ? "Mensalidade (R$)" : "Valor do pacote (R$)"}</Label><Input id="pl-price" inputMode="decimal" value={f.price} onChange={set("price")} /></div>
        {f.kind === "monthly" ? <div className="space-y-1"><Label htmlFor="pl-week">Aulas por semana (vazio = livre)</Label><Input id="pl-week" type="number" min={1} max={14} value={f.perWeek} onChange={set("perWeek")} /></div>
          : <><div className="space-y-1"><Label htmlFor="pl-credits">Aulas no pacote</Label><Input id="pl-credits" type="number" min={1} value={f.credits} onChange={set("credits")} /></div>
              <div className="space-y-1"><Label htmlFor="pl-days">Validade (dias)</Label><Input id="pl-days" type="number" min={1} value={f.days} onChange={set("days")} /></div></>}
        <div className="space-y-1"><Label htmlFor="pl-mk">Reposições por falta avisada</Label><Input id="pl-mk" type="number" min={0} max={20} value={f.makeups} onChange={set("makeups")} /></div>
      </div>
      <div className="flex gap-2"><Button type="submit" disabled={!valid || save.isPending}>Salvar plano</Button><Button type="button" variant="ghost" onClick={onDone}>Cancelar</Button></div>
    </form>
  );
}

function Students({ salonId, data }: { salonId: string; data: Overview }) {
  const refresh = useRefresh(salonId);
  const { catalog } = useSalonContext();
  const [f, setF] = useState({ client: "", plan: "" });
  const [ending, setEnding] = useState<{ id: string; reason: string } | null>(null);
  const enroll = useMutation({ mutationFn: () => rpc("mb_enroll", { p_salon: salonId, p_client: f.client, p_plan: f.plan, p_starts_on: null }),
    onSuccess: () => { toast.success("Matrícula feita."); setF({ client: "", plan: "" }); refresh(); }, onError: (e: Error) => toast.error(errorText(e.message)) });
  const end = useMutation({ mutationFn: () => rpc("mb_set_status", { p_salon: salonId, p_membership: ending!.id, p_status: "ended", p_reason: ending!.reason }),
    onSuccess: () => { toast.success("Matrícula encerrada."); setEnding(null); refresh(); }, onError: (e: Error) => toast.error(errorText(e.message)) });
  return (
    <div className="space-y-4">
      <form aria-label="Nova matrícula" className="grid gap-2 rounded-xl border p-4 sm:grid-cols-[1fr_1fr_auto] sm:items-end" onSubmit={(e) => { e.preventDefault(); enroll.mutate(); }}>
        <div className="space-y-1"><Label htmlFor="mb-client">Aluno</Label><select id="mb-client" className={select} value={f.client} onChange={(e) => setF({ ...f, client: e.target.value })}>
          <option value="">Escolha</option>{catalog.clients.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></div>
        <div className="space-y-1"><Label htmlFor="mb-plan">Plano</Label><select id="mb-plan" className={select} value={f.plan} onChange={(e) => setF({ ...f, plan: e.target.value })}>
          <option value="">Escolha</option>{data.plans.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></div>
        <Button type="submit" disabled={!f.client || !f.plan || enroll.isPending}><Plus aria-hidden />Matricular</Button>
      </form>
      {!data.memberships.length ? <EmptyState icon={IdCard} title="Nenhuma matrícula" description="Crie um plano e matricule o primeiro aluno." />
        : <ul className="divide-y rounded-xl border bg-card" aria-label="Matrículas">{data.memberships.map((m) => (
            <li key={m.id} className="space-y-2 p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span><span className="font-medium">{m.client_name}</span><span className="block text-sm text-muted-foreground">{m.plan_name} · desde {format(parseISO(m.starts_on), "dd/MM/yyyy")}
                  {m.ends_on ? ` · até ${format(parseISO(m.ends_on), "dd/MM/yyyy")}` : ""} · {m.attended_30d} presença(s) em 30 dias</span></span>
                <span className="flex items-center gap-2">{m.credits_left !== null && <Badge variant={m.credits_left > 0 ? "secondary" : "destructive"}>{m.credits_left} crédito(s)</Badge>}
                  {m.makeups_left > 0 && <Badge variant="outline">{m.makeups_left} reposição(ões)</Badge>}<Badge variant={m.status === "active" ? "default" : "outline"}>{STATUS[m.status]}</Badge>
                  {m.status !== "ended" && <Button size="sm" variant="ghost" onClick={() => setEnding({ id: m.id, reason: "" })}>Encerrar</Button>}</span>
              </div>
              {ending?.id === m.id && <div className="flex gap-2"><Input aria-label="Motivo do encerramento" placeholder="Motivo" value={ending.reason} onChange={(e) => setEnding({ ...ending, reason: e.target.value })} />
                <Button size="sm" disabled={ending.reason.trim().length < 3 || end.isPending} onClick={() => end.mutate()}>Confirmar</Button><Button size="sm" variant="ghost" onClick={() => setEnding(null)}>Voltar</Button></div>}
            </li>))}</ul>}
    </div>
  );
}

function RollCallTab({ salonId }: { salonId: string }) {
  const refresh = useRefresh(salonId);
  const [date, setDate] = useState(format(new Date(), "yyyy-MM-dd"));
  const q = useQuery({ queryKey: ["mb-roll", salonId, date], queryFn: () => rpc<RollCall[]>("mb_roll_call", { p_salon: salonId, p_date: date }) });
  const mark = useMutation({ mutationFn: (v: { id: string; status: string }) => rpc<{ credit_used: boolean; makeup: boolean }>("mb_mark_attendance", { p_salon: salonId, p_enrollment: v.id, p_status: v.status }),
    onSuccess: (r) => { toast.success(r.credit_used ? "Presença marcada (1 crédito usado)." : r.makeup ? "Falta registrada com direito a reposição." : "Registrado."); void q.refetch(); refresh(); },
    onError: (e: Error) => toast.error(errorText(e.message)) });
  return (
    <div className="space-y-4">
      <div className="flex items-end gap-2"><div className="space-y-1"><Label htmlFor="rc-date">Dia</Label><Input id="rc-date" type="date" max={format(new Date(), "yyyy-MM-dd")} value={date} onChange={(e) => setDate(e.target.value)} /></div></div>
      {q.isLoading ? <Skeleton className="h-32 rounded-xl" /> : !q.data?.length ? <EmptyState icon={CalendarCheck} title="Sem aulas neste dia" description="As turmas são criadas em Turmas." />
        : q.data.map((s) => (
          <Card key={s.session_id}><CardContent className="space-y-2 pt-5">
            <p className="font-medium">{s.start_time.slice(0, 5)} · {s.service} <span className="text-sm text-muted-foreground">({s.students.length}/{s.capacity})</span></p>
            {!s.students.length ? <p className="text-sm text-muted-foreground">Sem inscritos.</p> : <ul className="space-y-2" aria-label={`Chamada ${s.start_time.slice(0, 5)}`}>{s.students.map((st) => (
              <li key={st.enrollment_id} className="flex flex-wrap items-center justify-between gap-2 text-sm">
                <span>{st.client_name}{st.credits_left !== null ? <span className="text-muted-foreground"> · {st.credits_left} crédito(s)</span> : null}</span>
                {st.attendance ? <Badge variant={st.attendance === "present" ? "default" : "secondary"}>{ATT[st.attendance]}</Badge>
                  : <span className="flex gap-1">{(["present", "absent_notice", "absent"] as const).map((k) => <Button key={k} size="sm" variant={k === "present" ? "default" : "outline"}
                      disabled={mark.isPending} onClick={() => mark.mutate({ id: st.enrollment_id, status: k })}>{ATT[k]}</Button>)}</span>}
              </li>))}</ul>}
          </CardContent></Card>))}
    </div>
  );
}

function Charges({ salonId, data }: { salonId: string; data: Overview }) {
  const refresh = useRefresh(salonId);
  const [period, setPeriod] = useState(format(new Date(), "yyyy-MM"));
  const gen = useMutation({ mutationFn: () => rpc<{ created: number; finance: boolean }>("mb_generate_charges", { p_salon: salonId, p_period: period, p_due_day: 10 }),
    onSuccess: (r) => { toast.success(r.created ? `${r.created} mensalidade(s) gerada(s)${r.finance ? " e lançada(s) em contas a receber" : ""}.` : "Nenhuma mensalidade nova: já estavam geradas."); refresh(); },
    onError: (e: Error) => toast.error(errorText(e.message)) });
  return (
    <div className="space-y-4">
      <p className="text-sm text-muted-foreground">Gera uma mensalidade por matrícula mensal ativa no mês, sem duplicar. {data.finance_enabled ? "Cada uma vira conta a receber com vencimento no dia 10." : "Com o Financeiro completo ativo, viram contas a receber."} Nada é cobrado do aluno automaticamente.</p>
      <div className="flex items-end gap-2"><div className="space-y-1"><Label htmlFor="ch-period">Competência</Label><Input id="ch-period" type="month" value={period} onChange={(e) => setPeriod(e.target.value)} /></div>
        <Button disabled={!period || gen.isPending} onClick={() => gen.mutate()}><Receipt aria-hidden />Gerar mensalidades</Button></div>
      {data.charges.length > 0 && <ul className="divide-y rounded-xl border bg-card text-sm" aria-label="Mensalidades geradas">{data.charges.map((c) => (
        <li key={c.period} className="flex justify-between p-3"><span>{c.period}</span><span>{c.count} · {brl(c.total_cents)}</span></li>))}</ul>}
    </div>
  );
}

export default function MembershipsPage() {
  const { salonId, loading } = useSalonContext();
  const [creating, setCreating] = useState(false);
  const q = useQuery({ queryKey: ["mb-overview", salonId], enabled: !!salonId, queryFn: () => rpc<Overview>("mb_overview", { p_salon: salonId }) });
  return (
    <AdminLayout>
      <PageHeader title="Matrículas" description="Planos mensais e pacotes de aulas, chamada com créditos e reposições, e mensalidades." />
      {!salonId ? (loading ? <Skeleton className="h-40 rounded-xl" /> : <p className="text-sm text-muted-foreground">Cadastre seu estabelecimento em Configurações.</p>)
        : q.isLoading ? <Skeleton className="h-40 rounded-xl" /> : q.isError ? <p role="alert" className="text-sm text-destructive">{errorText((q.error as Error).message)}</p>
        : <Tabs defaultValue="chamada" data-tour="memberships-tabs">
            <TabsList className="flex-wrap"><TabsTrigger value="chamada">Chamada</TabsTrigger><TabsTrigger value="alunos">Alunos</TabsTrigger>
              <TabsTrigger value="planos">Planos</TabsTrigger><TabsTrigger value="mensalidades">Mensalidades</TabsTrigger></TabsList>
            <TabsContent value="chamada" className="pt-4"><RollCallTab salonId={salonId} /></TabsContent>
            <TabsContent value="alunos" className="pt-4"><Students salonId={salonId} data={q.data!} /></TabsContent>
            <TabsContent value="planos" className="space-y-4 pt-4">
              {creating ? <Card><CardContent className="pt-6"><PlanForm salonId={salonId} onDone={() => setCreating(false)} /></CardContent></Card>
                : <Button onClick={() => setCreating(true)}><Plus aria-hidden />Novo plano</Button>}
              {!q.data!.plans.length ? <EmptyState icon={IdCard} title="Nenhum plano" description="Crie um plano mensal ou um pacote de aulas." />
                : <ul className="divide-y rounded-xl border bg-card" aria-label="Planos">{q.data!.plans.map((p) => (
                    <li key={p.id} className="flex flex-wrap justify-between gap-2 p-4"><span><span className="font-medium">{p.name}</span>
                      <span className="block text-sm text-muted-foreground">{p.kind === "monthly" ? `Mensal${p.classes_per_week ? ` · ${p.classes_per_week}x por semana` : " · livre"}` : `${p.credits} aulas em ${p.validity_days} dias`}
                        {p.makeups_per_month ? ` · ${p.makeups_per_month} reposição(ões)` : ""}</span></span><strong>{brl(p.price_cents)}</strong></li>))}</ul>}
            </TabsContent>
            <TabsContent value="mensalidades" className="pt-4"><Charges salonId={salonId} data={q.data!} /></TabsContent>
          </Tabs>}
    </AdminLayout>
  );
}
