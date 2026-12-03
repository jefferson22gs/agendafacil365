import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { format, parseISO } from "date-fns";
import { ptBR } from "date-fns/locale";
import { toast } from "sonner";
import { Loader2, Plus, UserPlus, Users, XCircle } from "lucide-react";
import { AdminLayout } from "@/components/layouts/AdminLayout";
import { PageHeader, EmptyState } from "@/components/ui/page-header";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useAuth } from "@/hooks/useAuth";
import { supabase } from "@/integrations/supabase/client";
import { callRpc } from "@/lib/rpcFallback";

interface Session { id: string; session_date: string; start_time: string; capacity: number; enrolled: number; service_name: string; professional_name: string; status: string }
interface Named { id: string; name: string }
interface SeriesForm { professional: string; service: string; first: string; start: string; weeks: number; capacity: number; key: string }

/** Erros do servidor em linguagem do dono (o servidor é a fonte das regras). */
const message = (raw: string | undefined) => {
  const m = raw ?? "";
  if (/series_conflict_appointment/.test(m)) return `Conflito com um agendamento em ${m.split(" ").pop()}. Nenhuma aula foi criada.`;
  if (/series_conflict_block/.test(m)) return `O profissional está bloqueado (férias/folga) em ${m.split(" ").pop()}. Nenhuma aula foi criada.`;
  if (/series_conflict_group/.test(m)) return `Já existe uma turma no mesmo horário em ${m.split(" ").pop()}. Nenhuma aula foi criada.`;
  if (/resource_not_supported_for_groups/.test(m)) return "Este serviço exige sala ou equipamento; turmas com recurso ainda não são suportadas.";
  if (/session_full/.test(m)) return "Turma lotada.";
  if (/session_closed/.test(m)) return "Esta aula foi cancelada.";
  if (/past_date/.test(m)) return "A primeira aula não pode ser no passado.";
  if (/module_disabled/.test(m)) return "O recurso Turmas não está ativo para o seu estabelecimento.";
  if (/forbidden/.test(m)) return "Sem permissão para esta ação.";
  return "Não foi possível concluir. Tente de novo.";
};
const br = (d: string) => format(parseISO(d), "EEE, dd/MM", { locale: ptBR });
const newKey = () => crypto.randomUUID();

export default function GroupSessionsPage() {
  const { user } = useAuth();
  const qc = useQueryClient();
  const [series, setSeries] = useState<SeriesForm | null>(null);
  const [enrollIn, setEnrollIn] = useState<Session | null>(null);
  const [client, setClient] = useState("");

  const salon = useQuery({
    queryKey: ["groups-salon", user?.id], enabled: !!user,
    queryFn: async () => (await supabase.from("salons").select("id").eq("owner_id", user!.id).order("created_at").limit(1).maybeSingle()).data?.id ?? null,
  });
  const salonId = salon.data ?? null;

  const data = useQuery({
    queryKey: ["group-sessions", salonId], enabled: !!salonId,
    queryFn: async () => {
      const [s, p, sv, c] = await Promise.all([
        callRpc<Session[]>(supabase, "list_group_sessions", { p_salon: salonId }),
        supabase.from("professionals").select("id,name").eq("salon_id", salonId!).eq("is_active", true).order("name"),
        supabase.from("services").select("id,name").eq("salon_id", salonId!).eq("is_active", true).order("name"),
        supabase.from("clients").select("id,name").eq("salon_id", salonId!).order("name").limit(500),
      ]);
      if (s.error) throw new Error(s.error.message);
      return { sessions: s.data ?? [], professionals: (p.data ?? []) as Named[], services: (sv.data ?? []) as Named[], clients: (c.data ?? []) as Named[] };
    },
  });
  const refresh = () => qc.invalidateQueries({ queryKey: ["group-sessions", salonId] });

  const create = useMutation({
    mutationFn: async (f: SeriesForm) => {
      const r = await callRpc<string>(supabase, "create_group_series", {
        p_salon: salonId, p_professional: f.professional, p_service: f.service, p_first_date: f.first,
        p_start: f.start, p_weeks: f.weeks, p_capacity: f.capacity, p_key: f.key,
      });
      if (r.error) throw new Error(r.error.message);
    },
    onSuccess: () => { toast.success("Turma criada. Os horários saíram da agenda on-line do profissional."); setSeries(null); void refresh(); },
    onError: (e: Error) => toast.error(message(e.message)),
  });

  const enroll = useMutation({
    mutationFn: async ({ session, clientId }: { session: string; clientId: string }) => {
      const r = await callRpc<boolean>(supabase, "enroll_group_client", { p_salon: salonId, p_session: session, p_client: clientId });
      if (r.error) throw new Error(r.error.message);
      return r.data;
    },
    onSuccess: (added) => { toast.success(added ? "Inscrição feita." : "Esta pessoa já estava inscrita."); setEnrollIn(null); setClient(""); void refresh(); },
    onError: (e: Error) => toast.error(message(e.message)),
  });

  const cancel = useMutation({
    mutationFn: async (session: string) => {
      const r = await callRpc<boolean>(supabase, "cancel_group_session", { p_salon: salonId, p_session: session });
      if (r.error) throw new Error(r.error.message);
    },
    onSuccess: () => { toast.success("Aula cancelada. O horário voltou para a agenda."); void refresh(); },
    onError: (e: Error) => toast.error(message(e.message)),
  });

  const openSeries = () => setSeries({ professional: data.data?.professionals[0]?.id ?? "", service: data.data?.services[0]?.id ?? "",
    first: format(new Date(Date.now() + 86400000), "yyyy-MM-dd"), start: "18:00", weeks: 4, capacity: 8, key: newKey() });
  const valid = !!series && !!series.professional && !!series.service && series.weeks >= 1 && series.weeks <= 52 && series.capacity >= 1 && series.capacity <= 200;

  return (
    <AdminLayout>
      <PageHeader title="Turmas e aulas"
        description="Aulas em grupo com vagas e repetição semanal. Enquanto a turma existe, o horário do profissional não é oferecido para agendamentos individuais."
        actions={salonId && <Button onClick={openSeries} data-tour="groups-new"><Plus className="mr-2 h-4 w-4" aria-hidden />Nova turma</Button>} />

      {data.isLoading || salon.isLoading ? (
        <div className="space-y-3" role="status" aria-label="Carregando">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-20 rounded-xl" />)}</div>
      ) : data.isError ? (
        <EmptyState title="Não foi possível carregar" description={message((data.error as Error)?.message)}
          action={<Button variant="outline" onClick={() => data.refetch()}>Tentar de novo</Button>} />
      ) : !salonId ? (
        <EmptyState title="Cadastre o estabelecimento primeiro" />
      ) : data.data?.sessions.length === 0 ? (
        <EmptyState icon={Users} title="Nenhuma turma agendada" description="Crie uma turma semanal: escolha profissional, aula, horário, quantidade de semanas e vagas."
          action={<Button onClick={openSeries}>Criar turma</Button>} />
      ) : (
        <ul className="space-y-3" data-tour="groups-list">
          {data.data!.sessions.map((s) => {
            const full = s.enrolled >= s.capacity, cancelled = s.status === "cancelled";
            return (
              <li key={s.id}><Card className={cancelled ? "opacity-60" : undefined}><CardContent className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between">
                <div className="min-w-0">
                  <p className="font-medium capitalize">{br(s.session_date)} · {s.start_time.slice(0, 5)} — {s.service_name}</p>
                  <p className="text-sm text-muted-foreground">{s.professional_name} · {s.enrolled}/{s.capacity} vagas ocupadas</p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {cancelled ? <Badge variant="secondary">Cancelada</Badge> : full ? <Badge>Lotada</Badge> : null}
                  {!cancelled && <Button size="sm" variant="outline" disabled={full} onClick={() => setEnrollIn(s)}><UserPlus className="mr-1 h-4 w-4" aria-hidden />Inscrever</Button>}
                  {!cancelled && <Button size="sm" variant="ghost" className="text-destructive" disabled={cancel.isPending}
                    onClick={() => { if (window.confirm("Cancelar esta aula? Os inscritos não são avisados automaticamente.")) cancel.mutate(s.id); }}>
                    <XCircle className="mr-1 h-4 w-4" aria-hidden />Cancelar</Button>}
                </div>
              </CardContent></Card></li>
            );
          })}
        </ul>
      )}

      <Dialog open={!!series} onOpenChange={(o) => !o && setSeries(null)}>
        {series && <DialogContent>
          <DialogHeader>
            <DialogTitle>Nova turma semanal</DialogTitle>
            <DialogDescription>Cria uma aula por semana, no mesmo dia e horário. Se alguma semana tiver conflito, nenhuma é criada.</DialogDescription>
          </DialogHeader>
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-2"><Label htmlFor="g-prof">Profissional</Label>
              <Select value={series.professional} onValueChange={(professional) => setSeries({ ...series, professional })}>
                <SelectTrigger id="g-prof"><SelectValue placeholder="Escolha" /></SelectTrigger>
                <SelectContent>{data.data?.professionals.map((p) => <SelectItem key={p.id} value={p.id}>{p.name}</SelectItem>)}</SelectContent>
              </Select></div>
            <div className="space-y-2"><Label htmlFor="g-serv">Aula</Label>
              <Select value={series.service} onValueChange={(service) => setSeries({ ...series, service })}>
                <SelectTrigger id="g-serv"><SelectValue placeholder="Escolha" /></SelectTrigger>
                <SelectContent>{data.data?.services.map((s) => <SelectItem key={s.id} value={s.id}>{s.name}</SelectItem>)}</SelectContent>
              </Select></div>
            <div className="space-y-2"><Label htmlFor="g-first">Primeira aula</Label>
              <Input id="g-first" type="date" value={series.first} min={format(new Date(), "yyyy-MM-dd")} onChange={(e) => setSeries({ ...series, first: e.target.value })} /></div>
            <div className="space-y-2"><Label htmlFor="g-start">Horário</Label>
              <Input id="g-start" type="time" value={series.start} onChange={(e) => setSeries({ ...series, start: e.target.value })} /></div>
            <div className="space-y-2"><Label htmlFor="g-weeks">Semanas</Label>
              <Input id="g-weeks" type="number" min={1} max={52} value={series.weeks} onChange={(e) => setSeries({ ...series, weeks: Number(e.target.value) })} /></div>
            <div className="space-y-2"><Label htmlFor="g-cap">Vagas por aula</Label>
              <Input id="g-cap" type="number" min={1} max={200} value={series.capacity} onChange={(e) => setSeries({ ...series, capacity: Number(e.target.value) })} /></div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setSeries(null)}>Cancelar</Button>
            <Button disabled={!valid || create.isPending} onClick={() => create.mutate(series)}>
              {create.isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden />}Criar turma
            </Button>
          </DialogFooter>
        </DialogContent>}
      </Dialog>

      <Dialog open={!!enrollIn} onOpenChange={(o) => { if (!o) { setEnrollIn(null); setClient(""); } }}>
        {enrollIn && <DialogContent>
          <DialogHeader>
            <DialogTitle>Inscrever na aula</DialogTitle>
            <DialogDescription>{br(enrollIn.session_date)} · {enrollIn.start_time.slice(0, 5)} — {enrollIn.capacity - enrollIn.enrolled} vaga(s) livre(s).</DialogDescription>
          </DialogHeader>
          <div className="space-y-2"><Label htmlFor="g-client">Cliente</Label>
            <Select value={client} onValueChange={setClient}>
              <SelectTrigger id="g-client"><SelectValue placeholder="Escolha um cliente cadastrado" /></SelectTrigger>
              <SelectContent>{data.data?.clients.map((c) => <SelectItem key={c.id} value={c.id}>{c.name}</SelectItem>)}</SelectContent>
            </Select></div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setEnrollIn(null)}>Cancelar</Button>
            <Button disabled={!client || enroll.isPending} onClick={() => enroll.mutate({ session: enrollIn.id, clientId: client })}>
              {enroll.isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden />}Inscrever
            </Button>
          </DialogFooter>
        </DialogContent>}
      </Dialog>
    </AdminLayout>
  );
}
