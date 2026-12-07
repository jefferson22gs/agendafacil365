import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { format, parseISO } from "date-fns";
import { toast } from "sonner";
import { Eye, LifeBuoy, ShieldCheck } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { supabase } from "@/integrations/supabase/client";
import { callRpc } from "@/lib/rpcFallback";
import { MODULE_BY_KEY } from "@/features/segments/modules";
import { SEGMENT_BY_KEY } from "@/features/segments/catalog";

/** Modo suporte (migration 20261202003300): pré-visualização sem dados pessoais e sessão autorizada pela empresa, mascarada. */
const ERRORS: Record<string, string> = {
  forbidden: "Sem permissão.", reason_required: "Descreva o motivo (10 a 300 caracteres).", invalid_duration: "Escolha entre 15 minutos e 4 horas.",
  support_already_open: "Já existe um pedido de suporte aberto para esta empresa.", support_not_pending: "Este pedido já foi respondido.", salon_not_found: "Empresa não encontrada.",
};
const errorText = (m = "") => ERRORS[Object.keys(ERRORS).find((k) => m.includes(k)) ?? ""] ?? "Não foi possível concluir. Tente de novo.";
async function rpc<T>(fn: string, args: Record<string, unknown>): Promise<T> {
  const r = await callRpc<T>(supabase, fn, args);
  if (r.error) throw new Error(r.error.message ?? "");
  return r.data as T;
}
const ACTION: Record<string, string> = { requested: "Pedido de acesso", approved: "Aprovado", denied: "Recusado", viewed: "Consulta do suporte", ended: "Encerrado", expired: "Prazo encerrado" };

interface Preview { salon: string; primary_segment: string | null; secondary_segments: string[]; active_modules: string[];
  counts: { clients: number; services: number; professionals: number; appointments_30d: number }; support: { status: string; expires_at: string | null } | null }
interface View { authorized: boolean; session?: { expires_at: string }; upcoming?: { date: string; start: string; status: string; service: string | null; professional: string | null; client: string; phone: string }[];
  services?: { name: string; duration: number; active: boolean }[] }

/** Super Admin: escolhe a empresa, vê a configuração, pede acesso e consulta só com aprovação. */
export function SupportConsole({ salons }: { salons: { id: string; name: string }[] }) {
  const qc = useQueryClient();
  const [salon, setSalon] = useState("");
  const [reason, setReason] = useState(""); const [minutes, setMinutes] = useState("60");
  const preview = useQuery({ queryKey: ["sa-support-preview", salon], enabled: !!salon, queryFn: () => rpc<Preview>("sa_support_preview", { p_salon: salon }) });
  const view = useQuery({ queryKey: ["sa-support-view", salon], enabled: !!salon && preview.data?.support?.status === "active", queryFn: () => rpc<View>("sa_support_view", { p_salon: salon }) });
  const refresh = () => { void qc.invalidateQueries({ queryKey: ["sa-support-preview", salon] }); void qc.invalidateQueries({ queryKey: ["sa-support-view", salon] }); };
  const request = useMutation({ mutationFn: () => rpc("sa_support_request", { p_salon: salon, p_reason: reason, p_minutes: Number(minutes) }),
    onSuccess: () => { toast.success("Pedido enviado. A empresa precisa aprovar no painel dela."); setReason(""); refresh(); }, onError: (e: Error) => toast.error(errorText(e.message)) });
  const end = useMutation({ mutationFn: () => rpc("sa_support_end", { p_salon: salon }), onSuccess: () => { toast.success("Sessão encerrada."); refresh(); }, onError: (e: Error) => toast.error(errorText(e.message)) });
  const p = preview.data;
  return (
    <div className="space-y-4">
      <p className="text-sm text-muted-foreground">Sem senha nem acesso à conta do cliente. A pré-visualização mostra só a configuração. Dados de agenda aparecem mascarados e apenas depois que a empresa aprova o pedido. Tudo fica registrado.</p>
      <div className="max-w-md space-y-1"><Label htmlFor="sup-salon">Empresa</Label>
        <select id="sup-salon" className="block h-10 w-full rounded-md border bg-background px-3 text-sm" value={salon} onChange={(e) => setSalon(e.target.value)}>
          <option value="">Escolha</option>{salons.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></div>
      {p && <Card><CardHeader className="pb-2"><CardTitle className="flex items-center gap-2 text-base"><Eye aria-hidden className="h-4 w-4" />Pré-visualização · {p.salon}</CardTitle></CardHeader>
        <CardContent className="space-y-3 text-sm" data-testid="support-preview">
          <p>Segmento: <strong>{p.primary_segment ? SEGMENT_BY_KEY[p.primary_segment]?.label ?? p.primary_segment : "Legado (sem segmento)"}</strong>
            {p.secondary_segments.length ? ` · também ${p.secondary_segments.map((k) => SEGMENT_BY_KEY[k]?.label ?? k).join(", ")}` : ""}</p>
          <p>{p.counts.clients} clientes · {p.counts.services} serviços · {p.counts.professionals} profissionais · {p.counts.appointments_30d} agendamentos em 30 dias</p>
          <ul className="flex flex-wrap gap-1" aria-label="Módulos ativos">{p.active_modules.map((k) => <li key={k}><Badge variant="secondary">{MODULE_BY_KEY[k]?.label ?? k}</Badge></li>)}</ul>
        </CardContent></Card>}
      {p && !p.support && <Card><CardContent className="space-y-2 pt-5">
        <p className="flex items-center gap-2 text-sm font-medium"><LifeBuoy aria-hidden className="h-4 w-4" />Pedir acesso de suporte (somente leitura, mascarado)</p>
        <div className="space-y-1"><Label htmlFor="sup-reason">Motivo (a empresa vê)</Label><Input id="sup-reason" maxLength={300} value={reason} onChange={(e) => setReason(e.target.value)} /></div>
        <div className="max-w-xs space-y-1"><Label htmlFor="sup-min">Duração</Label><select id="sup-min" className="block h-10 w-full rounded-md border bg-background px-3 text-sm" value={minutes} onChange={(e) => setMinutes(e.target.value)}>
          <option value="15">15 minutos</option><option value="60">1 hora</option><option value="240">4 horas</option></select></div>
        <Button disabled={reason.trim().length < 10 || request.isPending} onClick={() => request.mutate()}>Enviar pedido</Button>
      </CardContent></Card>}
      {p?.support?.status === "pending" && <p role="status" className="text-sm">Aguardando a empresa aprovar o acesso. <Button variant="link" className="h-auto p-0" onClick={() => end.mutate()}>Cancelar pedido</Button></p>}
      {p?.support?.status === "active" && view.data?.authorized && (
        <Card className="border-warning/50"><CardHeader className="pb-2"><CardTitle className="flex items-center gap-2 text-base" role="status"><ShieldCheck aria-hidden className="h-4 w-4" />
          Modo suporte ativo até {view.data.session ? format(parseISO(view.data.session.expires_at), "dd/MM HH:mm") : ""} · somente leitura</CardTitle></CardHeader>
          <CardContent className="space-y-3 text-sm">
            <ul className="space-y-1" aria-label="Próximos agendamentos (mascarados)">{(view.data.upcoming ?? []).map((a, i) => <li key={i}>{format(parseISO(a.date), "dd/MM")} {a.start.slice(0, 5)} · {a.service ?? "—"} · {a.professional ?? "—"} · {a.client} · {a.phone} · {a.status}</li>)}</ul>
            {!view.data.upcoming?.length && <p className="text-muted-foreground">Sem agendamentos nos próximos 7 dias.</p>}
            <Button variant="outline" onClick={() => end.mutate()}>Encerrar sessão</Button>
          </CardContent></Card>)}
    </div>
  );
}

/** Empresa: aprova, recusa ou encerra o acesso do suporte e vê o histórico. */
export function SupportAccessCard({ salonId }: { salonId: string }) {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["support-status", salonId], queryFn: () => rpc<{ open: { id: string; status: string; reason: string; minutes: number; expires_at: string | null } | null; history: { action: string; at: string; detail: string | null }[] }>("support_status", { p_salon: salonId }) });
  const refresh = () => void qc.invalidateQueries({ queryKey: ["support-status", salonId] });
  const decide = useMutation({ mutationFn: (approve: boolean) => rpc("support_decide", { p_salon: salonId, p_session: q.data!.open!.id, p_approve: approve }),
    onSuccess: (_d, approve) => { toast.success(approve ? "Acesso do suporte aprovado." : "Pedido recusado."); refresh(); }, onError: (e: Error) => toast.error(errorText(e.message)) });
  const end = useMutation({ mutationFn: () => rpc("support_end", { p_salon: salonId }), onSuccess: () => { toast.success("Acesso do suporte encerrado."); refresh(); }, onError: (e: Error) => toast.error(errorText(e.message)) });
  const o = q.data?.open;
  if (!q.data) return null;
  return (
    <Card data-testid="support-access"><CardHeader className="pb-2"><CardTitle className="flex items-center gap-2 text-base"><LifeBuoy aria-hidden className="h-4 w-4" />Acesso do suporte</CardTitle></CardHeader>
      <CardContent className="space-y-3 text-sm">
        {!o ? <p className="text-muted-foreground">Nenhum pedido. O suporte do Agenda Fácil 365 só vê dados da sua agenda (mascarados) se você aprovar.</p>
          : o.status === "pending" ? <div className="space-y-2" role="status"><p>O suporte pediu acesso por {o.minutes} minutos, somente leitura. Motivo: <strong>{o.reason}</strong></p>
              <div className="flex gap-2"><Button size="sm" disabled={decide.isPending} onClick={() => decide.mutate(true)}>Aprovar</Button><Button size="sm" variant="outline" disabled={decide.isPending} onClick={() => decide.mutate(false)}>Recusar</Button></div></div>
          : <div className="space-y-2" role="status"><p>Suporte com acesso até <strong>{o.expires_at ? format(parseISO(o.expires_at), "dd/MM HH:mm") : ""}</strong>.</p>
              <Button size="sm" variant="outline" disabled={end.isPending} onClick={() => end.mutate()}>Encerrar agora</Button></div>}
        {q.data.history.length > 0 && <details><summary className="cursor-pointer font-medium">Histórico</summary>
          <ul className="mt-2 space-y-1">{q.data.history.map((h, i) => <li key={i}>{format(parseISO(h.at), "dd/MM HH:mm")} · {ACTION[h.action] ?? h.action}{h.detail ? ` — ${h.detail}` : ""}</li>)}</ul></details>}
      </CardContent></Card>
  );
}
