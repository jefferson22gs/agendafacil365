import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Clock, DoorOpen, Ticket, UserPlus } from "lucide-react";
import { EmptyState } from "@/components/ui/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { supabase } from "@/integrations/supabase/client";
import { callRpc } from "@/lib/rpcFallback";
import { cn } from "@/lib/utils";

/** Fila de encaixe por ordem de chegada (migration 20261202003700). O servidor decide ordem, profissional livre e conflito. */
interface Pro { id: string; name: string }
export interface WalkinEntry {
  id: string; ticket: number; client_name: string; status: "waiting" | "seated" | "left"; service_name: string | null;
  duration_minutes: number | null; professional_id: string | null; professional_name: string | null; wait_minutes: number | null;
  ahead: number | null; free_now: Pro[] | null; end_reason: string | null;
}
const ERRORS: Record<string, string> = {
  not_next_in_line: "Há alguém que chegou antes e pode ser atendido por este profissional. Informe o motivo para passar na frente.",
  professional_busy: "Este profissional não está livre agora (atendimento, agendamento ou folga).",
  invalid_professional: "Este profissional não faz esse serviço.", wrong_professional: "O cliente pediu outro profissional.",
  professional_required: "Escolha quem vai atender.", invalid_service: "Escolha um serviço ativo.", name_required: "Informe o nome do cliente.",
  entry_closed: "Esta senha já foi atendida ou saiu da fila.", entry_expired: "Esta senha é de outro dia.",
  module_disabled: "A recepção não está ativa para o seu estabelecimento.", forbidden: "Sem permissão para esta ação.",
};
const errorText = (m = "") => ERRORS[Object.keys(ERRORS).find((k) => m.includes(k)) ?? ""] ?? "Não foi possível concluir. Tente de novo.";
const select = "block h-10 w-full rounded-md border bg-background px-3 text-sm";
const newKey = () => `walkin-${typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2)}`}`;
async function rpc<T>(fn: string, args: Record<string, unknown>): Promise<T> {
  const r = await callRpc<T>(supabase, fn, args);
  if (r.error) throw new Error(r.error.message ?? "");
  return r.data as T;
}

function Waiting({ salonId, entry, pros }: { salonId: string; entry: WalkinEntry; pros: Pro[] }) {
  const qc = useQueryClient();
  const free = entry.free_now ?? [];
  const [pro, setPro] = useState(entry.professional_id ?? "");
  const [reason, setReason] = useState("");
  const [needsReason, setNeedsReason] = useState(false);
  const refresh = () => { void qc.invalidateQueries({ queryKey: ["walkin", salonId] }); void qc.invalidateQueries({ queryKey: ["reception", salonId] }); };
  const chosen = pro || free[0]?.id || "";
  const seat = useMutation({
    mutationFn: () => rpc<{ appointment_id: string }>("walkin_seat", { p_salon: salonId, p_entry: entry.id, p_professional: chosen || null, p_skip_reason: reason.trim() || null }),
    onSuccess: () => { toast.success(`Senha ${entry.ticket} em atendimento.`); refresh(); },
    onError: (e: Error) => { if (e.message.includes("not_next_in_line")) setNeedsReason(true); toast.error(errorText(e.message)); },
  });
  const leave = useMutation({
    mutationFn: () => rpc("walkin_leave", { p_salon: salonId, p_entry: entry.id, p_reason: null }),
    onSuccess: () => { toast.success(`Senha ${entry.ticket} saiu da fila.`); refresh(); }, onError: (e: Error) => toast.error(errorText(e.message)),
  });
  const options = entry.professional_id ? pros.filter((p) => p.id === entry.professional_id) : pros;
  return (
    <Card data-testid="walkin-waiting"><CardContent className="flex flex-col gap-3 p-4 sm:flex-row sm:items-start sm:justify-between">
      <div className="min-w-0">
        <p className="flex flex-wrap items-center gap-2 font-medium">
          <span className="tabular-nums text-lg font-semibold">#{entry.ticket}</span> {entry.client_name}
          {entry.ahead === 0 && <Badge>Próximo</Badge>}
        </p>
        <p className="text-sm text-muted-foreground">{[entry.service_name, entry.duration_minutes ? `${entry.duration_minutes} min` : null, entry.professional_name ? `prefere ${entry.professional_name}` : "qualquer profissional"].filter(Boolean).join(" · ")}</p>
        <p className="mt-1 flex items-center gap-1 text-sm"><Clock className="h-4 w-4" aria-hidden />Esperando há {entry.wait_minutes ?? 0} min{entry.ahead ? ` · ${entry.ahead} na frente` : ""}</p>
        <p className="mt-1 text-sm text-muted-foreground">{free.length ? `Livre agora: ${free.map((p) => p.name).join(", ")}` : "Nenhum profissional livre agora para este serviço."}</p>
      </div>
      <div className="flex w-full flex-col gap-2 sm:w-64">
        <Label className="sr-only" htmlFor={`walkin-pro-${entry.id}`}>Quem vai atender a senha {entry.ticket}</Label>
        <select id={`walkin-pro-${entry.id}`} className={select} value={chosen} onChange={(e) => setPro(e.target.value)} disabled={!!entry.professional_id}>
          {!chosen && <option value="">Escolha o profissional</option>}
          {options.map((p) => <option key={p.id} value={p.id}>{p.name}{free.some((f) => f.id === p.id) ? " (livre)" : ""}</option>)}
        </select>
        {needsReason && (
          <div>
            <Label htmlFor={`walkin-reason-${entry.id}`}>Motivo para passar na frente</Label>
            <Input id={`walkin-reason-${entry.id}`} value={reason} maxLength={200} onChange={(e) => setReason(e.target.value)} placeholder="Ex.: cliente anterior foi ao caixa" />
          </div>
        )}
        <div className="flex gap-2">
          <Button className="flex-1" size="sm" disabled={seat.isPending || !chosen} onClick={() => seat.mutate()}>Atender agora</Button>
          <Button size="sm" variant="ghost" disabled={leave.isPending} onClick={() => leave.mutate()}><DoorOpen className="mr-1 h-4 w-4" aria-hidden />Saiu</Button>
        </div>
      </div>
    </CardContent></Card>
  );
}

export function WalkinQueue({ salonId }: { salonId: string }) {
  const qc = useQueryClient();
  const [form, setForm] = useState({ client: "", name: "", service: "", pro: "" });
  const [key, setKey] = useState(newKey);
  const queue = useQuery({
    queryKey: ["walkin", salonId], refetchInterval: 30_000,
    queryFn: () => rpc<WalkinEntry[]>("walkin_list", { p_salon: salonId }).then((d) => d ?? []),
  });
  const catalog = useQuery({
    queryKey: ["walkin-catalog", salonId],
    queryFn: async () => {
      const [services, pros, clients] = await Promise.all([
        supabase.from("services").select("id, name, duration_minutes, is_active").eq("salon_id", salonId).order("name"),
        supabase.from("professionals").select("id, name, is_active").eq("salon_id", salonId).order("name"),
        supabase.from("clients").select("id, name").eq("salon_id", salonId).order("name").limit(500),
      ]);
      if (services.error) throw services.error;
      if (pros.error) throw pros.error;
      return {
        services: (services.data ?? []).filter((s) => s.is_active !== false) as { id: string; name: string; duration_minutes: number | null }[],
        pros: (pros.data ?? []).filter((p) => p.is_active !== false) as Pro[],
        clients: (clients.data ?? []) as { id: string; name: string }[],
      };
    },
  });
  const add = useMutation({
    mutationFn: () => rpc<string>("walkin_add", { p_salon: salonId, p_client: form.client || null, p_name: form.name.trim() || null,
      p_service: form.service, p_professional: form.pro || null, p_request_key: key }),
    onSuccess: () => { toast.success("Cliente na fila."); setForm({ client: "", name: "", service: form.service, pro: "" }); setKey(newKey()); void qc.invalidateQueries({ queryKey: ["walkin", salonId] }); },
    onError: (e: Error) => toast.error(errorText(e.message)),
  });
  const rows = queue.data ?? [];
  const waiting = rows.filter((r) => r.status === "waiting");
  const done = rows.filter((r) => r.status !== "waiting");
  const services = catalog.data?.services ?? [], pros = catalog.data?.pros ?? [], clients = catalog.data?.clients ?? [];
  return (
    <div className="space-y-4">
      <Card><CardContent className="pt-5">
        <form aria-label="Pôr na fila" className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5 lg:items-end" data-tour="walkin-add"
          onSubmit={(e) => { e.preventDefault(); if (!form.service) { toast.error("Escolha o serviço."); return; } add.mutate(); }}>
          <div><Label htmlFor="walkin-client">Cliente cadastrado</Label>
            <select id="walkin-client" className={select} value={form.client} onChange={(e) => setForm({ ...form, client: e.target.value })}>
              <option value="">Não cadastrado</option>{clients.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select></div>
          <div><Label htmlFor="walkin-name">Nome</Label>
            <Input id="walkin-name" value={form.name} maxLength={120} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder={form.client ? "Usa o do cadastro" : "Como chamar"} /></div>
          <div><Label htmlFor="walkin-service">Serviço</Label>
            <select id="walkin-service" className={select} value={form.service} onChange={(e) => setForm({ ...form, service: e.target.value })}>
              <option value="">Escolha</option>{services.map((s) => <option key={s.id} value={s.id}>{s.name}{s.duration_minutes ? ` (${s.duration_minutes} min)` : ""}</option>)}
            </select></div>
          <div><Label htmlFor="walkin-pro">Profissional</Label>
            <select id="walkin-pro" className={select} value={form.pro} onChange={(e) => setForm({ ...form, pro: e.target.value })}>
              <option value="">Qualquer um</option>{pros.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select></div>
          <Button type="submit" disabled={add.isPending}><UserPlus className="mr-2 h-4 w-4" aria-hidden />Pôr na fila</Button>
        </form>
        <p className="mt-3 text-xs text-muted-foreground">A fila guarda só o nome, sem telefone. Ao atender, o sistema cria o agendamento de agora e ele aparece na aba Agendados como em atendimento.</p>
      </CardContent></Card>

      {queue.isLoading ? (
        <div className="space-y-3" role="status" aria-label="Carregando">{[0, 1].map((i) => <Skeleton key={i} className="h-24 rounded-xl" />)}</div>
      ) : queue.isError ? (
        <EmptyState title="Não foi possível carregar a fila" description={errorText((queue.error as Error)?.message)}
          action={<Button variant="outline" onClick={() => queue.refetch()}>Tentar de novo</Button>} />
      ) : waiting.length === 0 ? (
        <EmptyState icon={Ticket} title="Ninguém esperando" description="Quem chegar sem horário entra aqui por ordem de chegada." />
      ) : (
        <ul className="space-y-3" aria-label="Fila de chegada" data-tour="walkin-queue">{waiting.map((w) => <li key={w.id}><Waiting salonId={salonId} entry={w} pros={pros} /></li>)}</ul>
      )}
      {done.length > 0 && (
        <section aria-label="Já atendidos ou saíram">
          <h2 className="mb-2 text-sm font-medium text-muted-foreground">Hoje</h2>
          <ul className="divide-y rounded-xl border text-sm">{done.map((w) => (
            <li key={w.id} className={cn("flex flex-wrap items-center justify-between gap-2 px-4 py-2", w.status === "left" && "text-muted-foreground")}>
              <span><span className="tabular-nums">#{w.ticket}</span> {w.client_name} · {w.service_name}</span>
              <span>{w.status === "seated" ? `Atendido${w.professional_name ? ` por ${w.professional_name}` : ""}` : (w.end_reason ?? "Saiu")}</span>
            </li>))}</ul>
        </section>
      )}
    </div>
  );
}
