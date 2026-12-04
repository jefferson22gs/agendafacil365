import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { format, parseISO } from "date-fns";
import { toast } from "sonner";
import { Bell, CalendarPlus, ShieldCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { supabase } from "@/integrations/supabase/client";
import { callRpc, isMissingRpc } from "@/lib/rpcFallback";

// Área da pessoa autorizada (conta autenticada). Toda chamada reconfere a concessão no servidor; nada aqui decide acesso.
interface Grant { id: string; scope: "book" | "notices"; salon_name: string; represented: string; expires_at: string }
interface Notice { kind: "booked" | "changed" | "cancelled"; created_at: string; represented: string; date: string; start_time: string; service: string | null }
const KIND: Record<Notice["kind"], string> = { booked: "Agendamento marcado", changed: "Horário alterado", cancelled: "Agendamento cancelado" };
const errorText = (m = "") =>
  /invalid_or_expired_code/.test(m) ? "Código inválido ou vencido. Peça um novo ao estabelecimento."
  : /too_many_attempts/.test(m) ? "Muitas tentativas. Aguarde uma hora e tente de novo."
  : /verified_account_required/.test(m) ? "Confirme seu e-mail antes de aceitar uma autorização."
  : /delegation_not_usable/.test(m) ? "Esta autorização não está mais válida."
  : /slot_unavailable|slot_conflict/.test(m) ? "Esse horário acabou de ser ocupado. Escolha outro."
  : /contact_phone_required/.test(m) ? "O cadastro da pessoa não tem telefone. Fale com o estabelecimento." : "Não foi possível concluir. Tente de novo.";
const newKey = () => `dlg_${crypto.randomUUID().replace(/-/g, "")}`;

function BookFor({ grant }: { grant: Grant }) {
  const qc = useQueryClient();
  const [svc, setSvc] = useState(""); const [pro, setPro] = useState(""); const [date, setDate] = useState(""); const [time, setTime] = useState("");
  const [key] = useState(newKey);
  const opts = useQuery({
    queryKey: ["dlg-services", grant.id],
    queryFn: async () => {
      const r = await callRpc<{ services: { id: string; name: string }[]; professionals: { id: string; name: string }[] }>(supabase, "delegated_services", { p_delegation: grant.id });
      if (r.error) throw new Error(r.error.message ?? ""); return r.data!;
    },
  });
  const slots = useQuery({
    queryKey: ["dlg-slots", grant.id, svc, pro, date], enabled: !!svc && !!pro && !!date,
    queryFn: async () => {
      const r = await callRpc<string[]>(supabase, "delegated_slots", { p_delegation: grant.id, p_professional: pro, p_service: svc, p_date: date });
      if (r.error) throw new Error(r.error.message ?? ""); return r.data ?? [];
    },
  });
  const upcoming = useQuery({
    queryKey: ["dlg-upcoming", grant.id],
    queryFn: async () => {
      const r = await callRpc<{ date: string; start_time: string; service: string | null; status: string }[]>(supabase, "delegated_upcoming", { p_delegation: grant.id });
      if (r.error) throw new Error(r.error.message ?? ""); return r.data ?? [];
    },
  });
  const book = useMutation({
    mutationFn: async () => {
      const r = await callRpc<{ id: string; duplicate: boolean }>(supabase, "delegated_book",
        { p_delegation: grant.id, p_professional: pro, p_service: svc, p_date: date, p_start: time, p_request_key: key });
      if (r.error) throw new Error(r.error.message ?? ""); return r.data!;
    },
    onSuccess: () => { toast.success(`Agendamento de ${grant.represented} enviado ao estabelecimento.`); setTime(""); void qc.invalidateQueries({ queryKey: ["dlg-upcoming", grant.id] }); void qc.invalidateQueries({ queryKey: ["dlg-slots", grant.id] }); },
    onError: (e: Error) => { toast.error(errorText(e.message)); void qc.invalidateQueries({ queryKey: ["my-delegations"] }); },
  });
  if (opts.isError) return <p className="text-sm text-destructive">{errorText((opts.error as Error).message)}</p>;
  return (
    <div className="space-y-3">
      <div className="grid gap-3 sm:grid-cols-3">
        <div className="space-y-1"><Label htmlFor={`dlg-svc-${grant.id}`}>Serviço</Label>
          <Select value={svc} onValueChange={(v) => { setSvc(v); setTime(""); }}>
            <SelectTrigger id={`dlg-svc-${grant.id}`}><SelectValue placeholder="Escolha" /></SelectTrigger>
            <SelectContent>{(opts.data?.services ?? []).map((s) => <SelectItem key={s.id} value={s.id}>{s.name}</SelectItem>)}</SelectContent>
          </Select></div>
        <div className="space-y-1"><Label htmlFor={`dlg-pro-${grant.id}`}>Profissional</Label>
          <Select value={pro} onValueChange={(v) => { setPro(v); setTime(""); }}>
            <SelectTrigger id={`dlg-pro-${grant.id}`}><SelectValue placeholder="Escolha" /></SelectTrigger>
            <SelectContent>{(opts.data?.professionals ?? []).map((p) => <SelectItem key={p.id} value={p.id}>{p.name}</SelectItem>)}</SelectContent>
          </Select></div>
        <div className="space-y-1"><Label htmlFor={`dlg-date-${grant.id}`}>Data</Label>
          <Input id={`dlg-date-${grant.id}`} type="date" min={new Date().toISOString().slice(0, 10)} value={date} onChange={(e) => { setDate(e.target.value); setTime(""); }} /></div>
      </div>
      {slots.isError ? <p className="text-sm text-destructive">{errorText((slots.error as Error).message)}</p>
      : slots.data && (slots.data.length === 0 ? <p className="text-sm text-muted-foreground">Nenhum horário livre nesta data.</p> : (
        <div className="flex flex-wrap gap-2" role="group" aria-label="Horários disponíveis">
          {slots.data.map((t) => <Button key={t} size="sm" variant={time === t ? "default" : "outline"} aria-pressed={time === t} onClick={() => setTime(t)}>{t}</Button>)}
        </div>
      ))}
      <Button disabled={!time || book.isPending} onClick={() => book.mutate()}><CalendarPlus className="mr-1 h-4 w-4" aria-hidden />Agendar para {grant.represented}</Button>
      {(upcoming.data ?? []).length > 0 && (
        <ul className="space-y-1 text-sm" aria-label={`Próximos de ${grant.represented}`}>
          {upcoming.data!.map((u, i) => <li key={i}>{format(parseISO(u.date), "dd/MM")} às {u.start_time} · {u.service ?? "Atendimento"}</li>)}
        </ul>
      )}
    </div>
  );
}

export function DelegatedAgenda() {
  const qc = useQueryClient();
  const [code, setCode] = useState("");
  const grants = useQuery({
    queryKey: ["my-delegations"],
    queryFn: async () => {
      const r = await callRpc<Grant[]>(supabase, "my_delegations", {});
      if (isMissingRpc(r.error)) return null;
      if (r.error) throw new Error(r.error.message ?? ""); return r.data ?? [];
    },
  });
  const notices = useQuery({
    queryKey: ["my-delegation-notices"], enabled: !!grants.data?.some((g) => g.scope === "notices"),
    queryFn: async () => {
      const r = await callRpc<Notice[]>(supabase, "delegated_notices", {});
      if (r.error) throw new Error(r.error.message ?? ""); return r.data ?? [];
    },
  });
  const accept = useMutation({
    mutationFn: async () => {
      const r = await callRpc<{ ok: boolean; reason?: string }>(supabase, "crm_delegation_accept", { p_code: code.trim() });
      if (r.error) throw new Error(r.error.message ?? "");
      if (!r.data?.ok) throw new Error(r.data?.reason ?? "invalid_or_expired_code");
    },
    onSuccess: () => { toast.success("Autorização aceita."); setCode(""); void qc.invalidateQueries({ queryKey: ["my-delegations"] }); },
    onError: (e: Error) => toast.error(errorText(e.message)),
  });
  if (grants.data === null) return null;
  const list = grants.data ?? [];
  return (
    <Card data-tour="delegated-agenda">
      <CardHeader><CardTitle className="flex items-center gap-2 text-lg"><ShieldCheck className="h-5 w-5" aria-hidden />Pessoas que você representa</CardTitle></CardHeader>
      <CardContent className="space-y-5">
        <form className="flex flex-wrap items-end gap-2" onSubmit={(e) => { e.preventDefault(); if (code.trim()) accept.mutate(); }}>
          <div className="space-y-1"><Label htmlFor="dlg-code">Código de autorização recebido no estabelecimento</Label>
            <Input id="dlg-code" autoComplete="off" maxLength={20} value={code} onChange={(e) => setCode(e.target.value)} className="w-56 font-mono uppercase" /></div>
          <Button type="submit" variant="outline" disabled={!code.trim() || accept.isPending}>Aceitar autorização</Button>
        </form>
        {grants.isError ? <p className="text-sm text-destructive">{errorText((grants.error as Error).message)}</p>
        : list.length === 0 ? <p className="text-sm text-muted-foreground">Nenhuma autorização ativa.</p>
        : list.map((g) => (
          <section key={g.id} className="space-y-3 rounded-xl border p-4" aria-label={`${g.represented} — ${g.salon_name}`}>
            <p className="text-sm"><strong>{g.represented}</strong> · {g.salon_name} · {g.scope === "book" ? "pode agendar" : "recebe avisos"} até {format(parseISO(g.expires_at), "dd/MM/yyyy")}</p>
            {g.scope === "book" && <BookFor grant={g} />}
          </section>
        ))}
        {(notices.data ?? []).length > 0 && (
          <section className="space-y-2" aria-labelledby="dlg-notices">
            <h3 id="dlg-notices" className="flex items-center gap-2 font-semibold"><Bell className="h-4 w-4" aria-hidden />Avisos</h3>
            <ul className="space-y-1 text-sm">{notices.data!.map((n, i) => <li key={i}>{KIND[n.kind]}: {n.represented} · {format(parseISO(n.date), "dd/MM")} às {n.start_time}{n.service ? ` · ${n.service}` : ""}</li>)}</ul>
          </section>
        )}
      </CardContent>
    </Card>
  );
}
