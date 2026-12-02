import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Boxes, Edit2, Loader2, Plus, Trash2 } from "lucide-react";
import { AdminLayout } from "@/components/layouts/AdminLayout";
import { PageHeader, EmptyState } from "@/components/ui/page-header";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Checkbox } from "@/components/ui/checkbox";
import { Skeleton } from "@/components/ui/skeleton";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useAuth } from "@/hooks/useAuth";
import { supabase } from "@/integrations/supabase/client";

// Tabelas novas (20261202000700) ainda fora dos tipos gerados: cliente sem tipagem só nesta tela.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const db = supabase as any;

const KINDS = [
  { value: "sala", label: "Sala" }, { value: "cadeira", label: "Cadeira" }, { value: "box", label: "Box" },
  { value: "maca", label: "Maca" }, { value: "equipamento", label: "Equipamento" }, { value: "espaco", label: "Espaço" }, { value: "outro", label: "Outro" },
] as const;
const kindLabel = (k: string) => KINDS.find((x) => x.value === k)?.label ?? k;

interface Resource { id: string; name: string; kind: string; capacity: number; buffer_minutes: number; is_active: boolean }
interface Service { id: string; name: string }
interface Form { id?: string; name: string; kind: string; capacity: number; buffer_minutes: number; is_active: boolean; services: string[] }
const EMPTY: Form = { name: "", kind: "sala", capacity: 1, buffer_minutes: 0, is_active: true, services: [] };

const errorText = (e: { message?: string } | null) =>
  /row-level security/.test(e?.message ?? "") ? "Ative o recurso Salas e equipamentos para cadastrar."
  : /duplicate key|unique/i.test(e?.message ?? "") ? "Já existe um recurso com esse nome."
  : "Não foi possível salvar. Tente de novo.";

export default function ResourcesPage() {
  const { user } = useAuth();
  const qc = useQueryClient();
  const [form, setForm] = useState<Form | null>(null);

  const salon = useQuery({
    queryKey: ["resources-salon", user?.id], enabled: !!user,
    queryFn: async () => (await supabase.from("salons").select("id").eq("owner_id", user!.id).order("created_at").limit(1).maybeSingle()).data?.id ?? null,
  });
  const salonId = salon.data ?? null;

  const data = useQuery({
    queryKey: ["resources", salonId], enabled: !!salonId,
    queryFn: async () => {
      const [r, s, links] = await Promise.all([
        db.from("resources").select("id,name,kind,capacity,buffer_minutes,is_active").eq("salon_id", salonId).order("name"),
        supabase.from("services").select("id,name").eq("salon_id", salonId!).order("name"),
        db.from("service_resources").select("service_id,resource_id").eq("salon_id", salonId),
      ]);
      if (r.error || s.error || links.error) throw r.error ?? s.error ?? links.error;
      return { resources: (r.data ?? []) as Resource[], services: (s.data ?? []) as Service[], links: (links.data ?? []) as { service_id: string; resource_id: string }[] };
    },
  });

  const save = useMutation({
    mutationFn: async (f: Form) => {
      const row = { salon_id: salonId, name: f.name.trim(), kind: f.kind, capacity: f.capacity, buffer_minutes: f.buffer_minutes, is_active: f.is_active };
      const res = f.id ? await db.from("resources").update(row).eq("id", f.id).select("id").single() : await db.from("resources").insert(row).select("id").single();
      if (res.error) throw res.error;
      const id = res.data.id as string;
      const del = await db.from("service_resources").delete().eq("resource_id", id);
      if (del.error) throw del.error;
      if (f.services.length) {
        const ins = await db.from("service_resources").insert(f.services.map((service_id) => ({ service_id, resource_id: id, salon_id: salonId })));
        if (ins.error) throw ins.error;
      }
    },
    onSuccess: () => { toast.success("Recurso salvo."); setForm(null); void qc.invalidateQueries({ queryKey: ["resources", salonId] }); },
    onError: (e: { message?: string }) => toast.error(errorText(e)),
  });

  const remove = useMutation({
    mutationFn: async (id: string) => { const r = await db.from("resources").delete().eq("id", id); if (r.error) throw r.error; },
    onSuccess: () => { toast.success("Recurso removido."); void qc.invalidateQueries({ queryKey: ["resources", salonId] }); },
    onError: (e: { message?: string }) => toast.error(errorText(e)),
  });

  const edit = (r: Resource) => setForm({ ...r, services: (data.data?.links ?? []).filter((l) => l.resource_id === r.id).map((l) => l.service_id) });
  const valid = !!form && form.name.trim().length >= 2 && form.capacity >= 1 && form.capacity <= 500 && form.buffer_minutes >= 0 && form.buffer_minutes <= 240;

  return (
    <AdminLayout>
      <PageHeader title="Salas e equipamentos"
        description="Cadastre o que é compartilhado entre a equipe. Um serviço vinculado só é oferecido quando há um recurso livre, contando o tempo de higienização."
        actions={salonId && <Button onClick={() => setForm(EMPTY)} data-tour="resources-new"><Plus className="mr-2 h-4 w-4" aria-hidden />Novo recurso</Button>} />

      {data.isLoading || salon.isLoading ? (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3" role="status" aria-label="Carregando">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-28 rounded-xl" />)}</div>
      ) : data.isError ? (
        <EmptyState title="Não foi possível carregar" description="Verifique a conexão e tente de novo." action={<Button variant="outline" onClick={() => data.refetch()}>Tentar de novo</Button>} />
      ) : !salonId ? (
        <EmptyState title="Cadastre o estabelecimento primeiro" description="Os recursos pertencem ao estabelecimento." />
      ) : data.data?.resources.length === 0 ? (
        <EmptyState icon={Boxes} title="Nenhum recurso cadastrado" description="Sem recursos, a agenda funciona como hoje: só a disponibilidade do profissional conta."
          action={<Button onClick={() => setForm(EMPTY)}>Cadastrar o primeiro</Button>} />
      ) : (
        <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3" data-tour="resources-list">
          {data.data!.resources.map((r) => {
            const used = data.data!.links.filter((l) => l.resource_id === r.id).length;
            return (
              <li key={r.id}><Card><CardContent className="space-y-3 p-4">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="truncate font-medium">{r.name}</p>
                    <p className="text-sm text-muted-foreground">{kindLabel(r.kind)} · {r.capacity} {r.capacity === 1 ? "lugar" : "lugares"}{r.buffer_minutes ? ` · ${r.buffer_minutes} min de higienização` : ""}</p>
                  </div>
                  {!r.is_active && <Badge variant="secondary">Inativo</Badge>}
                </div>
                <p className="text-sm text-muted-foreground">{used ? `${used} serviço(s) usam este recurso` : "Nenhum serviço vinculado"}</p>
                <div className="flex gap-2">
                  <Button size="sm" variant="outline" onClick={() => edit(r)}><Edit2 className="mr-1 h-4 w-4" aria-hidden />Editar</Button>
                  <Button size="sm" variant="ghost" className="text-destructive" disabled={remove.isPending}
                    onClick={() => { if (window.confirm(`Remover "${r.name}"? Agendamentos futuros deixam de reservar este recurso.`)) remove.mutate(r.id); }}>
                    <Trash2 className="mr-1 h-4 w-4" aria-hidden />Remover
                  </Button>
                </div>
              </CardContent></Card></li>
            );
          })}
        </ul>
      )}

      <Dialog open={!!form} onOpenChange={(o) => !o && setForm(null)}>
        {form && <DialogContent className="max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{form.id ? "Editar recurso" : "Novo recurso"}</DialogTitle>
            <DialogDescription>Ex.: Sala 1, Cadeira 2, Box de lavagem, Máquina de laser.</DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <div className="space-y-2"><Label htmlFor="res-name">Nome</Label>
              <Input id="res-name" value={form.name} maxLength={80} onChange={(e) => setForm({ ...form, name: e.target.value })} /></div>
            <div className="grid gap-4 sm:grid-cols-3">
              <div className="space-y-2"><Label htmlFor="res-kind">Tipo</Label>
                <Select value={form.kind} onValueChange={(kind) => setForm({ ...form, kind })}>
                  <SelectTrigger id="res-kind"><SelectValue /></SelectTrigger>
                  <SelectContent>{KINDS.map((k) => <SelectItem key={k.value} value={k.value}>{k.label}</SelectItem>)}</SelectContent>
                </Select></div>
              <div className="space-y-2"><Label htmlFor="res-cap">Lugares ao mesmo tempo</Label>
                <Input id="res-cap" type="number" min={1} max={500} value={form.capacity} onChange={(e) => setForm({ ...form, capacity: Number(e.target.value) })} /></div>
              <div className="space-y-2"><Label htmlFor="res-buf">Higienização (min)</Label>
                <Input id="res-buf" type="number" min={0} max={240} value={form.buffer_minutes} onChange={(e) => setForm({ ...form, buffer_minutes: Number(e.target.value) })} /></div>
            </div>
            <div className="flex items-center justify-between"><Label htmlFor="res-active">Disponível para agendamento</Label>
              <Switch id="res-active" checked={form.is_active} onCheckedChange={(is_active) => setForm({ ...form, is_active })} /></div>
            <fieldset className="space-y-2">
              <legend className="text-sm font-medium">Serviços que precisam deste recurso</legend>
              {data.data?.services.length === 0 && <p className="text-sm text-muted-foreground">Cadastre serviços para vincular.</p>}
              <div className="grid max-h-48 gap-2 overflow-y-auto sm:grid-cols-2">
                {data.data?.services.map((s) => (
                  <label key={s.id} className="flex items-center gap-2 text-sm">
                    <Checkbox checked={form.services.includes(s.id)}
                      onCheckedChange={(v) => setForm({ ...form, services: v ? [...form.services, s.id] : form.services.filter((x) => x !== s.id) })} />
                    {s.name}
                  </label>
                ))}
              </div>
            </fieldset>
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
