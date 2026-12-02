import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { format, parseISO } from "date-fns";
import { ptBR } from "date-fns/locale";
import { toast } from "sonner";
import { CalendarOff, Loader2, Plus, Trash2 } from "lucide-react";
import { AdminLayout } from "@/components/layouts/AdminLayout";
import { PageHeader, EmptyState } from "@/components/ui/page-header";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Skeleton } from "@/components/ui/skeleton";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useAuth } from "@/hooks/useAuth";
import { supabase } from "@/integrations/supabase/client";

// Tabela nova (20261202000900) fora dos tipos gerados.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const db = supabase as any;

const KINDS = [
  { value: "feriado", label: "Feriado" }, { value: "ferias", label: "Férias" }, { value: "ausencia", label: "Ausência" },
  { value: "folga", label: "Folga" }, { value: "manutencao", label: "Manutenção" }, { value: "bloqueio", label: "Bloqueio" },
] as const;
const kindLabel = (k: string) => KINDS.find((x) => x.value === k)?.label ?? k;
const ALL = "all";

interface Block { id: string; kind: string; reason: string | null; start_date: string; end_date: string; start_time: string | null; end_time: string | null; professional_id: string | null; resource_id: string | null }
interface Named { id: string; name: string }
interface Form { kind: string; target: string; reason: string; start_date: string; end_date: string; allDay: boolean; start_time: string; end_time: string }

const today = () => format(new Date(), "yyyy-MM-dd");
const emptyForm = (): Form => ({ kind: "ferias", target: ALL, reason: "", start_date: today(), end_date: today(), allDay: true, start_time: "12:00", end_time: "13:00" });
const br = (d: string) => format(parseISO(d), "dd/MM/yyyy", { locale: ptBR });

export default function ScheduleBlocksPage() {
  const { user } = useAuth();
  const qc = useQueryClient();
  const [form, setForm] = useState<Form | null>(null);

  const salon = useQuery({
    queryKey: ["blocks-salon", user?.id], enabled: !!user,
    queryFn: async () => (await supabase.from("salons").select("id").eq("owner_id", user!.id).order("created_at").limit(1).maybeSingle()).data?.id ?? null,
  });
  const salonId = salon.data ?? null;

  const data = useQuery({
    queryKey: ["schedule-blocks", salonId], enabled: !!salonId,
    queryFn: async () => {
      const [b, p, r] = await Promise.all([
        db.from("schedule_blocks").select("*").eq("salon_id", salonId).gte("end_date", today()).order("start_date"),
        supabase.from("professionals").select("id,name").eq("salon_id", salonId!).order("name"),
        db.from("resources").select("id,name").eq("salon_id", salonId).order("name"),
      ]);
      if (b.error || p.error) throw b.error ?? p.error;
      // Sem a migration de recursos, a lista de recursos só fica vazia.
      return { blocks: (b.data ?? []) as Block[], professionals: (p.data ?? []) as Named[], resources: (r.error ? [] : r.data ?? []) as Named[] };
    },
  });

  const targetName = (b: Block) =>
    b.professional_id ? data.data?.professionals.find((p) => p.id === b.professional_id)?.name ?? "Profissional"
    : b.resource_id ? data.data?.resources.find((r) => r.id === b.resource_id)?.name ?? "Recurso" : "Todo o estabelecimento";

  const save = useMutation({
    mutationFn: async (f: Form) => {
      const [type, id] = f.target === ALL ? [null, null] : f.target.split(":");
      const res = await db.from("schedule_blocks").insert({
        salon_id: salonId, kind: f.kind, reason: f.reason.trim() || null, start_date: f.start_date, end_date: f.end_date,
        start_time: f.allDay ? null : f.start_time, end_time: f.allDay ? null : f.end_time,
        professional_id: type === "p" ? id : null, resource_id: type === "r" ? id : null, created_by: user?.id ?? null,
      });
      if (res.error) throw res.error;
    },
    onSuccess: () => { toast.success("Bloqueio criado. Os horários afetados saíram da agenda on-line."); setForm(null); void qc.invalidateQueries({ queryKey: ["schedule-blocks", salonId] }); },
    onError: () => toast.error("Não foi possível salvar o bloqueio. Confira as datas e os horários."),
  });

  const remove = useMutation({
    mutationFn: async (id: string) => { const r = await db.from("schedule_blocks").delete().eq("id", id); if (r.error) throw r.error; },
    onSuccess: () => { toast.success("Bloqueio removido."); void qc.invalidateQueries({ queryKey: ["schedule-blocks", salonId] }); },
    onError: () => toast.error("Não foi possível remover. Tente de novo."),
  });

  const valid = !!form && form.end_date >= form.start_date && (form.allDay || form.end_time > form.start_time);

  return (
    <AdminLayout>
      <PageHeader title="Bloqueios e férias"
        description="Feriados, férias, folgas e manutenções. Os horários bloqueados somem do link de agendamento e do WhatsApp. Agendamentos já marcados não são cancelados automaticamente."
        actions={salonId && <Button onClick={() => setForm(emptyForm())} data-tour="blocks-new"><Plus className="mr-2 h-4 w-4" aria-hidden />Novo bloqueio</Button>} />

      {data.isLoading || salon.isLoading ? (
        <div className="space-y-3" role="status" aria-label="Carregando">{[0, 1].map((i) => <Skeleton key={i} className="h-20 rounded-xl" />)}</div>
      ) : data.isError ? (
        <EmptyState title="Não foi possível carregar" description="Verifique a conexão e tente de novo." action={<Button variant="outline" onClick={() => data.refetch()}>Tentar de novo</Button>} />
      ) : !salonId ? (
        <EmptyState title="Cadastre o estabelecimento primeiro" />
      ) : data.data?.blocks.length === 0 ? (
        <EmptyState icon={CalendarOff} title="Nenhum bloqueio futuro" description="Cadastre feriados e férias para a agenda on-line não oferecer esses dias."
          action={<Button onClick={() => setForm(emptyForm())}>Cadastrar bloqueio</Button>} />
      ) : (
        <ul className="space-y-3" data-tour="blocks-list">
          {data.data!.blocks.map((b) => (
            <li key={b.id}><Card><CardContent className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between">
              <div className="min-w-0">
                <p className="flex flex-wrap items-center gap-2 font-medium"><Badge variant="secondary">{kindLabel(b.kind)}</Badge>{targetName(b)}</p>
                <p className="mt-1 text-sm text-muted-foreground">
                  {b.start_date === b.end_date ? br(b.start_date) : `${br(b.start_date)} a ${br(b.end_date)}`}
                  {b.start_time ? ` · ${b.start_time.slice(0, 5)}–${b.end_time?.slice(0, 5)}` : " · dia inteiro"}
                  {b.reason ? ` · ${b.reason}` : ""}
                </p>
              </div>
              <Button size="sm" variant="ghost" className="self-start text-destructive" disabled={remove.isPending}
                onClick={() => { if (window.confirm("Remover este bloqueio? Os horários voltam a aparecer na agenda on-line.")) remove.mutate(b.id); }}>
                <Trash2 className="mr-1 h-4 w-4" aria-hidden />Remover
              </Button>
            </CardContent></Card></li>
          ))}
        </ul>
      )}

      <Dialog open={!!form} onOpenChange={(o) => !o && setForm(null)}>
        {form && <DialogContent className="max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Novo bloqueio</DialogTitle>
            <DialogDescription>Escolha quem fica indisponível e o período.</DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-2"><Label htmlFor="blk-kind">Tipo</Label>
                <Select value={form.kind} onValueChange={(kind) => setForm({ ...form, kind })}>
                  <SelectTrigger id="blk-kind"><SelectValue /></SelectTrigger>
                  <SelectContent>{KINDS.map((k) => <SelectItem key={k.value} value={k.value}>{k.label}</SelectItem>)}</SelectContent>
                </Select></div>
              <div className="space-y-2"><Label htmlFor="blk-target">Para</Label>
                <Select value={form.target} onValueChange={(target) => setForm({ ...form, target })}>
                  <SelectTrigger id="blk-target"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value={ALL}>Todo o estabelecimento</SelectItem>
                    {data.data?.professionals.map((p) => <SelectItem key={p.id} value={`p:${p.id}`}>{p.name}</SelectItem>)}
                    {data.data?.resources.map((r) => <SelectItem key={r.id} value={`r:${r.id}`}>{r.name} (recurso)</SelectItem>)}
                  </SelectContent>
                </Select></div>
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-2"><Label htmlFor="blk-from">De</Label>
                <Input id="blk-from" type="date" value={form.start_date} min={today()} onChange={(e) => setForm({ ...form, start_date: e.target.value, end_date: e.target.value > form.end_date ? e.target.value : form.end_date })} /></div>
              <div className="space-y-2"><Label htmlFor="blk-to">Até</Label>
                <Input id="blk-to" type="date" value={form.end_date} min={form.start_date} onChange={(e) => setForm({ ...form, end_date: e.target.value })} /></div>
            </div>
            <div className="flex items-center justify-between"><Label htmlFor="blk-allday">Dia inteiro</Label>
              <Switch id="blk-allday" checked={form.allDay} onCheckedChange={(allDay) => setForm({ ...form, allDay })} /></div>
            {!form.allDay && <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-2"><Label htmlFor="blk-start">Das</Label>
                <Input id="blk-start" type="time" value={form.start_time} onChange={(e) => setForm({ ...form, start_time: e.target.value })} /></div>
              <div className="space-y-2"><Label htmlFor="blk-end">Às</Label>
                <Input id="blk-end" type="time" value={form.end_time} onChange={(e) => setForm({ ...form, end_time: e.target.value })} /></div>
            </div>}
            <div className="space-y-2"><Label htmlFor="blk-reason">Motivo (opcional, uso interno)</Label>
              <Input id="blk-reason" maxLength={200} value={form.reason} onChange={(e) => setForm({ ...form, reason: e.target.value })} /></div>
            {!valid && <p role="alert" className="text-sm text-destructive">Confira o período: a data final e o horário final precisam ser depois do início.</p>}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setForm(null)}>Cancelar</Button>
            <Button disabled={!valid || save.isPending} onClick={() => save.mutate(form)}>
              {save.isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden />}Salvar
            </Button>
          </DialogFooter>
        </DialogContent>}
      </Dialog>
    </AdminLayout>
  );
}
