import { useMemo, useState } from "react";
import { useParams } from "react-router-dom";
import { useMutation, useQuery } from "@tanstack/react-query";
import { format, parseISO } from "date-fns";
import { CheckCircle2, FileText, XCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { supabase } from "@/integrations/supabase/client";
import { callRpc } from "@/lib/rpcFallback";
import { brl } from "@/features/quotes/money";

/** /orcamento/:token — o cliente escolhe os itens que aprova (todos ou parte) ou recusa. Link de uso único, com prazo. */
interface PublicQuote {
  number: number; title: string; notes: string | null; valid_until: string | null; salon: string; client_initials: string;
  items: { id: string; description: string; quantity: number; total_cents: number; optional: boolean }[];
  subtotal_cents: number; discount_cents: number; total_cents: number; content_hash: string;
}
const ERRORS: Record<string, string> = {
  invalid_link: "Este link não é válido ou já foi usado. Peça um novo link ao estabelecimento.",
  link_expired: "Este orçamento venceu. Peça um novo link ao estabelecimento.",
  already_answered: "Este orçamento já foi respondido.", stale_version: "O orçamento mudou depois que você abriu. Recarregue a página.",
  name_mismatch: "O nome não confere com o cadastro. Digite seu nome completo, como está no estabelecimento.",
};
const errorText = (m = "") => ERRORS[Object.keys(ERRORS).find((k) => m.includes(k)) ?? ""] ?? "Não foi possível concluir. Tente de novo.";

export default function PublicQuotePage() {
  const { token = "" } = useParams();
  const [name, setName] = useState("");
  const [note, setNote] = useState("");
  const [chosen, setChosen] = useState<string[] | null>(null);
  const q = useQuery({
    queryKey: ["public-quote", token], retry: false, staleTime: Infinity,
    queryFn: async () => { const r = await callRpc<PublicQuote>(supabase, "quote_public_get", { p_token: token }); if (r.error) throw new Error(r.error.message ?? ""); return r.data!; },
  });
  const ids = useMemo(() => chosen ?? (q.data ? q.data.items.filter((i) => !i.optional).map((i) => i.id) : []), [chosen, q.data]);
  const preview = useMemo(() => {
    if (!q.data) return 0;
    const full = q.data.items.filter((i) => !i.optional).every((i) => ids.includes(i.id));
    const sum = q.data.items.filter((i) => ids.includes(i.id)).reduce((s, i) => s + Number(i.total_cents), 0);
    return Math.max(sum - (full && ids.length ? Number(q.data.discount_cents) : 0), 0);
  }, [q.data, ids]);
  const decide = useMutation({
    mutationFn: async (approve: boolean) => {
      const r = await callRpc<{ status: string; approved_total_cents: number; at: string }>(supabase, "quote_public_decide",
        { p_token: token, p_hash: q.data!.content_hash, p_item_ids: approve ? ids : [], p_name: name, p_note: note || null });
      if (r.error) throw new Error(r.error.message ?? "");
      return r.data!;
    },
  });
  const done = decide.data;
  return (
    <main className="min-h-screen bg-surface-1 px-4 py-10">
      <div className="mx-auto max-w-2xl">
        {q.isLoading ? <p role="status" className="text-center text-muted-foreground">Carregando orçamento…</p>
        : q.isError ? <div role="alert" className="rounded-2xl border bg-card p-6 text-center"><FileText className="mx-auto mb-3 h-8 w-8 text-muted-foreground" aria-hidden /><p>{errorText((q.error as Error).message)}</p></div>
        : done ? (
          <div role="status" className="rounded-2xl border bg-card p-6 text-center">
            {done.status === "rejected" ? <XCircle className="mx-auto mb-3 h-10 w-10 text-muted-foreground" aria-hidden /> : <CheckCircle2 className="mx-auto mb-3 h-10 w-10 text-success" aria-hidden />}
            <h1 className="text-xl font-semibold">{done.status === "rejected" ? "Recusa registrada" : done.status === "approved" ? "Orçamento aprovado" : "Aprovação parcial registrada"}</h1>
            {done.status !== "rejected" && <p className="mt-2 text-lg font-semibold">{brl(done.approved_total_cents)}</p>}
            <p className="mt-2 text-muted-foreground">{q.data!.salon} recebeu sua resposta em {format(parseISO(done.at), "dd/MM/yyyy 'às' HH:mm")}.</p>
          </div>
        ) : (
          <article className="rounded-2xl border bg-card p-6 shadow-sm md:p-8" aria-labelledby="q-title">
            <p className="text-sm font-medium text-primary">{q.data!.salon}</p>
            <h1 id="q-title" className="mt-1 text-2xl font-bold tracking-tight">Orçamento nº {q.data!.number} — {q.data!.title}</h1>
            <p className="mt-1 text-sm text-muted-foreground">Para: {q.data!.client_initials}{q.data!.valid_until ? ` · válido até ${format(parseISO(q.data!.valid_until), "dd/MM/yyyy")}` : ""}</p>
            {q.data!.notes && <p className="mt-4 whitespace-pre-wrap text-sm">{q.data!.notes}</p>}
            <fieldset className="mt-6"><legend className="mb-2 text-sm font-medium">Marque os itens que você aprova</legend>
              <ul className="divide-y rounded-xl border">{q.data!.items.map((i) => (
                <li key={i.id}><label className="flex min-h-12 items-center gap-3 px-4 py-2 text-sm">
                  <input type="checkbox" className="h-5 w-5" checked={ids.includes(i.id)} onChange={(e) => setChosen(e.target.checked ? [...ids, i.id] : ids.filter((x) => x !== i.id))} />
                  <span className="flex-1">{i.description} × {i.quantity}{i.optional && <span className="text-muted-foreground"> (opcional)</span>}</span>
                  <span className="font-medium">{brl(i.total_cents)}</span></label></li>))}</ul></fieldset>
            {Number(q.data!.discount_cents) > 0 && <p className="mt-2 text-sm text-muted-foreground">Desconto de {brl(q.data!.discount_cents)} vale ao aprovar todos os itens obrigatórios.</p>}
            <p className="mt-3 text-right text-xl font-semibold" aria-live="polite">Total aprovado: {brl(preview)}</p>
            <form className="mt-6 space-y-4" onSubmit={(e) => { e.preventDefault(); decide.mutate(true); }}>
              <div className="space-y-1"><Label htmlFor="q-name">Seu nome completo</Label><Input id="q-name" autoComplete="name" maxLength={160} value={name} onChange={(e) => setName(e.target.value)} required /></div>
              <div className="space-y-1"><Label htmlFor="q-note">Observação (opcional)</Label><Textarea id="q-note" maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} /></div>
              {decide.isError && <p role="alert" className="text-sm text-destructive">{errorText((decide.error as Error).message)}</p>}
              <div className="flex flex-col gap-2 sm:flex-row">
                <Button type="submit" className="h-11" disabled={name.trim().length < 3 || ids.length === 0 || decide.isPending}>Aprovar itens marcados</Button>
                <Button type="button" variant="ghost" className="h-11" disabled={name.trim().length < 3 || decide.isPending} onClick={() => decide.mutate(false)}>Recusar orçamento</Button>
              </div>
            </form>
          </article>
        )}
      </div>
    </main>
  );
}
