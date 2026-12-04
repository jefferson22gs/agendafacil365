import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { format, isBefore, parseISO } from "date-fns";
import { toast } from "sonner";
import { CheckCircle2, Circle, Plus, Tag, Trash2, X } from "lucide-react";
import { AdminLayout } from "@/components/layouts/AdminLayout";
import { PageHeader, EmptyState } from "@/components/ui/page-header";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useAuth } from "@/hooks/useAuth";
import { ClientTimeline } from "@/features/crm/ClientTimeline";
import { PipelineBoard } from "@/features/crm/PipelineBoard";
import { CrmImport } from "@/features/crm/import/CrmImport";
import { AssetModuleSettings } from "@/features/crm/AssetModuleSettings";
import { ClientMerge } from "@/features/crm/ClientMerge";
import { Companies } from "@/features/crm/Companies";
import { supabase } from "@/integrations/supabase/client";
import { cn } from "@/lib/utils";

// Tabelas do CRM (20261202001400) ainda fora dos tipos gerados: acesso tipado localmente. A RLS do banco valida tudo.
interface TagRow { id: string; salon_id: string; name: string; color: Color }
interface ClientTag { client_id: string; tag_id: string }
interface TaskRow {
  id: string; salon_id: string; client_id: string | null; title: string; notes: string | null; assigned_to: string | null;
  due_at: string | null; priority: "low" | "normal" | "high"; status: "open" | "done" | "cancelled"; done_at: string | null; created_at: string;
}
type Color = "slate" | "red" | "orange" | "amber" | "green" | "teal" | "blue" | "violet" | "pink";
type Res<T> = PromiseLike<{ data: T | null; error: { message: string } | null }>;
interface Q<T> extends Res<T[]> {
  select(c?: string): Q<T>; eq(k: string, v: unknown): Q<T>; order(k: string, o?: { ascending?: boolean }): Q<T>;
  insert(v: Partial<T>): Q<T>; update(v: Partial<T>): Q<T>; delete(): Q<T>;
}
const table = <T,>(name: string) => (supabase as unknown as { from(t: string): Q<T> }).from(name);
const must = async <T,>(p: Res<T>) => { const r = await p; if (r.error) throw new Error(r.error.message); return r.data as T; };

const COLORS: Record<Color, string> = {
  slate: "bg-slate-100 text-slate-800 dark:bg-slate-800 dark:text-slate-100", red: "bg-red-100 text-red-800 dark:bg-red-950 dark:text-red-200",
  orange: "bg-orange-100 text-orange-800 dark:bg-orange-950 dark:text-orange-200", amber: "bg-amber-100 text-amber-900 dark:bg-amber-950 dark:text-amber-200",
  green: "bg-green-100 text-green-800 dark:bg-green-950 dark:text-green-200", teal: "bg-teal-100 text-teal-800 dark:bg-teal-950 dark:text-teal-200",
  blue: "bg-blue-100 text-blue-800 dark:bg-blue-950 dark:text-blue-200", violet: "bg-violet-100 text-violet-800 dark:bg-violet-950 dark:text-violet-200",
  pink: "bg-pink-100 text-pink-800 dark:bg-pink-950 dark:text-pink-200",
};
const COLOR_LABEL: Record<Color, string> = { slate: "Cinza", red: "Vermelho", orange: "Laranja", amber: "Amarelo", green: "Verde", teal: "Turquesa", blue: "Azul", violet: "Roxo", pink: "Rosa" };
const PRIORITY: Record<TaskRow["priority"], string> = { low: "Baixa", normal: "Normal", high: "Alta" };
const NONE = "none";
const errorText = (m = "") =>
  /row-level security|permission/.test(m) ? "Sem permissão, ou o CRM não está ativo para o seu estabelecimento."
  : /duplicate key/.test(m) ? "Já existe uma etiqueta com esse nome."
  : /invalid_assignee/.test(m) ? "O responsável precisa ser da equipe." : "Não foi possível salvar. Tente de novo.";

export default function CrmPage() {
  const { user, roles } = useAuth();
  const staffSalon = roles.find(r => r.salon_id && (r.role === 'admin' || r.role === 'professional'))?.salon_id;
  const qc = useQueryClient();
  const [newTask, setNewTask] = useState<{ title: string; client: string; assigned: string; due: string; priority: TaskRow["priority"] } | null>(null);
  const [newTag, setNewTag] = useState<{ id?: string; name: string; color: Color } | null>(null);
  const [tagClient, setTagClient] = useState(NONE);
  const [showDone, setShowDone] = useState(false);

  const salon = useQuery({
    queryKey: ["crm-salon", user?.id, staffSalon], enabled: !!user,
    queryFn: async () => {
      const owned = await supabase.from("salons").select("id, owner_id").eq("owner_id", user!.id).order("created_at").limit(1).maybeSingle();
      if (owned.error) throw owned.error;
      if (owned.data || !staffSalon) return owned.data;
      const staff = await supabase.from("salons").select("id, owner_id").eq("id", staffSalon).maybeSingle();
      if (staff.error) throw staff.error;
      return staff.data;
    },
  });
  const salonId = salon.data?.id ?? null;
  const ownerId = salon.data?.owner_id ?? null;

  const data = useQuery({
    queryKey: ["crm", salonId], enabled: !!salonId,
    queryFn: async () => {
      const [tasks, tags, clientTags, clients, pros] = await Promise.all([
        must(table<TaskRow>("crm_tasks").select("*").eq("salon_id", salonId).order("due_at", { ascending: true })),
        must(table<TagRow>("crm_tags").select("*").eq("salon_id", salonId).order("name")),
        must(table<ClientTag>("crm_client_tags").select("client_id, tag_id").eq("salon_id", salonId)),
        must(supabase.from("clients").select("id, name").eq("salon_id", salonId!).order("name")),
        must(supabase.from("professionals").select("user_id, name").eq("salon_id", salonId!).order("name")),
      ]);
      return { tasks, tags, clientTags, clients, pros };
    },
  });
  const refresh = () => void qc.invalidateQueries({ queryKey: ["crm", salonId] });
  const fail = (e: Error) => toast.error(errorText(e.message));

  const people = useMemo(() => {
    const map = new Map<string, string>();
    if (user?.id) map.set(user.id, "Eu");
    if (ownerId) map.set(ownerId, ownerId === user?.id ? "Eu (dono)" : "Dono do estabelecimento");
    for (const p of data.data?.pros ?? []) if (p.user_id && !map.has(p.user_id)) map.set(p.user_id, p.name);
    return map;
  }, [data.data, ownerId, user?.id]);
  const clientName = useMemo(() => new Map((data.data?.clients ?? []).map((c) => [c.id, c.name])), [data.data]);
  const tagById = useMemo(() => new Map((data.data?.tags ?? []).map((t) => [t.id, t])), [data.data]);

  const addTask = useMutation({
    mutationFn: async (t: NonNullable<typeof newTask>) => must(table<TaskRow>("crm_tasks").insert({
      salon_id: salonId!, title: t.title.trim(), client_id: t.client === NONE ? null : t.client, assigned_to: t.assigned === NONE ? null : t.assigned,
      due_at: t.due ? new Date(t.due).toISOString() : null, priority: t.priority, status: "open",
    })),
    onSuccess: () => { toast.success("Tarefa criada."); setNewTask(null); refresh(); }, onError: fail,
  });
  const setStatus = useMutation({
    mutationFn: async ({ id, status }: { id: string; status: TaskRow["status"] }) => must(table<TaskRow>("crm_tasks").update({ status }).eq("id", id)),
    onSuccess: (_d, v) => { toast.success(v.status === "done" ? "Tarefa concluída." : "Tarefa reaberta."); refresh(); }, onError: fail,
  });
  const addTag = useMutation({
    mutationFn: async (t: NonNullable<typeof newTag>) => {
      const fields = { name: t.name.trim(), color: t.color };
      const tags = table<TagRow>("crm_tags");
      return must(t.id ? tags.update(fields).eq("salon_id", salonId).eq("id", t.id) : tags.insert({ ...fields, salon_id: salonId! }));
    },
    onSuccess: (_d, t) => { toast.success(t.id ? "Etiqueta atualizada." : "Etiqueta criada."); setNewTag(null); refresh(); }, onError: fail,
  });
  const removeTag = useMutation({
    mutationFn: async (id: string) => must(table<TagRow>("crm_tags").delete().eq("id", id)),
    onSuccess: () => { toast.success("Etiqueta apagada."); refresh(); }, onError: fail,
  });
  const toggleClientTag = useMutation({
    mutationFn: async ({ client, tag, on }: { client: string; tag: string; on: boolean }) => on
      ? must(table<ClientTag & { salon_id: string }>("crm_client_tags").insert({ salon_id: salonId!, client_id: client, tag_id: tag }))
      : must(table<ClientTag>("crm_client_tags").delete().eq("client_id", client).eq("tag_id", tag)),
    onSuccess: refresh, onError: fail,
  });

  const d = data.data;
  const tasks = (d?.tasks ?? []).filter((t) => (showDone ? t.status === "done" : t.status === "open"));
  const openCount = (d?.tasks ?? []).filter((t) => t.status === "open").length;
  const late = (t: TaskRow) => t.status === "open" && !!t.due_at && isBefore(parseISO(t.due_at), new Date());
  const tagsOf = (client: string) => (d?.clientTags ?? []).filter((x) => x.client_id === client).map((x) => tagById.get(x.tag_id)).filter(Boolean) as TagRow[];
  const isOwner = !!user && user.id === ownerId;

  return (
    <AdminLayout>
      <PageHeader title="CRM" description="Tarefas de acompanhamento com responsável e prazo, e etiquetas para organizar os clientes." />
      {salon.isLoading || data.isLoading ? (
        <div className="space-y-3" role="status" aria-label="Carregando">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-16 rounded-xl" />)}</div>
      ) : !salonId ? (
        <EmptyState title="Cadastre o estabelecimento primeiro" />
      ) : data.isError ? (
        <EmptyState title="Não foi possível carregar" description={errorText((data.error as Error)?.message)}
          action={<Button variant="outline" onClick={() => data.refetch()}>Tentar de novo</Button>} />
      ) : d && (
        <Tabs defaultValue="tarefas" className="space-y-4">
          <TabsList>
            <TabsTrigger value="tarefas">Tarefas{openCount > 0 && <Badge variant="secondary" className="ml-2">{openCount}</Badge>}</TabsTrigger>
            <TabsTrigger value="funil">Funil</TabsTrigger>
            <TabsTrigger value="etiquetas">Etiquetas</TabsTrigger>
            <TabsTrigger value="empresas">Empresas</TabsTrigger>
            <TabsTrigger value="historico">Histórico</TabsTrigger>
            {isOwner && <TabsTrigger value="importar">Importar</TabsTrigger>}
            {isOwner && <TabsTrigger value="duplicados">Duplicados</TabsTrigger>}
          </TabsList>

          <TabsContent value="tarefas" className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex gap-2" role="group" aria-label="Filtrar tarefas">
                <Button size="sm" variant={showDone ? "outline" : "default"} aria-pressed={!showDone} onClick={() => setShowDone(false)}>Abertas</Button>
                <Button size="sm" variant={showDone ? "default" : "outline"} aria-pressed={showDone} onClick={() => setShowDone(true)}>Concluídas</Button>
              </div>
              <Button onClick={() => setNewTask({ title: "", client: NONE, assigned: user?.id ?? NONE, due: "", priority: "normal" })}>
                <Plus className="mr-1 h-4 w-4" aria-hidden />Nova tarefa
              </Button>
            </div>
            {tasks.length === 0 ? (
              <EmptyState title={showDone ? "Nenhuma tarefa concluída" : "Nenhuma tarefa aberta"}
                description={showDone ? undefined : "Crie tarefas como ligar para um cliente, enviar orçamento ou confirmar retorno."} />
            ) : (
              <ul className="space-y-2" data-tour="crm-tasks">
                {tasks.map((t) => (
                  <li key={t.id}><Card className={cn(late(t) && "border-destructive/60")}><CardContent className="flex items-start gap-3 p-4">
                    <button type="button" className="mt-0.5 rounded-full text-muted-foreground hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                      aria-label={t.status === "done" ? `Reabrir: ${t.title}` : `Concluir: ${t.title}`} disabled={setStatus.isPending}
                      onClick={() => setStatus.mutate({ id: t.id, status: t.status === "done" ? "open" : "done" })}>
                      {t.status === "done" ? <CheckCircle2 className="h-5 w-5 text-primary" aria-hidden /> : <Circle className="h-5 w-5" aria-hidden />}
                    </button>
                    <div className="min-w-0 flex-1">
                      <p className={cn("font-medium", t.status === "done" && "line-through text-muted-foreground")}>{t.title}</p>
                      <p className="flex flex-wrap gap-x-3 text-sm text-muted-foreground">
                        {t.client_id && <span>{clientName.get(t.client_id) ?? "Cliente"}</span>}
                        {t.assigned_to && <span>Responsável: {people.get(t.assigned_to) ?? "Equipe"}</span>}
                        {t.due_at && <span className={cn(late(t) && "font-medium text-destructive")}>{late(t) ? "Atrasada · " : "Prazo "}{format(parseISO(t.due_at), "dd/MM HH:mm")}</span>}
                      </p>
                    </div>
                    {t.priority !== "normal" && <Badge variant={t.priority === "high" ? "destructive" : "secondary"}>{PRIORITY[t.priority]}</Badge>}
                  </CardContent></Card></li>
                ))}
              </ul>
            )}
          </TabsContent>

          <TabsContent value="etiquetas" className="space-y-6">
            <section aria-labelledby="crm-tags-title" className="space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h2 id="crm-tags-title" className="text-lg font-semibold">Etiquetas</h2>
                {isOwner && <Button size="sm" onClick={() => setNewTag({ name: "", color: "blue" })}><Plus className="mr-1 h-4 w-4" aria-hidden />Nova etiqueta</Button>}
              </div>
              {d.tags.length === 0 ? <p className="text-sm text-muted-foreground">Nenhuma etiqueta. Exemplos: VIP, Indicação, Retorno pendente.</p> : (
                <ul className="flex flex-wrap gap-2" data-tour="crm-tags">
                  {d.tags.map((t) => (
                    <li key={t.id} className={cn("inline-flex items-center gap-1 rounded-full px-3 py-1 text-sm font-medium", COLORS[t.color])}>
                      <Tag className="h-3.5 w-3.5" aria-hidden />{t.name}
                      <span className="text-xs opacity-70">· {(d.clientTags ?? []).filter((x) => x.tag_id === t.id).length}</span>
                      {isOwner && <button type="button" className="ml-1 underline" aria-label={`Editar etiqueta ${t.name}`} onClick={() => setNewTag(t)}>Editar</button>}
                      {isOwner && <button type="button" className="ml-1 rounded-full p-0.5 hover:bg-black/10" aria-label={`Apagar etiqueta ${t.name}`}
                        disabled={removeTag.isPending} onClick={() => removeTag.mutate(t.id)}><Trash2 className="h-3.5 w-3.5" aria-hidden /></button>}
                    </li>
                  ))}
                </ul>
              )}
            </section>

            {d.tags.length > 0 && (
              <section aria-labelledby="crm-apply-title" className="space-y-3">
                <h2 id="crm-apply-title" className="text-lg font-semibold">Etiquetar cliente</h2>
                <div className="max-w-sm space-y-1">
                  <Label htmlFor="crm-client">Cliente</Label>
                  <Select value={tagClient} onValueChange={setTagClient}>
                    <SelectTrigger id="crm-client"><SelectValue placeholder="Escolha o cliente" /></SelectTrigger>
                    <SelectContent>{d.clients.map((c) => <SelectItem key={c.id} value={c.id}>{c.name}</SelectItem>)}</SelectContent>
                  </Select>
                </div>
                {tagClient !== NONE && (
                  <div className="flex flex-wrap gap-2" role="group" aria-label="Etiquetas do cliente">
                    {d.tags.map((t) => {
                      const on = tagsOf(tagClient).some((x) => x.id === t.id);
                      return (
                        <Button key={t.id} size="sm" variant={on ? "default" : "outline"} aria-pressed={on} disabled={toggleClientTag.isPending}
                          onClick={() => toggleClientTag.mutate({ client: tagClient, tag: t.id, on: !on })}>
                          {on ? <X className="mr-1 h-3.5 w-3.5" aria-hidden /> : <Plus className="mr-1 h-3.5 w-3.5" aria-hidden />}{t.name}
                        </Button>
                      );
                    })}
                  </div>
                )}
              </section>
            )}
          </TabsContent>

          <TabsContent value="funil">
            <PipelineBoard salonId={salonId} isOwner={isOwner} clients={d.clients} people={people} meId={user?.id} />
          </TabsContent>

          {isOwner && <TabsContent value="importar">
            <div className="space-y-6">
              <CrmImport salonId={salonId} isOwner={isOwner} />
              <AssetModuleSettings salonId={salonId} />
            </div>
          </TabsContent>}

          {isOwner && <TabsContent value="duplicados">
            <ClientMerge salonId={salonId} isOwner={isOwner} />
          </TabsContent>}

          <TabsContent value="empresas">
            <Companies salonId={salonId} clients={d.clients} />
          </TabsContent>

          <TabsContent value="historico">
            <ClientTimeline salonId={salonId} clients={d.clients} isOwner={isOwner} />
          </TabsContent>
        </Tabs>
      )}

      <Dialog open={!!newTask} onOpenChange={(o) => !o && setNewTask(null)}>
        {newTask && <DialogContent>
          <DialogHeader><DialogTitle>Nova tarefa</DialogTitle><DialogDescription>Algo que alguém da equipe precisa fazer, com prazo opcional.</DialogDescription></DialogHeader>
          <div className="space-y-3">
            <div className="space-y-1"><Label htmlFor="t-title">O que fazer</Label>
              <Input id="t-title" maxLength={160} value={newTask.title} placeholder="Ex.: Ligar para confirmar o orçamento" onChange={(e) => setNewTask({ ...newTask, title: e.target.value })} /></div>
            <div className="space-y-1"><Label htmlFor="t-client">Cliente (opcional)</Label>
              <Select value={newTask.client} onValueChange={(v) => setNewTask({ ...newTask, client: v })}>
                <SelectTrigger id="t-client"><SelectValue /></SelectTrigger>
                <SelectContent><SelectItem value={NONE}>Nenhum</SelectItem>{d?.clients.map((c) => <SelectItem key={c.id} value={c.id}>{c.name}</SelectItem>)}</SelectContent>
              </Select></div>
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1"><Label htmlFor="t-assigned">Responsável</Label>
                <Select value={newTask.assigned} onValueChange={(v) => setNewTask({ ...newTask, assigned: v })}>
                  <SelectTrigger id="t-assigned"><SelectValue /></SelectTrigger>
                  <SelectContent><SelectItem value={NONE}>Ninguém</SelectItem>{[...people].map(([id, n]) => <SelectItem key={id} value={id}>{n}</SelectItem>)}</SelectContent>
                </Select></div>
              <div className="space-y-1"><Label htmlFor="t-priority">Prioridade</Label>
                <Select value={newTask.priority} onValueChange={(v) => setNewTask({ ...newTask, priority: v as TaskRow["priority"] })}>
                  <SelectTrigger id="t-priority"><SelectValue /></SelectTrigger>
                  <SelectContent>{(Object.keys(PRIORITY) as TaskRow["priority"][]).map((p) => <SelectItem key={p} value={p}>{PRIORITY[p]}</SelectItem>)}</SelectContent>
                </Select></div>
            </div>
            <div className="space-y-1"><Label htmlFor="t-due">Prazo (opcional)</Label>
              <Input id="t-due" type="datetime-local" value={newTask.due} onChange={(e) => setNewTask({ ...newTask, due: e.target.value })} /></div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setNewTask(null)}>Cancelar</Button>
            <Button disabled={!newTask.title.trim() || addTask.isPending} onClick={() => addTask.mutate(newTask)}>Criar tarefa</Button>
          </DialogFooter>
        </DialogContent>}
      </Dialog>

      <Dialog open={!!newTag} onOpenChange={(o) => !o && setNewTag(null)}>
        {newTag && <DialogContent>
          <DialogHeader><DialogTitle>{newTag.id ? "Editar etiqueta" : "Nova etiqueta"}</DialogTitle><DialogDescription>Use para agrupar clientes. A equipe aplica; só você cria e apaga.</DialogDescription></DialogHeader>
          <div className="space-y-3">
            <div className="space-y-1"><Label htmlFor="g-name">Nome</Label>
              <Input id="g-name" maxLength={40} value={newTag.name} placeholder="Ex.: VIP" onChange={(e) => setNewTag({ ...newTag, name: e.target.value })} /></div>
            <div className="space-y-1"><Label htmlFor="g-color">Cor</Label>
              <Select value={newTag.color} onValueChange={(v) => setNewTag({ ...newTag, color: v as Color })}>
                <SelectTrigger id="g-color"><SelectValue /></SelectTrigger>
                <SelectContent>{(Object.keys(COLORS) as Color[]).map((c) => <SelectItem key={c} value={c}>{COLOR_LABEL[c]}</SelectItem>)}</SelectContent>
              </Select></div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setNewTag(null)}>Cancelar</Button>
            <Button disabled={!newTag.name.trim() || addTag.isPending} onClick={() => addTag.mutate(newTag)}>{newTag.id ? "Salvar alterações" : "Criar etiqueta"}</Button>
          </DialogFooter>
        </DialogContent>}
      </Dialog>
    </AdminLayout>
  );
}
