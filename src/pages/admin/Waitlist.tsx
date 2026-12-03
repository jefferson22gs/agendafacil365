import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { format, parseISO } from "date-fns";
import { ptBR } from "date-fns/locale";
import { toast } from "sonner";
import { CalendarCheck, Hourglass, Send, X } from "lucide-react";
import { AdminLayout } from "@/components/layouts/AdminLayout";
import { PageHeader, EmptyState } from "@/components/ui/page-header";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
import { RealWaitlistManager } from "@/components/admin/RealWaitlistManager";
import { useAuth } from "@/hooks/useAuth";
import { supabase } from "@/integrations/supabase/client";
import { callRpc } from "@/lib/rpcFallback";

interface Slot { appointment_id: string; date: string; start_time: string; end_time: string; service_name: string | null; professional_name: string | null; pending_offer: boolean; candidates: number }
interface Offer {
  id: string; status: "pending" | "accepted" | "declined" | "expired" | "cancelled"; origin: "manual" | "auto"; date: string; start_time: string; end_time: string;
  expires_at: string; client_name: string | null; client_phone: string | null; service_name: string | null; professional_name: string | null;
}
interface Overview { auto_offer: boolean; waiting: number; open_slots: Slot[]; offers: Offer[] }

const STATUS: Record<Offer["status"], string> = { pending: "Aguardando resposta", accepted: "Aceita", declined: "Recusada", expired: "Expirada", cancelled: "Retirada" };
const day = (d: string) => format(parseISO(d), "EEE, dd/MM", { locale: ptBR });
const errorText = (m = "") =>
  /module_disabled/.test(m) ? "A lista de espera inteligente não está ativa para o seu estabelecimento."
  : /slot_unavailable/.test(m) ? "Esse horário já foi ocupado. A oferta continua aberta: retire-a ou aguarde expirar."
  : /offer_expired/.test(m) ? "O prazo desta oferta acabou."
  : /offer_closed/.test(m) ? "Esta oferta já foi respondida. Atualize a página."
  : /slot_in_past|slot_not_free/.test(m) ? "Esse horário não está mais livre."
  : /forbidden/.test(m) ? "Sem permissão para esta ação." : "Não foi possível concluir. Tente de novo.";

export default function WaitlistPage() {
  const { user } = useAuth();
  const qc = useQueryClient();

  const salon = useQuery({
    queryKey: ["waitlist-salon", user?.id], enabled: !!user,
    queryFn: async () => (await supabase.from("salons").select("id").eq("owner_id", user!.id).order("created_at").limit(1).maybeSingle()).data?.id ?? null,
  });
  const salonId = salon.data ?? null;

  const overview = useQuery({
    queryKey: ["waitlist-overview", salonId], enabled: !!salonId, refetchInterval: 60_000,
    queryFn: async () => {
      const r = await callRpc<Overview>(supabase, "waitlist_overview", { p_salon: salonId });
      if (r.error) throw new Error(r.error.message);
      return r.data!;
    },
  });
  const refresh = () => void qc.invalidateQueries({ queryKey: ["waitlist-overview", salonId] });

  const offer = useMutation({
    mutationFn: async (appointmentId: string) => {
      const r = await callRpc<{ offer_id: string | null; client_name?: string; reason?: string }>(supabase, "offer_waitlist_slot", { p_salon: salonId, p_appointment: appointmentId, p_hours: 2 });
      if (r.error) throw new Error(r.error.message);
      return r.data!;
    },
    onSuccess: (d) => {
      if (d.offer_id) toast.success(d.client_name ? `Vaga oferecida a ${d.client_name}. Avise o cliente: nenhuma mensagem é enviada automaticamente.` : "Já existe uma oferta aberta para essa vaga.");
      else toast.info("Ninguém na lista de espera combina com esse horário.");
      refresh();
    },
    onError: (e: Error) => toast.error(errorText(e.message)),
  });
  const respond = useMutation({
    mutationFn: async ({ id, action }: { id: string; action: "accept" | "decline" | "cancel" }) => {
      const r = await callRpc<{ status: string }>(supabase, "respond_waitlist_offer", { p_salon: salonId, p_offer: id, p_action: action });
      if (r.error) throw new Error(r.error.message);
      return r.data!;
    },
    onSuccess: (d) => { toast.success(d.status === "accepted" ? "Agendamento confirmado." : d.status === "declined" ? "Recusa registrada. A vaga segue para o próximo da fila." : "Oferta retirada."); refresh(); },
    onError: (e: Error) => toast.error(errorText(e.message)),
  });
  const auto = useMutation({
    mutationFn: async (enabled: boolean) => {
      const r = await callRpc<boolean>(supabase, "set_waitlist_auto_offer", { p_salon: salonId, p_enabled: enabled });
      if (r.error) throw new Error(r.error.message);
    },
    onSuccess: refresh,
    onError: (e: Error) => toast.error(errorText(e.message)),
  });

  const data = overview.data;
  const pending = data?.offers.filter((o) => o.status === "pending") ?? [];
  const history = data?.offers.filter((o) => o.status !== "pending") ?? [];

  return (
    <AdminLayout>
      <PageHeader title="Lista de espera"
        description="Quando um horário é cancelado, ofereça a vaga a quem está esperando. O cliente tem um prazo para responder; se recusar ou não responder, a vaga passa para o próximo." />

      {salon.isLoading || overview.isLoading ? (
        <div className="space-y-3" role="status" aria-label="Carregando">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-20 rounded-xl" />)}</div>
      ) : !salonId ? (
        <EmptyState title="Cadastre o estabelecimento primeiro" />
      ) : overview.isError ? (
        <EmptyState title="Não foi possível carregar" description={errorText((overview.error as Error)?.message)}
          action={<Button variant="outline" onClick={() => overview.refetch()}>Tentar de novo</Button>} />
      ) : data && (
        <div className="space-y-6">
          <Card>
            <CardContent className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <Label htmlFor="wl-auto" className="text-base">Oferecer automaticamente ao cancelar</Label>
                <p className="text-sm text-muted-foreground">A oferta fica registrada aqui para a equipe avisar o cliente. Nenhuma mensagem é enviada sozinha.</p>
              </div>
              <Switch id="wl-auto" checked={data.auto_offer} disabled={auto.isPending} onCheckedChange={(v) => auto.mutate(v)} data-tour="waitlist-auto" />
            </CardContent>
          </Card>

          <section aria-labelledby="wl-slots">
            <h2 id="wl-slots" className="mb-3 text-lg font-semibold">Horários liberados <span className="text-sm font-normal text-muted-foreground">· {data.waiting} pessoa(s) na fila</span></h2>
            {data.open_slots.length === 0 ? (
              <p className="text-sm text-muted-foreground">Nenhum horário cancelado nos próximos 30 dias que ainda esteja livre.</p>
            ) : (
              <ul className="grid gap-3 sm:grid-cols-2" data-tour="waitlist-slots">
                {data.open_slots.map((s) => (
                  <li key={s.appointment_id}><Card><CardContent className="flex items-center justify-between gap-3 p-4">
                    <div className="min-w-0">
                      <p className="font-medium capitalize">{day(s.date)} · <span className="tabular-nums">{s.start_time}</span></p>
                      <p className="truncate text-sm text-muted-foreground">{[s.service_name, s.professional_name].filter(Boolean).join(" · ")}</p>
                      <p className="text-sm">{s.candidates} interessado(s) compatível(is)</p>
                    </div>
                    {s.pending_offer ? <Badge variant="secondary">Oferta aberta</Badge> : (
                      <Button size="sm" disabled={offer.isPending || s.candidates === 0} onClick={() => offer.mutate(s.appointment_id)}>
                        <Send className="mr-1 h-4 w-4" aria-hidden />Oferecer vaga
                      </Button>
                    )}
                  </CardContent></Card></li>
                ))}
              </ul>
            )}
          </section>

          <section aria-labelledby="wl-offers">
            <h2 id="wl-offers" className="mb-3 text-lg font-semibold">Ofertas aguardando resposta</h2>
            {pending.length === 0 ? <p className="text-sm text-muted-foreground">Nenhuma oferta aberta.</p> : (
              <ul className="space-y-3" data-tour="waitlist-offers">
                {pending.map((o) => (
                  <li key={o.id}><Card><CardContent className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between">
                    <div className="min-w-0">
                      <p className="font-medium">{o.client_name ?? "Cliente"} {o.client_phone && <span className="text-sm font-normal text-muted-foreground">· {o.client_phone}</span>}</p>
                      <p className="text-sm text-muted-foreground capitalize">{day(o.date)} · {o.start_time}–{o.end_time} · {[o.service_name, o.professional_name].filter(Boolean).join(" · ")}</p>
                      <p className="mt-1 flex items-center gap-1 text-sm"><Hourglass className="h-4 w-4" aria-hidden />Responde até {format(parseISO(o.expires_at), "dd/MM HH:mm")}{o.origin === "auto" && " · automática"}</p>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      <Button size="sm" disabled={respond.isPending} onClick={() => respond.mutate({ id: o.id, action: "accept" })}><CalendarCheck className="mr-1 h-4 w-4" aria-hidden />Aceitou</Button>
                      <Button size="sm" variant="outline" disabled={respond.isPending} onClick={() => respond.mutate({ id: o.id, action: "decline" })}>Recusou</Button>
                      <Button size="sm" variant="ghost" disabled={respond.isPending} onClick={() => respond.mutate({ id: o.id, action: "cancel" })}><X className="mr-1 h-4 w-4" aria-hidden />Retirar</Button>
                    </div>
                  </CardContent></Card></li>
                ))}
              </ul>
            )}
          </section>

          {history.length > 0 && (
            <section aria-labelledby="wl-history">
              <h2 id="wl-history" className="mb-3 text-lg font-semibold">Últimos 7 dias</h2>
              <ul className="divide-y rounded-xl border">
                {history.map((o) => (
                  <li key={o.id} className="flex items-center justify-between gap-3 p-3 text-sm">
                    <span className="min-w-0 truncate">{o.client_name ?? "Cliente"} · <span className="capitalize">{day(o.date)}</span> {o.start_time}</span>
                    <Badge variant={o.status === "accepted" ? "default" : "secondary"}>{STATUS[o.status]}</Badge>
                  </li>
                ))}
              </ul>
            </section>
          )}

          <Card>
            <CardHeader><CardTitle className="text-lg">Quem está esperando</CardTitle></CardHeader>
            <CardContent><RealWaitlistManager salonId={salonId} /></CardContent>
          </Card>
        </div>
      )}
    </AdminLayout>
  );
}
