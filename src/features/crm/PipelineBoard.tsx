import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Plus, Trophy, XCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { supabase } from "@/integrations/supabase/client";
import { callRpc } from "@/lib/rpcFallback";
import { cn } from "@/lib/utils";

// Tabelas do funil (20261202001600) fora dos tipos gerados: acesso tipado localmente. A RLS e os gatilhos do banco validam tudo.
export interface Stage { id: string; salon_id: string; name: string; position: number; color: string; kind: "open" | "won" | "lost" }
export interface Deal {
  id: string; salon_id: string; stage_id: string; client_id: string | null; title: string; value: number | null;
  assigned_to: string | null; source: string | null; lost_reason: string | null; closed_at: string | null; created_at: string;
}
type Res<T> = PromiseLike<{ data: T | null; error: { message: string } | null }>;
interface Q<T> extends Res<T[]> {
  select(c?: string): Q<T>; eq(k: string, v: unknown): Q<T>; order(k: string, o?: { ascending?: boolean }): Q<T>;
  insert(v: Partial<T>): Q<T>; update(v: Partial<T>): Q<T>; delete(): Q<T>;
}
const table = <T,>(name: string) => (supabase as unknown as { from(t: string): Q<T> }).from(name);
const must = async <T,>(p: Res<T>) => { const r = await p; if (r.error) throw new Error(r.error.message); return r.data as T; };
const brl = (v: number | null) => (v == null ? null : v.toLocaleString("pt-BR", { style: "currency", currency: "BRL" }));
const TOP: Record<string, string> = {
  slate: "border-t-slate-400", red: "border-t-red-500", orange: "border-t-orange-500", amber: "border-t-amber-500", green: "border-t-green-500",
  teal: "border-t-teal-500", blue: "border-t-blue-500", violet: "border-t-violet-500", pink: "border-t-pink-500",
};
const errorText = (m = "") =>
  /lost_reason_required/.test(m) ? "Informe o motivo da perda."
  : /stage_not_empty/.test(m) ? "Mova os negócios desta etapa antes de apagá-la."
  : /duplicate key/.test(m) ? "Já existe uma etapa com esse nome."
  : /invalid_assignee/.test(m) ? "O responsável precisa ser da equipe."
  : /module_disabled|row-level security|permission|forbidden/.test(m) ? "Sem permissão, ou o CRM não está ativo para o seu estabelecimento."
  : "Não foi possível salvar. Tente de novo.";

interface Props { salonId: string; isOwner: boolean; clients: { id: string; name: string }[]; people: Map<string, string>; meId: string | undefined }

/** Funil Kanban: colunas por etapa; mover por seletor acessível (validado em crm_move_deal). */
export function PipelineBoard({ salonId, isOwner, clients, people, meId }: Props) {
  const qc = useQueryClient();
  const NONE = "none";
  const [newDeal, setNewDeal] = useState<{ title: string; value: string; client: string; assigned: string; source: string } | null>(null);
  const [lost, setLost] = useState<{ deal: Deal; stage: string; reason: string } | null>(null);
  const [newStage, setNewStage] = useState<string | null>(null);

  const ensure = useQuery({
    queryKey: ["crm-pipeline-ensure", salonId],
    queryFn: async () => { const r = await callRpc<number>(supabase, "crm_pipeline_ensure", { p_salon: salonId }); if (r.error) throw new Error(r.error.message ?? ""); return r.data ?? 0; },
    staleTime: Infinity,
  });
  const board = useQuery({
    queryKey: ["crm-pipeline", salonId], enabled: ensure.isSuccess,
    queryFn: async () => {
      const [stages, deals] = await Promise.all([
        must(table<Stage>("crm_pipeline_stages").select("*").eq("salon_id", salonId).order("position")),
        must(table<Deal>("crm_deals").select("*").eq("salon_id", salonId).order("created_at", { ascending: false })),
      ]);
      return { stages, deals };
    },
  });
  const refresh = () => { void qc.invalidateQueries({ queryKey: ["crm-pipeline", salonId] }); void qc.invalidateQueries({ queryKey: ["crm-timeline", salonId] }); };
  const fail = (e: Error) => toast.error(errorText(e.message));

  const stages = board.data?.stages ?? [];
  const firstOpen = stages.find((s) => s.kind === "open") ?? stages[0];
  const clientName = useMemo(() => new Map(clients.map((c) => [c.id, c.name])), [clients]);

  const addDeal = useMutation({
    mutationFn: async (d: NonNullable<typeof newDeal>) => {
      const value = d.value.trim() ? Number(d.value.replace(/\./g, "").replace(",", ".")) : null;
      if (value != null && (!Number.isFinite(value) || value < 0)) throw new Error("valor");
      return must(table<Deal>("crm_deals").insert({
        salon_id: salonId, stage_id: firstOpen!.id, title: d.title.trim(), value, client_id: d.client === NONE ? null : d.client,
        assigned_to: d.assigned === NONE ? null : d.assigned, source: d.source.trim() || null,
      }));
    },
    onSuccess: () => { toast.success("Negócio criado."); setNewDeal(null); refresh(); },
    onError: (e: Error) => toast.error(e.message === "valor" ? "Valor inválido." : errorText(e.message)),
  });
  const move = useMutation({
    mutationFn: async ({ deal, stage, reason }: { deal: string; stage: string; reason?: string }) => {
      const r = await callRpc<{ kind?: string }>(supabase, "crm_move_deal", { p_salon: salonId, p_deal: deal, p_stage: stage, p_lost_reason: reason ?? null });
      if (r.error) throw new Error(r.error.message ?? "");
      return r.data;
    },
    onSuccess: (d) => { toast.success(d?.kind === "won" ? "Negócio ganho!" : d?.kind === "lost" ? "Negócio marcado como perdido." : "Negócio movido."); setLost(null); refresh(); },
    onError: fail,
  });
  const addStage = useMutation({
    mutationFn: async (name: string) => {
      const pos = Math.max(0, ...stages.filter((s) => s.kind === "open").map((s) => s.position)) + 1;
      // nova etapa aberta entra antes de Ganho/Perdido: empurra as finais uma posição
      for (const s of stages.filter((x) => x.kind !== "open" && x.position >= pos)) await must(table<Stage>("crm_pipeline_stages").update({ position: s.position + 1 }).eq("id", s.id));
      return must(table<Stage>("crm_pipeline_stages").insert({ salon_id: salonId, name: name.trim(), position: pos, color: "violet", kind: "open" }));
    },
    onSuccess: () => { toast.success("Etapa criada."); setNewStage(null); refresh(); }, onError: fail,
  });
  const removeStage = useMutation({
    mutationFn: async (id: string) => must(table<Stage>("crm_pipeline_stages").delete().eq("id", id)),
    onSuccess: () => { toast.success("Etapa apagada."); refresh(); }, onError: fail,
  });

  const pick = (deal: Deal, stageId: string) => {
    const to = stages.find((s) => s.id === stageId);
    if (!to || to.id === deal.stage_id) return;
    if (to.kind === "lost") setLost({ deal, stage: to.id, reason: "" });
    else move.mutate({ deal: deal.id, stage: to.id });
  };

  if (ensure.isLoading || board.isLoading) return <div className="grid gap-3 sm:grid-cols-3" role="status" aria-label="Carregando">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-40 rounded-xl" />)}</div>;
  if (ensure.isError || board.isError) return (
    <div className="space-y-2"><p className="text-sm text-destructive">{errorText(((ensure.error ?? board.error) as Error)?.message)}</p>
      <Button size="sm" variant="outline" onClick={() => { void ensure.refetch(); void board.refetch(); }}>Tentar de novo</Button></div>
  );

  const deals = board.data?.deals ?? [];
  const openTotal = deals.filter((d) => stages.find((s) => s.id === d.stage_id)?.kind === "open").reduce((a, d) => a + (d.value ?? 0), 0);
  const wonTotal = deals.filter((d) => stages.find((s) => s.id === d.stage_id)?.kind === "won").reduce((a, d) => a + (d.value ?? 0), 0);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm text-muted-foreground" role="status">Em aberto: <strong className="text-foreground">{brl(openTotal)}</strong> · Ganhos: <strong className="text-foreground">{brl(wonTotal)}</strong></p>
        <div className="flex gap-2">
          {isOwner && <Button size="sm" variant="outline" onClick={() => setNewStage("")}><Plus className="mr-1 h-4 w-4" aria-hidden />Etapa</Button>}
          <Button size="sm" disabled={!firstOpen} onClick={() => setNewDeal({ title: "", value: "", client: NONE, assigned: meId ?? NONE, source: "" })}>
            <Plus className="mr-1 h-4 w-4" aria-hidden />Novo negócio
          </Button>
        </div>
      </div>

      <div className="-mx-4 overflow-x-auto px-4 pb-2" data-tour="crm-pipeline">
        <ol className="flex min-w-max gap-3" aria-label="Etapas do funil">
          {stages.map((s) => {
            const inStage = deals.filter((d) => d.stage_id === s.id);
            const total = inStage.reduce((a, d) => a + (d.value ?? 0), 0);
            return (
              <li key={s.id} className={cn("w-64 shrink-0 rounded-xl border border-t-4 bg-muted/30 p-3", TOP[s.color] ?? TOP.slate)} aria-label={`${s.name}: ${inStage.length} negócio(s)`}>
                <div className="mb-2 flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <h3 className="flex items-center gap-1 truncate text-sm font-semibold">
                      {s.kind === "won" && <Trophy className="h-3.5 w-3.5 text-green-600" aria-hidden />}
                      {s.kind === "lost" && <XCircle className="h-3.5 w-3.5 text-red-600" aria-hidden />}{s.name}
                    </h3>
                    <p className="text-xs text-muted-foreground">{inStage.length} · {brl(total)}</p>
                  </div>
                  {isOwner && inStage.length === 0 && s.kind === "open" && (
                    <Button size="sm" variant="ghost" className="h-7 px-2 text-xs" aria-label={`Apagar etapa ${s.name}`} onClick={() => removeStage.mutate(s.id)}>Apagar</Button>
                  )}
                </div>
                <ul className="space-y-2">
                  {inStage.map((d) => (
                    <li key={d.id} className="rounded-lg border bg-card p-3 text-sm shadow-sm">
                      <p className="font-medium">{d.title}</p>
                      <p className="text-xs text-muted-foreground">
                        {[d.client_id && clientName.get(d.client_id), d.assigned_to && people.get(d.assigned_to), d.source].filter(Boolean).join(" · ") || "Sem cliente"}
                      </p>
                      {d.value != null && <p className="mt-1 font-semibold tabular-nums">{brl(d.value)}</p>}
                      {d.lost_reason && <p className="mt-1 text-xs text-red-700 dark:text-red-300">Motivo: {d.lost_reason}</p>}
                      <div className="mt-2">
                        <Select value={d.stage_id} onValueChange={(v) => pick(d, v)} disabled={move.isPending}>
                          <SelectTrigger className="h-8 text-xs" aria-label={`Mover ${d.title}`}><SelectValue /></SelectTrigger>
                          <SelectContent>{stages.map((x) => <SelectItem key={x.id} value={x.id}>{x.name}</SelectItem>)}</SelectContent>
                        </Select>
                      </div>
                    </li>
                  ))}
                  {inStage.length === 0 && <li className="rounded-lg border border-dashed p-3 text-center text-xs text-muted-foreground">Nenhum negócio</li>}
                </ul>
              </li>
            );
          })}
        </ol>
      </div>

      <Dialog open={!!newDeal} onOpenChange={(o) => !o && setNewDeal(null)}>
        {newDeal && <DialogContent>
          <DialogHeader><DialogTitle>Novo negócio</DialogTitle><DialogDescription>Uma oportunidade de venda. Entra na primeira etapa do funil.</DialogDescription></DialogHeader>
          <div className="space-y-3">
            <div className="space-y-1"><Label htmlFor="d-title">Título</Label>
              <Input id="d-title" maxLength={160} value={newDeal.title} placeholder="Ex.: Pacote de 10 sessões" onChange={(e) => setNewDeal({ ...newDeal, title: e.target.value })} /></div>
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1"><Label htmlFor="d-value">Valor (R$)</Label>
                <Input id="d-value" inputMode="decimal" value={newDeal.value} placeholder="0,00" onChange={(e) => setNewDeal({ ...newDeal, value: e.target.value })} /></div>
              <div className="space-y-1"><Label htmlFor="d-source">Origem</Label>
                <Input id="d-source" maxLength={60} value={newDeal.source} placeholder="Ex.: Instagram" onChange={(e) => setNewDeal({ ...newDeal, source: e.target.value })} /></div>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1"><Label htmlFor="d-client">Cliente</Label>
                <Select value={newDeal.client} onValueChange={(v) => setNewDeal({ ...newDeal, client: v })}>
                  <SelectTrigger id="d-client"><SelectValue /></SelectTrigger>
                  <SelectContent><SelectItem value={NONE}>Nenhum</SelectItem>{clients.map((c) => <SelectItem key={c.id} value={c.id}>{c.name}</SelectItem>)}</SelectContent>
                </Select></div>
              <div className="space-y-1"><Label htmlFor="d-assigned">Responsável</Label>
                <Select value={newDeal.assigned} onValueChange={(v) => setNewDeal({ ...newDeal, assigned: v })}>
                  <SelectTrigger id="d-assigned"><SelectValue /></SelectTrigger>
                  <SelectContent><SelectItem value={NONE}>Ninguém</SelectItem>{[...people].map(([id, n]) => <SelectItem key={id} value={id}>{n}</SelectItem>)}</SelectContent>
                </Select></div>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setNewDeal(null)}>Cancelar</Button>
            <Button disabled={!newDeal.title.trim() || addDeal.isPending} onClick={() => addDeal.mutate(newDeal)}>Criar negócio</Button>
          </DialogFooter>
        </DialogContent>}
      </Dialog>

      <Dialog open={!!lost} onOpenChange={(o) => !o && setLost(null)}>
        {lost && <DialogContent>
          <DialogHeader><DialogTitle>Marcar como perdido</DialogTitle><DialogDescription>{lost.deal.title}. O motivo ajuda a entender o que melhorar.</DialogDescription></DialogHeader>
          <div className="space-y-1"><Label htmlFor="l-reason">Motivo da perda</Label>
            <Textarea id="l-reason" maxLength={300} value={lost.reason} placeholder="Ex.: Achou caro, escolheu outro lugar" onChange={(e) => setLost({ ...lost, reason: e.target.value })} /></div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setLost(null)}>Cancelar</Button>
            <Button variant="destructive" disabled={!lost.reason.trim() || move.isPending} onClick={() => move.mutate({ deal: lost.deal.id, stage: lost.stage, reason: lost.reason })}>Marcar como perdido</Button>
          </DialogFooter>
        </DialogContent>}
      </Dialog>

      <Dialog open={newStage !== null} onOpenChange={(o) => !o && setNewStage(null)}>
        {newStage !== null && <DialogContent>
          <DialogHeader><DialogTitle>Nova etapa</DialogTitle><DialogDescription>Entra antes de Ganho e Perdido.</DialogDescription></DialogHeader>
          <div className="space-y-1"><Label htmlFor="s-name">Nome da etapa</Label>
            <Input id="s-name" maxLength={40} value={newStage} placeholder="Ex.: Visita agendada" onChange={(e) => setNewStage(e.target.value)} /></div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setNewStage(null)}>Cancelar</Button>
            <Button disabled={!newStage.trim() || addStage.isPending} onClick={() => addStage.mutate(newStage)}>Criar etapa</Button>
          </DialogFooter>
        </DialogContent>}
      </Dialog>
      {deals.length === 0 && <Badge variant="secondary">Crie o primeiro negócio para começar a acompanhar suas vendas.</Badge>}
    </div>
  );
}
