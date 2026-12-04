import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { format, parseISO } from "date-fns";
import { toast } from "sonner";
import { KeyRound, Plus, ShieldCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { supabase } from "@/integrations/supabase/client";
import { callRpc, isMissingRpc } from "@/lib/rpcFallback";

// Delegação verificada (20261202002100). O banco decide tudo: vínculo + finalidade, revisão do gestor, aceite pela conta,
// prazo e revogação conferidos a cada uso. Esta tela só pede, revisa, mostra o código uma vez e revoga.
type Scope = "book" | "notices";
interface Grant {
  id: string; scope: Scope; represented_client_id: string; delegate_client_id: string; represented_name: string; delegate_name: string;
  evidence: string; status: "pending" | "approved" | "rejected" | "active" | "revoked" | "expired"; accepted: boolean;
  expires_at: string; code_expires_at: string | null; revoke_reason: string | null;
}
const SCOPE: Record<Scope, string> = { book: "Agendar em nome", notices: "Receber avisos de agenda" };
const STATUS: Record<Grant["status"], string> = {
  pending: "Aguardando revisão", approved: "Aprovada — aguardando aceite", rejected: "Rejeitada", active: "Ativa", revoked: "Revogada", expired: "Vencida",
};
const errorText = (m = "") =>
  /relationship_required/.test(m) ? "Antes, marque no vínculo que essa pessoa pode agendar ou recebe avisos."
  : /evidence_required/.test(m) ? "Descreva como a autorização foi comprovada (mínimo 10 caracteres)."
  : /invalid_expiration/.test(m) ? "Escolha um prazo futuro de até 1 ano."
  : /duplicate key/.test(m) ? "Já existe uma concessão em andamento para essa pessoa e finalidade."
  : /reason_required/.test(m) ? "Informe o motivo da revogação."
  : /forbidden|permission/.test(m) ? "Sem permissão para esta ação." : "Não foi possível concluir. Tente de novo.";
const inDays = (n: number) => { const d = new Date(); d.setDate(d.getDate() + n); return d.toISOString().slice(0, 10); };

export function DelegationReview({ salonId, client, clients, isOwner }: { salonId: string; client: string; clients: { id: string; name: string }[]; isOwner: boolean }) {
  const qc = useQueryClient();
  const [form, setForm] = useState<{ delegate: string; scope: Scope; evidence: string; until: string } | null>(null);
  const [code, setCode] = useState<{ code: string; until: string; who: string } | null>(null);
  const [revoking, setRevoking] = useState<{ id: string; reason: string } | null>(null);
  const q = useQuery({
    queryKey: ["crm-delegations", salonId, client],
    queryFn: async () => {
      const r = await callRpc<Grant[]>(supabase, "crm_delegations_for_client", { p_salon: salonId, p_client: client });
      if (isMissingRpc(r.error)) return null;
      if (r.error) throw new Error(r.error.message ?? "");
      return r.data ?? [];
    },
  });
  const refresh = () => void qc.invalidateQueries({ queryKey: ["crm-delegations", salonId] });
  const fail = (e: Error) => toast.error(errorText(e.message));
  const request = useMutation({
    mutationFn: async (f: NonNullable<typeof form>) => {
      const r = await callRpc<string>(supabase, "crm_delegation_request", { p_salon: salonId, p_represented: client, p_delegate: f.delegate,
        p_scope: f.scope, p_evidence: f.evidence, p_expires_at: new Date(`${f.until}T23:59:00`).toISOString() });
      if (r.error) throw new Error(r.error.message ?? "");
    },
    onSuccess: () => { toast.success("Pedido registrado. Falta a revisão do gestor."); setForm(null); refresh(); }, onError: fail,
  });
  const review = useMutation({
    mutationFn: async ({ g, approve }: { g: Grant; approve: boolean }) => {
      const r = await callRpc<{ status: string; accept_code?: string; code_expires_at?: string }>(supabase, "crm_delegation_review",
        { p_salon: salonId, p_delegation: g.id, p_approve: approve, p_note: null });
      if (r.error) throw new Error(r.error.message ?? "");
      return { g, data: r.data! };
    },
    onSuccess: ({ g, data }) => {
      if (data.accept_code) setCode({ code: data.accept_code, until: data.code_expires_at ?? "", who: g.delegate_name });
      else toast.success("Pedido rejeitado.");
      refresh();
    },
    onError: fail,
  });
  const revoke = useMutation({
    mutationFn: async (v: NonNullable<typeof revoking>) => {
      const r = await callRpc(supabase, "crm_delegation_revoke", { p_delegation: v.id, p_reason: v.reason });
      if (r.error) throw new Error(r.error.message ?? "");
    },
    onSuccess: () => { toast.success("Concessão revogada. Ela deixa de valer imediatamente."); setRevoking(null); refresh(); }, onError: fail,
  });

  if (q.data === null) return null;
  const others = clients.filter((c) => c.id !== client);
  const rows = (q.data ?? []).filter((g) => g.represented_client_id === client);
  return (
    <section aria-labelledby="crm-dlg-title" className="space-y-3 rounded-xl border p-4" data-tour="crm-delegations">
      <div className="flex items-center justify-between gap-2">
        <h3 id="crm-dlg-title" className="flex items-center gap-2 font-semibold"><ShieldCheck className="h-4 w-4" aria-hidden />Autorizações para agir em nome</h3>
        <Button size="sm" variant="outline" onClick={() => setForm({ delegate: "", scope: "book", evidence: "", until: inDays(90) })}>
          <Plus className="mr-1 h-4 w-4" aria-hidden />Pedir autorização</Button>
      </div>
      <p className="text-sm text-muted-foreground">O vínculo sozinho não autoriza nada. Cada finalidade precisa de pedido com comprovação, aprovação do gestor e aceite pela conta da pessoa autorizada. Não dá acesso a pagamentos, documentos ou prontuário.</p>
      {q.isLoading ? <p role="status" className="text-sm text-muted-foreground">Carregando…</p>
      : q.isError ? <p className="text-sm text-destructive">{errorText((q.error as Error).message)}</p>
      : rows.length === 0 ? <p className="text-sm text-muted-foreground">Nenhuma autorização.</p>
      : (
        <ul className="space-y-2">
          {rows.map((g) => (
            <li key={g.id} className="rounded-lg border p-3 text-sm">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span><strong>{g.delegate_name}</strong> · {SCOPE[g.scope]}</span>
                <Badge variant={g.status === "active" ? "default" : "secondary"}>{STATUS[g.status]}</Badge>
              </div>
              <p className="text-muted-foreground">Comprovação: {g.evidence}</p>
              <p className="text-muted-foreground">Vale até {format(parseISO(g.expires_at), "dd/MM/yyyy")}{g.revoke_reason ? ` · Motivo da revogação: ${g.revoke_reason}` : ""}</p>
              <div className="mt-2 flex flex-wrap gap-2">
                {isOwner && (g.status === "pending" || g.status === "approved") && <>
                  <Button size="sm" disabled={review.isPending} onClick={() => review.mutate({ g, approve: true })}>
                    <KeyRound className="mr-1 h-4 w-4" aria-hidden />{g.status === "approved" ? "Gerar novo código" : "Aprovar e gerar código"}</Button>
                  <Button size="sm" variant="outline" disabled={review.isPending} onClick={() => review.mutate({ g, approve: false })}>Rejeitar</Button>
                </>}
                {isOwner && ["pending", "approved", "active"].includes(g.status) &&
                  <Button size="sm" variant="ghost" onClick={() => setRevoking({ id: g.id, reason: "" })}>Revogar</Button>}
              </div>
            </li>
          ))}
        </ul>
      )}

      <Dialog open={!!form} onOpenChange={(o) => !o && setForm(null)}>
        {form && <DialogContent>
          <DialogHeader><DialogTitle>Pedir autorização</DialogTitle><DialogDescription>Quem poderá agir em nome deste cliente, para qual finalidade e até quando.</DialogDescription></DialogHeader>
          <div className="space-y-3">
            <div className="space-y-1"><Label htmlFor="dg-who">Pessoa autorizada</Label>
              <Select value={form.delegate} onValueChange={(v) => setForm({ ...form, delegate: v })}>
                <SelectTrigger id="dg-who"><SelectValue placeholder="Escolha o cadastro vinculado" /></SelectTrigger>
                <SelectContent>{others.map((c) => <SelectItem key={c.id} value={c.id}>{c.name}</SelectItem>)}</SelectContent>
              </Select></div>
            <div className="space-y-1"><Label htmlFor="dg-scope">Finalidade</Label>
              <Select value={form.scope} onValueChange={(v) => setForm({ ...form, scope: v as Scope })}>
                <SelectTrigger id="dg-scope"><SelectValue /></SelectTrigger>
                <SelectContent>{(Object.keys(SCOPE) as Scope[]).map((s) => <SelectItem key={s} value={s}>{SCOPE[s]}</SelectItem>)}</SelectContent>
              </Select></div>
            <div className="space-y-1"><Label htmlFor="dg-evidence">Como a autorização foi comprovada</Label>
              <Textarea id="dg-evidence" maxLength={500} value={form.evidence} placeholder="Ex.: mãe apresentou RG e certidão de nascimento na recepção"
                onChange={(e) => setForm({ ...form, evidence: e.target.value })} /></div>
            <div className="space-y-1"><Label htmlFor="dg-until">Vale até</Label>
              <Input id="dg-until" type="date" min={inDays(1)} max={inDays(365)} value={form.until} onChange={(e) => setForm({ ...form, until: e.target.value })} /></div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setForm(null)}>Cancelar</Button>
            <Button disabled={!form.delegate || form.evidence.trim().length < 10 || request.isPending} onClick={() => request.mutate(form)}>Registrar pedido</Button>
          </DialogFooter>
        </DialogContent>}
      </Dialog>

      <Dialog open={!!code} onOpenChange={(o) => !o && setCode(null)}>
        {code && <DialogContent>
          <DialogHeader><DialogTitle>Código de aceite</DialogTitle>
            <DialogDescription>Entregue pessoalmente a {code.who}. Ele aparece só agora, serve uma única vez e vale por 72 horas.</DialogDescription></DialogHeader>
          <p className="rounded-lg border bg-muted p-4 text-center font-mono text-2xl tracking-widest" data-testid="delegation-code">{code.code}</p>
          <p className="text-sm text-muted-foreground">A pessoa entra com a própria conta (e-mail confirmado), abre "Minha conta" e informa o código. Só então a autorização passa a valer.</p>
          <DialogFooter><Button onClick={() => setCode(null)}>Entendi</Button></DialogFooter>
        </DialogContent>}
      </Dialog>

      <Dialog open={!!revoking} onOpenChange={(o) => !o && setRevoking(null)}>
        {revoking && <DialogContent>
          <DialogHeader><DialogTitle>Revogar autorização</DialogTitle><DialogDescription>Deixa de valer na hora, inclusive para quem estiver com a tela aberta.</DialogDescription></DialogHeader>
          <div className="space-y-1"><Label htmlFor="dg-reason">Motivo</Label>
            <Input id="dg-reason" maxLength={300} value={revoking.reason} onChange={(e) => setRevoking({ ...revoking, reason: e.target.value })} /></div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setRevoking(null)}>Cancelar</Button>
            <Button variant="destructive" disabled={revoking.reason.trim().length < 3 || revoke.isPending} onClick={() => revoke.mutate(revoking)}>Revogar</Button>
          </DialogFooter>
        </DialogContent>}
      </Dialog>
    </section>
  );
}
