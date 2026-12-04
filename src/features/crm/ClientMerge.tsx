import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { ArrowLeftRight, GitMerge } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { supabase } from "@/integrations/supabase/client";
import { callRpc, isMissingRpc } from "@/lib/rpcFallback";

// Fusão auditável (20261202002200). O banco sugere, mostra impacto e une em transação; esta tela nunca une sozinha.
interface Candidate { a: string; b: string; a_name: string; b_name: string; reasons: ("phone" | "email" | "name")[] }
interface Side { id: string; name: string; phone: string | null; email: string | null; birth_date: string | null; notes: string | null; created_at: string; marketing_opt_out: boolean; marketing_consent: boolean }
interface Conflict { type: string; blocking: boolean; count?: number; result?: string; tables?: string[] }
interface Preview { keep: Side; absorb: Side; references: Record<string, number>; conflicts: Conflict[]; version: string; blocked: boolean }

const REASON: Record<Candidate["reasons"][number], string> = { phone: "mesmo telefone", email: "mesmo e-mail", name: "mesmo nome" };
const REF: Record<string, string> = {
  "appointments.client_id": "Agendamentos", "payments.client_id": "Pagamentos", "crm_tasks.client_id": "Tarefas", "crm_deals.client_id": "Negócios do funil",
  "crm_client_tags.client_id": "Etiquetas", "crm_client_field_values.client_id": "Informações adicionais", "client_relationships.client_id": "Vínculos",
  "client_relationships.related_client_id": "Vínculos (como responsável)", "crm_assets.client_id": "Animais e veículos", "waitlist.client_id": "Lista de espera",
  "chatbot_conversations.client_id": "Conversas do WhatsApp", "loyalty_points.client_id": "Pontos de fidelidade", "client_credits.client_id": "Créditos de pacote",
  "package_orders.client_id": "Pacotes comprados", "reviews.client_id": "Avaliações", "push_subscriptions.client_id": "Notificações do app",
  "crm_delegations.delegate_client_id": "Autorizações (como autorizado)", "crm_delegations.represented_client_id": "Autorizações (como representado)",
};
const CONFLICT = (c: Conflict) =>
  c.type === "delegation_between_both" ? "Há autorização viva entre os dois cadastros. Revogue-a antes de unir."
  : c.type === "delegations_will_be_revoked" ? `${c.count} autorização(ões) do cadastro absorvido serão revogadas (não passam para o principal).`
  : c.type === "marketing_preferences_differ" ? (c.result === "opt_out" ? "Um dos cadastros pediu para não receber marketing: o principal fica sem marketing." : c.result === "keep_consent" ? "O principal mantém a autorização de marketing que já tinha." : "Nenhum consentimento de marketing é criado pela fusão.")
  : c.type === "custom_field_values_differ" ? "Informações adicionais diferentes: fica o valor do principal; o outro fica registrado no histórico da fusão."
  : c.type === "unknown_reference" ? "O sistema encontrou dados ligados ao cliente que ainda não sabe unir com segurança. A fusão está bloqueada." : c.type;
const errorText = (m = "") =>
  /stale_preview/.test(m) ? "Os cadastros mudaram desde a prévia. Confira de novo antes de unir."
  : /merge_blocked/.test(m) ? "A fusão está bloqueada por um dos avisos acima."
  : /already_merged/.test(m) ? "Um dos cadastros já foi unido a outro."
  : /forbidden/.test(m) ? "Só quem administra o estabelecimento une cadastros." : "Não foi possível unir. Nada foi alterado.";
const newKey = () => `merge_${crypto.randomUUID().replace(/-/g, "")}`;

export function ClientMerge({ salonId, isOwner }: { salonId: string; isOwner: boolean }) {
  const qc = useQueryClient();
  const [pair, setPair] = useState<{ keep: string; absorb: string } | null>(null);
  const [reason, setReason] = useState("");
  const [asking, setAsking] = useState(false);
  const [key, setKey] = useState(newKey);
  const cands = useQuery({
    queryKey: ["crm-merge-candidates", salonId], enabled: isOwner,
    queryFn: async () => {
      const r = await callRpc<Candidate[]>(supabase, "crm_merge_candidates", { p_salon: salonId, p_limit: 50 });
      if (isMissingRpc(r.error)) return null;
      if (r.error) throw new Error(r.error.message ?? ""); return r.data ?? [];
    },
  });
  const prev = useQuery({
    queryKey: ["crm-merge-preview", salonId, pair?.keep, pair?.absorb], enabled: !!pair,
    queryFn: async () => {
      const r = await callRpc<Preview>(supabase, "crm_merge_preview", { p_salon: salonId, p_keep: pair!.keep, p_absorb: pair!.absorb });
      if (r.error) throw new Error(r.error.message ?? ""); return r.data!;
    },
  });
  const merge = useMutation({
    mutationFn: async () => {
      const r = await callRpc<{ merge_id: string; duplicate: boolean }>(supabase, "crm_merge_clients",
        { p_salon: salonId, p_keep: pair!.keep, p_absorb: pair!.absorb, p_version: prev.data!.version, p_request_key: key, p_reason: reason.trim() || null });
      if (r.error) throw new Error(r.error.message ?? ""); return r.data!;
    },
    onSuccess: () => {
      toast.success("Cadastros unidos. O histórico ficou no cadastro principal.");
      setPair(null); setReason(""); setAsking(false); setKey(newKey());
      for (const k of ["crm", "crm-merge-candidates", "crm-timeline"]) void qc.invalidateQueries({ queryKey: [k, salonId] });
      void qc.invalidateQueries({ queryKey: ["crm-merge-candidates", salonId] });
    },
    onError: (e: Error) => { setAsking(false); toast.error(errorText(e.message)); if (/stale_preview/.test(e.message)) void prev.refetch(); },
  });

  if (!isOwner) return <p className="text-sm text-muted-foreground" data-tour="crm-merge">Só quem administra o estabelecimento une cadastros.</p>;
  if (cands.data === null) return null;
  const p = prev.data;
  const Field = ({ label, a, b }: { label: string; a: string | null; b: string | null }) => (
    <div className="grid grid-cols-[8rem_1fr_1fr] gap-2 border-b py-1 text-sm last:border-0">
      <span className="text-muted-foreground">{label}</span><span>{a || "—"}</span><span>{b || "—"}</span>
    </div>
  );
  return (
    <section className="space-y-4" data-tour="crm-merge" aria-labelledby="crm-merge-title">
      <div>
        <h3 id="crm-merge-title" className="flex items-center gap-2 font-semibold"><GitMerge className="h-4 w-4" aria-hidden />Cadastros possivelmente duplicados</h3>
        <p className="text-sm text-muted-foreground">Sugestões por telefone, e-mail ou nome iguais. Pessoas diferentes podem compartilhar contato: confira antes. Nada é unido sem sua confirmação.</p>
      </div>
      {cands.isLoading ? <p role="status" className="text-sm text-muted-foreground">Procurando…</p>
      : cands.isError ? <p className="text-sm text-destructive">{errorText((cands.error as Error).message)}</p>
      : (cands.data ?? []).length === 0 ? <p className="text-sm text-muted-foreground">Nenhum possível duplicado encontrado.</p>
      : (
        <ul className="space-y-2" aria-label="Possíveis duplicados">
          {cands.data!.map((c) => (
            <li key={`${c.a}-${c.b}`} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border p-3 text-sm">
              <span><strong>{c.a_name}</strong> e <strong>{c.b_name}</strong> · {c.reasons.map((r) => REASON[r]).join(", ")}</span>
              <Button size="sm" variant="outline" onClick={() => setPair({ keep: c.a, absorb: c.b })}>Comparar</Button>
            </li>
          ))}
        </ul>
      )}

      {pair && (
        <div className="space-y-3 rounded-xl border p-4" data-tour="crm-merge-preview">
          {prev.isLoading ? <p role="status" className="text-sm text-muted-foreground">Carregando comparação…</p>
          : prev.isError ? <p className="text-sm text-destructive">{errorText((prev.error as Error).message)}</p>
          : p && <>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-sm">Principal (fica): <strong>{p.keep.name}</strong> · será absorvido: <strong>{p.absorb.name}</strong></p>
              <Button size="sm" variant="ghost" onClick={() => setPair({ keep: pair.absorb, absorb: pair.keep })}><ArrowLeftRight className="mr-1 h-4 w-4" aria-hidden />Trocar principal</Button>
            </div>
            <div>
              <div className="grid grid-cols-[8rem_1fr_1fr] gap-2 text-xs font-medium uppercase text-muted-foreground"><span /><span>Principal</span><span>Absorvido</span></div>
              <Field label="Nome" a={p.keep.name} b={p.absorb.name} />
              <Field label="Telefone" a={p.keep.phone} b={p.absorb.phone} />
              <Field label="E-mail" a={p.keep.email} b={p.absorb.email} />
              <Field label="Nascimento" a={p.keep.birth_date} b={p.absorb.birth_date} />
              <Field label="Observações" a={p.keep.notes} b={p.absorb.notes} />
            </div>
            <div>
              <p className="text-sm font-medium">O que passa para o principal</p>
              {Object.keys(p.references).length === 0 ? <p className="text-sm text-muted-foreground">Nenhum registro ligado ao cadastro absorvido.</p> : (
                <ul className="flex flex-wrap gap-2" aria-label="Registros que passam para o principal">
                  {Object.entries(p.references).map(([k, n]) => <li key={k}><Badge variant="secondary">{REF[k] ?? k}: {n}</Badge></li>)}
                </ul>
              )}
            </div>
            {p.conflicts.length > 0 && (
              <ul className="space-y-1 text-sm" aria-label="Avisos da fusão">
                {p.conflicts.map((c, i) => <li key={i} className={c.blocking ? "text-destructive" : "text-muted-foreground"}>• {CONFLICT(c)}</li>)}
              </ul>
            )}
            <p className="text-xs text-muted-foreground">Dados vazios do principal são completados com os do absorvido; nada é sobrescrito. O cadastro absorvido não é apagado: fica guardado no histórico da fusão. Não há desfazer automático.</p>
            <div className="space-y-1"><Label htmlFor="merge-reason">Motivo (opcional)</Label>
              <Textarea id="merge-reason" maxLength={300} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Ex.: mesma pessoa cadastrada duas vezes" /></div>
            <div className="flex gap-2">
              <Button variant="outline" onClick={() => setPair(null)}>Cancelar</Button>
              <Button disabled={p.blocked || merge.isPending} onClick={() => setAsking(true)}><GitMerge className="mr-1 h-4 w-4" aria-hidden />Unir cadastros</Button>
            </div>
          </>}
        </div>
      )}

      <AlertDialog open={asking} onOpenChange={setAsking}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Unir os cadastros?</AlertDialogTitle>
            <AlertDialogDescription>{p ? `${p.absorb.name} será unido a ${p.keep.name}. Todo o histórico passa para o principal.` : ""} Esta ação não tem desfazer automático.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Voltar</AlertDialogCancel>
            <AlertDialogAction onClick={(e) => { e.preventDefault(); merge.mutate(); }}>Unir</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </section>
  );
}
