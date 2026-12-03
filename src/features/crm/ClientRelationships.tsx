import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Plus, Trash2, Users } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { supabase } from "@/integrations/supabase/client";

// Tabela client_relationships (20261202001700) fora dos tipos gerados. RLS e gatilho validam salão, duplicata e autovínculo.
type Kind = "legal_guardian" | "dependent" | "spouse" | "emergency_contact" | "other";
interface Rel { id: string; salon_id: string; client_id: string; related_client_id: string; kind: Kind; can_book: boolean; receives_notices: boolean }
type Res<T> = PromiseLike<{ data: T | null; error: { message: string } | null }>;
interface Q<T> extends Res<T[]> { select(c?: string): Q<T>; eq(k: string, v: unknown): Q<T>; or(f: string): Q<T>; insert(v: Partial<T>): Q<T>; update(v: Partial<T>): Q<T>; delete(): Q<T> }
const table = <T,>(name: string) => (supabase as unknown as { from(t: string): Q<T> }).from(name);
const must = async <T,>(p: Res<T>) => { const r = await p; if (r.error) throw new Error(r.error.message); return r.data as T; };

export const KIND_LABEL: Record<Kind, string> = {
  legal_guardian: "Responsável legal", dependent: "Dependente", spouse: "Cônjuge", emergency_contact: "Contato de emergência", other: "Outro",
};
const errorText = (m = "") =>
  /duplicate key/.test(m) ? "Esse vínculo já existe." : /cross_tenant_crm|check constraint/.test(m) ? "Escolha outro cliente deste estabelecimento."
  : /row-level security|permission/.test(m) ? "Sem permissão, ou o CRM não está ativo." : "Não foi possível salvar. Tente de novo.";

/** Vínculos do cliente: quem é responsável, dependente ou contato dele, e o que cada um pode fazer. */
export function ClientRelationships({ salonId, client, clients, isOwner }: { salonId: string; client: string; clients: { id: string; name: string }[]; isOwner: boolean }) {
  const qc = useQueryClient();
  const [form, setForm] = useState<{ related: string; kind: Kind; can_book: boolean; receives_notices: boolean } | null>(null);
  const name = (id: string) => clients.find((c) => c.id === id)?.name ?? "Cliente";
  const q = useQuery({
    queryKey: ["crm-rel", salonId, client],
    queryFn: async () => must(table<Rel>("client_relationships").select("*").eq("salon_id", salonId).or(`client_id.eq.${client},related_client_id.eq.${client}`)),
  });
  const refresh = () => { void qc.invalidateQueries({ queryKey: ["crm-rel", salonId] }); void qc.invalidateQueries({ queryKey: ["crm-timeline", salonId] }); };
  const add = useMutation({
    mutationFn: async (f: NonNullable<typeof form>) => must(table<Rel>("client_relationships").insert({
      salon_id: salonId, client_id: client, related_client_id: f.related, kind: f.kind, can_book: f.can_book, receives_notices: f.receives_notices,
    })),
    onSuccess: () => { toast.success("Vínculo adicionado."); setForm(null); refresh(); }, onError: (e: Error) => toast.error(errorText(e.message)),
  });
  const remove = useMutation({
    mutationFn: async (id: string) => must(table<Rel>("client_relationships").delete().eq("id", id)),
    onSuccess: () => { toast.success("Vínculo removido."); refresh(); }, onError: (e: Error) => toast.error(errorText(e.message)),
  });
  const rows = q.data ?? [];
  return (
    <section aria-labelledby="crm-rel-title" className="space-y-3 rounded-xl border p-4" data-tour="crm-relationships">
      <div className="flex items-center justify-between gap-2">
        <h3 id="crm-rel-title" className="flex items-center gap-2 font-semibold"><Users className="h-4 w-4" aria-hidden />Vínculos</h3>
        <Button size="sm" variant="outline" onClick={() => setForm({ related: "", kind: "legal_guardian", can_book: true, receives_notices: true })}>
          <Plus className="mr-1 h-4 w-4" aria-hidden />Adicionar vínculo
        </Button>
      </div>
      {q.isError ? <p className="text-sm text-destructive">{errorText((q.error as Error).message)}</p>
      : rows.length === 0 ? <p className="text-sm text-muted-foreground">Nenhum responsável, dependente ou contato vinculado.</p>
      : (
        <ul className="space-y-2">
          {rows.map((r) => {
            const mine = r.client_id === client; // "mine" = o outro é relacionado A este cliente
            const other = mine ? r.related_client_id : r.client_id;
            return (
              <li key={r.id} className="flex flex-wrap items-center justify-between gap-2 text-sm">
                <span><strong>{name(other)}</strong> · {mine ? KIND_LABEL[r.kind] : `este cliente é ${KIND_LABEL[r.kind].toLowerCase()} de ${name(other)}`}</span>
                <span className="flex items-center gap-2">
                  {mine && r.can_book && <Badge variant="secondary">Pode agendar</Badge>}
                  {mine && r.receives_notices && <Badge variant="secondary">Recebe avisos</Badge>}
                  {isOwner && <Button size="sm" variant="ghost" aria-label={`Remover vínculo com ${name(other)}`} disabled={remove.isPending} onClick={() => remove.mutate(r.id)}>
                    <Trash2 className="h-4 w-4" aria-hidden /></Button>}
                </span>
              </li>
            );
          })}
        </ul>
      )}
      <Dialog open={!!form} onOpenChange={(o) => !o && setForm(null)}>
        {form && <DialogContent>
          <DialogHeader><DialogTitle>Adicionar vínculo</DialogTitle><DialogDescription>Ligue outro cadastro a {name(client)}. A pessoa vinculada precisa estar cadastrada como cliente.</DialogDescription></DialogHeader>
          <div className="space-y-3">
            <div className="space-y-1"><Label htmlFor="r-related">Pessoa</Label>
              <Select value={form.related} onValueChange={(v) => setForm({ ...form, related: v })}>
                <SelectTrigger id="r-related"><SelectValue placeholder="Escolha o cadastro" /></SelectTrigger>
                <SelectContent>{clients.filter((c) => c.id !== client).map((c) => <SelectItem key={c.id} value={c.id}>{c.name}</SelectItem>)}</SelectContent>
              </Select></div>
            <div className="space-y-1"><Label htmlFor="r-kind">É {name(client).split(" ")[0]} para essa pessoa?</Label>
              <Select value={form.kind} onValueChange={(v) => setForm({ ...form, kind: v as Kind })}>
                <SelectTrigger id="r-kind" aria-label="Tipo de vínculo"><SelectValue /></SelectTrigger>
                <SelectContent>{(Object.keys(KIND_LABEL) as Kind[]).map((k) => <SelectItem key={k} value={k}>{KIND_LABEL[k]}</SelectItem>)}</SelectContent>
              </Select></div>
            <div className="flex items-center justify-between"><Label htmlFor="r-book">Pode agendar em nome do cliente</Label>
              <Switch id="r-book" checked={form.can_book} onCheckedChange={(v) => setForm({ ...form, can_book: v })} /></div>
            <div className="flex items-center justify-between"><Label htmlFor="r-notices">Recebe avisos do cliente</Label>
              <Switch id="r-notices" checked={form.receives_notices} onCheckedChange={(v) => setForm({ ...form, receives_notices: v })} /></div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setForm(null)}>Cancelar</Button>
            <Button disabled={!form.related || add.isPending} onClick={() => add.mutate(form)}>Salvar vínculo</Button>
          </DialogFooter>
        </DialogContent>}
      </Dialog>
    </section>
  );
}
