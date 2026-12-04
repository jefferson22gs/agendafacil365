import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { format, parseISO } from "date-fns";
import { CalendarCheck, CheckCircle2, ClipboardList, ConciergeBell, Hourglass, Handshake, ListChecks, PhoneOff, Tag, UserPlus, Users } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { supabase } from "@/integrations/supabase/client";
import { callRpc } from "@/lib/rpcFallback";
import { ClientRelationships } from "./ClientRelationships";
import { CustomFields } from "./CustomFields";
import { DelegationReview } from "./DelegationReview";
import { ClientAssets } from "./ClientAssets";
import { ContactPreferences } from "./ContactPreferences";

export interface TimelineEvent { occurred_at: string; kind: string; title: string; detail: string | null; status: string | null; ref_id: string | null }

const KIND: Record<string, { icon: LucideIcon; label: string }> = {
  appointment: { icon: CalendarCheck, label: "Agendamento" },
  checkin: { icon: ConciergeBell, label: "Recepção" },
  waitlist: { icon: Hourglass, label: "Lista de espera" },
  waitlist_offer: { icon: ListChecks, label: "Oferta de vaga" },
  task: { icon: ClipboardList, label: "Tarefa" },
  task_done: { icon: CheckCircle2, label: "Tarefa" },
  tag: { icon: Tag, label: "Etiqueta" },
  client_created: { icon: UserPlus, label: "Cadastro" },
  phone_ambiguous: { icon: PhoneOff, label: "Conferência necessária" },
  deal: { icon: Handshake, label: "Negócio" },
  relationship: { icon: Users, label: "Vínculo" },
  deal_moved: { icon: Handshake, label: "Funil" },
};
const STATUS: Record<string, string> = {
  pending: "Pendente", confirmed: "Confirmado", completed: "Concluído", cancelled: "Cancelado", no_show: "Não compareceu",
  waiting: "Aguardando", notified: "Avisado", scheduled: "Agendado", expired: "Expirado", accepted: "Aceita", declined: "Recusada",
  open: "Aberta", done: "Concluída", won: "Ganho", lost: "Perdido", arrived: "Chegou", in_service: "Em atendimento", awaiting_payment: "Aguardando pagamento",
};
const errorText = (m = "") => /forbidden/.test(m) ? "Sem permissão para ver o histórico." : /client_not_found/.test(m) ? "Cliente não encontrado." : "Não foi possível carregar o histórico.";

/** Linha do tempo unificada (RPC crm_client_timeline, só leitura, validada no banco). */
export function ClientTimeline({ salonId, clients, isOwner = false }: { salonId: string; clients: { id: string; name: string }[]; isOwner?: boolean }) {
  const [client, setClient] = useState("");
  const q = useQuery({
    queryKey: ["crm-timeline", salonId, client], enabled: !!client,
    queryFn: async () => {
      const r = await callRpc<TimelineEvent[]>(supabase, "crm_client_timeline", { p_salon: salonId, p_client: client, p_limit: 100 });
      if (r.error) throw new Error(r.error.message ?? "");
      return r.data ?? [];
    },
  });
  return (
    <div className="space-y-4">
      <div className="max-w-sm space-y-1">
        <Label htmlFor="crm-timeline-client">Cliente</Label>
        <Select value={client} onValueChange={setClient}>
          <SelectTrigger id="crm-timeline-client"><SelectValue placeholder="Escolha o cliente" /></SelectTrigger>
          <SelectContent>{clients.map((c) => <SelectItem key={c.id} value={c.id}>{c.name}</SelectItem>)}</SelectContent>
        </Select>
      </div>
      {client && <ContactPreferences key={`${salonId}-${client}`} salonId={salonId} client={client} />}
      {client && <ClientRelationships salonId={salonId} client={client} clients={clients} isOwner={isOwner} />}
      {client && <DelegationReview salonId={salonId} client={client} clients={clients} isOwner={isOwner} />}
      {client && <CustomFields salonId={salonId} client={client} isOwner={isOwner} />}
      {client && <ClientAssets salonId={salonId} client={client} />}
      {!client ? <p className="text-sm text-muted-foreground">Escolha um cliente para ver tudo o que aconteceu com ele: agendamentos, chegadas, lista de espera, tarefas e etiquetas.</p>
      : q.isLoading ? <div className="space-y-2" role="status" aria-label="Carregando">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-12 rounded-lg" />)}</div>
      : q.isError ? <div className="space-y-2"><p className="text-sm text-destructive">{errorText((q.error as Error).message)}</p>
          <Button size="sm" variant="outline" onClick={() => q.refetch()}>Tentar de novo</Button></div>
      : (q.data ?? []).length === 0 ? <p className="text-sm text-muted-foreground">Nenhum registro para este cliente.</p>
      : (
        <ol className="relative space-y-4 border-l pl-6" data-tour="crm-timeline" aria-label="Linha do tempo do cliente">
          {q.data!.map((e, i) => {
            const k = KIND[e.kind] ?? { icon: ClipboardList, label: e.kind };
            const Icon = k.icon;
            return (
              <li key={`${e.kind}-${e.ref_id}-${i}`} className="relative">
                <span className="absolute -left-[2.15rem] flex h-7 w-7 items-center justify-center rounded-full border bg-background">
                  <Icon className="h-3.5 w-3.5 text-muted-foreground" aria-hidden />
                </span>
                <p className="text-xs text-muted-foreground"><time dateTime={e.occurred_at}>{format(parseISO(e.occurred_at), "dd/MM/yyyy HH:mm")}</time> · {k.label}</p>
                <p className="font-medium">{e.title}</p>
                <div className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
                  {e.detail && <span>{e.detail}</span>}
                  {e.status && STATUS[e.status] && <Badge variant="secondary">{STATUS[e.status]}</Badge>}
                </div>
              </li>
            );
          })}
        </ol>
      )}
    </div>
  );
}
