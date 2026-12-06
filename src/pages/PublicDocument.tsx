import { useState } from "react";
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

/**
 * /documento/:token — o cliente lê e aceita (ou recusa) um documento enviado pelo estabelecimento. Sem login: o link é de
 * uso único, com prazo, e o banco confere o código de integridade do texto exibido e o nome completo do titular.
 */
interface PublicDoc { title: string; body: string; salon: string; status: string; content_hash: string; accepted_at: string | null; expires_at: string | null; client_initials: string }

const ERRORS: Record<string, string> = {
  invalid_link: "Este link não é válido ou já foi usado. Peça um novo link ao estabelecimento.",
  link_expired: "Este link venceu. Peça um novo link ao estabelecimento.",
  already_answered: "Este documento já foi respondido.",
  stale_version: "O documento mudou depois que você abriu. Recarregue a página.",
  name_mismatch: "O nome não confere com o cadastro. Digite seu nome completo, como está no estabelecimento.",
};
const errorText = (m = "") => ERRORS[Object.keys(ERRORS).find((k) => m.includes(k)) ?? ""] ?? "Não foi possível concluir. Tente de novo.";

export default function PublicDocument() {
  const { token = "" } = useParams();
  const [name, setName] = useState("");
  const [agree, setAgree] = useState(false);
  const [declining, setDeclining] = useState(false);
  const [reason, setReason] = useState("");
  const q = useQuery({
    queryKey: ["public-doc", token], retry: false, staleTime: Infinity,
    queryFn: async () => { const r = await callRpc<PublicDoc>(supabase, "docs_public_get", { p_token: token }); if (r.error) throw new Error(r.error.message ?? ""); return r.data!; },
  });
  const answer = useMutation({
    mutationFn: async (accept: boolean) => {
      const r = await callRpc<{ status: string; at: string }>(supabase, "docs_public_answer", {
        p_token: token, p_hash: q.data!.content_hash, p_accept: accept, p_name: name, p_ip: null,
        p_user_agent: navigator.userAgent.slice(0, 400), p_reason: accept ? null : reason || null,
      });
      if (r.error) throw new Error(r.error.message ?? "");
      return r.data!;
    },
  });
  const done = answer.data;
  return (
    <main className="min-h-screen bg-surface-1 px-4 py-10">
      <div className="mx-auto max-w-2xl">
        {q.isLoading ? <p role="status" className="text-center text-muted-foreground">Carregando documento…</p>
        : q.isError ? <div role="alert" className="rounded-2xl border bg-card p-6 text-center"><FileText className="mx-auto mb-3 h-8 w-8 text-muted-foreground" aria-hidden /><p>{errorText((q.error as Error).message)}</p></div>
        : done ? (
          <div role="status" className="rounded-2xl border bg-card p-6 text-center">
            {done.status === "accepted" ? <CheckCircle2 className="mx-auto mb-3 h-10 w-10 text-success" aria-hidden /> : <XCircle className="mx-auto mb-3 h-10 w-10 text-muted-foreground" aria-hidden />}
            <h1 className="text-xl font-semibold">{done.status === "accepted" ? "Documento aceito" : "Recusa registrada"}</h1>
            <p className="mt-2 text-muted-foreground">{q.data!.salon} recebeu sua resposta em {format(parseISO(done.at), "dd/MM/yyyy 'às' HH:mm")}. Você pode fechar esta página.</p>
          </div>
        ) : (
          <article className="rounded-2xl border bg-card p-6 shadow-sm md:p-8" aria-labelledby="doc-title">
            <p className="text-sm font-medium text-primary">{q.data!.salon}</p>
            <h1 id="doc-title" className="mt-1 text-2xl font-bold tracking-tight">{q.data!.title}</h1>
            <p className="mt-1 text-sm text-muted-foreground">Para: {q.data!.client_initials}</p>
            <div className="mt-6 whitespace-pre-wrap rounded-xl bg-muted/50 p-4 text-[15px] leading-relaxed">{q.data!.body}</div>
            <p className="mt-3 break-all text-xs text-muted-foreground">Código de integridade do texto: {q.data!.content_hash}</p>
            {q.data!.status !== "sent" ? <p className="mt-6 font-medium">{errorText("already_answered")}</p> : (
              <form className="mt-6 space-y-4" onSubmit={(e) => { e.preventDefault(); answer.mutate(!declining); }}>
                <div className="space-y-1"><Label htmlFor="doc-name">Seu nome completo</Label>
                  <Input id="doc-name" autoComplete="name" maxLength={160} value={name} onChange={(e) => setName(e.target.value)} required /></div>
                {declining ? (
                  <div className="space-y-1"><Label htmlFor="doc-reason">Motivo da recusa (opcional)</Label>
                    <Textarea id="doc-reason" maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} /></div>
                ) : (
                  <label className="flex items-start gap-3 text-sm">
                    <input type="checkbox" className="mt-1 h-4 w-4" checked={agree} onChange={(e) => setAgree(e.target.checked)} />
                    Li e concordo com o documento acima. Entendo que este aceite fica registrado com a data, o meu nome e o código de integridade do texto.
                  </label>
                )}
                {answer.isError && <p role="alert" className="text-sm text-destructive">{errorText((answer.error as Error).message)}</p>}
                <div className="flex flex-col gap-2 sm:flex-row">
                  <Button type="submit" className="h-11" disabled={name.trim().length < 3 || (!declining && !agree) || answer.isPending}>
                    {declining ? "Confirmar recusa" : "Aceitar documento"}</Button>
                  <Button type="button" variant="ghost" className="h-11" onClick={() => { setDeclining(!declining); answer.reset(); }}>
                    {declining ? "Voltar para aceitar" : "Não concordo"}</Button>
                </div>
              </form>
            )}
          </article>
        )}
      </div>
    </main>
  );
}
