import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { format, parseISO } from "date-fns";
import { toast } from "sonner";
import { Archive, Copy, FilePlus2, FileText, Link2, Send, XCircle } from "lucide-react";
import { AdminLayout } from "@/components/layouts/AdminLayout";
import { PageHeader, EmptyState } from "@/components/ui/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useAuth } from "@/hooks/useAuth";
import { supabase } from "@/integrations/supabase/client";
import { callRpc } from "@/lib/rpcFallback";

/**
 * Documentos e termos do cliente (RPCs docs_* da migration 20261202002600). O banco decide permissão, salão, módulo,
 * texto congelado e hash; esta tela só mostra e chama. O link de aceite aparece UMA vez (o banco guarda só o hash).
 */
type Kind = "consent" | "service_contract" | "image_authorization" | "pickup_authorization" | "receipt" | "other";
type Status = "draft" | "sent" | "accepted" | "declined" | "cancelled" | "expired";
interface Template { id: string; kind: Kind; name: string; version: number; archived: boolean; title: string; body: string; updated_at: string }
interface Doc {
  id: string; kind: Kind; title: string; status: Status; content_hash: string; created_at: string; sent_at: string | null;
  accepted_at: string | null; accepted_name: string | null; token_expires_at: string | null; template_version: number | null; body: string;
  events: { action: string; at: string; detail: string | null }[];
}

const KIND_LABEL: Record<Kind, string> = {
  consent: "Termo de consentimento", service_contract: "Contrato de serviço", image_authorization: "Autorização de uso de imagem",
  pickup_authorization: "Autorização de retirada", receipt: "Recibo", other: "Outro",
};
const STATUS: Record<Status, { label: string; variant: "default" | "secondary" | "outline" | "destructive" }> = {
  draft: { label: "Rascunho", variant: "outline" }, sent: { label: "Aguardando aceite", variant: "secondary" },
  accepted: { label: "Aceito", variant: "default" }, declined: { label: "Recusado", variant: "destructive" },
  cancelled: { label: "Cancelado", variant: "outline" }, expired: { label: "Link vencido", variant: "outline" },
};
const EVENT: Record<string, string> = {
  created: "Emitido", sent: "Link gerado", viewed: "Aberto pelo cliente", accepted: "Aceito", declined: "Recusado",
  cancelled: "Cancelado", expired: "Vencido", link_renewed: "Link renovado",
};
const PLACEHOLDERS = ["{{cliente}}", "{{estabelecimento}}", "{{data}}", "{{telefone}}", "{{email}}", "{{agendamento}}", "{{animal}}", "{{veiculo}}"];
const ERRORS: Record<string, string> = {
  forbidden: "Sem permissão para esta ação.", module_disabled: "O módulo Documentos não está ativo no seu estabelecimento.",
  invalid_document: "Revise o título (2 a 160 caracteres) e o texto (mínimo 10 caracteres).", template_not_found: "Modelo não encontrado.",
  client_not_found: "Cliente não encontrado.", document_locked: "Este documento não pode mais ser alterado.", reason_required: "Informe o motivo.",
  cross_tenant_crm: "O agendamento ou cadastro escolhido não é deste cliente.", duplicate: "Já existe um modelo com esse nome.",
};
const errorText = (m = "") => ERRORS[Object.keys(ERRORS).find((k) => m.includes(k)) ?? ""] ?? "Não foi possível concluir. Tente de novo.";
const dt = (s: string | null) => (s ? format(parseISO(s), "dd/MM/yyyy HH:mm") : "—");

async function rpc<T>(fn: string, args: Record<string, unknown>): Promise<T> {
  const r = await callRpc<T>(supabase, fn, args);
  if (r.error) throw new Error(r.error.message ?? "");
  return r.data as T;
}

function TemplateEditor({ salonId, template, onDone }: { salonId: string; template?: Template; onDone: () => void }) {
  const qc = useQueryClient();
  const [f, setF] = useState({ kind: template?.kind ?? ("consent" as Kind), name: template?.name ?? "", title: template?.title ?? "", body: template?.body ?? "" });
  const save = useMutation({
    mutationFn: () => rpc("docs_save_template", { p_salon: salonId, p_template: template?.id ?? null, p_kind: f.kind, p_name: f.name, p_title: f.title, p_body: f.body }),
    onSuccess: () => { toast.success(template ? "Nova versão do modelo salva. Documentos já emitidos não mudam." : "Modelo criado."); void qc.invalidateQueries({ queryKey: ["docs-templates", salonId] }); onDone(); },
    onError: (e: Error) => toast.error(errorText(e.message)),
  });
  const valid = f.name.trim().length >= 2 && f.title.trim().length >= 2 && f.body.trim().length >= 10;
  return (
    <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); if (valid) save.mutate(); }} aria-label={template ? `Editar ${template.name}` : "Novo modelo"}>
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="space-y-1"><Label htmlFor="tpl-name">Nome do modelo</Label>
          <Input id="tpl-name" maxLength={120} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} placeholder="Ex.: Termo de banho e tosa" /></div>
        <div className="space-y-1"><Label htmlFor="tpl-kind">Tipo</Label>
          <select id="tpl-kind" className="block h-10 w-full rounded-md border bg-background px-3 text-sm" value={f.kind} onChange={(e) => setF({ ...f, kind: e.target.value as Kind })}>
            {(Object.keys(KIND_LABEL) as Kind[]).map((k) => <option key={k} value={k}>{KIND_LABEL[k]}</option>)}
          </select></div>
      </div>
      <div className="space-y-1"><Label htmlFor="tpl-title">Título que o cliente vê</Label>
        <Input id="tpl-title" maxLength={160} value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} /></div>
      <div className="space-y-1"><Label htmlFor="tpl-body">Texto</Label>
        <Textarea id="tpl-body" rows={10} maxLength={30000} value={f.body} onChange={(e) => setF({ ...f, body: e.target.value })} />
        <p className="text-xs text-muted-foreground">Campos preenchidos sozinhos: {PLACEHOLDERS.join(" ")}. Campo sem dado fica em branco.</p>
      </div>
      <div className="flex gap-2">
        <Button type="submit" disabled={!valid || save.isPending}>{template ? "Salvar nova versão" : "Criar modelo"}</Button>
        <Button type="button" variant="ghost" onClick={onDone}>Cancelar</Button>
      </div>
    </form>
  );
}

function Templates({ salonId, isOwner }: { salonId: string; isOwner: boolean }) {
  const qc = useQueryClient();
  const [editing, setEditing] = useState<Template | "new" | null>(null);
  const q = useQuery({ queryKey: ["docs-templates", salonId], queryFn: () => rpc<Template[]>("docs_list_templates", { p_salon: salonId }) });
  const archive = useMutation({
    mutationFn: (t: Template) => rpc("docs_archive_template", { p_salon: salonId, p_template: t.id, p_archived: !t.archived }),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ["docs-templates", salonId] }),
    onError: (e: Error) => toast.error(errorText(e.message)),
  });
  if (q.isLoading) return <Skeleton className="h-32 rounded-xl" />;
  if (q.isError) return <p role="alert" className="text-sm text-destructive">{errorText((q.error as Error).message)}</p>;
  return (
    <div className="space-y-4" data-tour="docs-templates">
      {isOwner && (editing ? <Card><CardContent className="pt-6"><TemplateEditor salonId={salonId} template={editing === "new" ? undefined : editing} onDone={() => setEditing(null)} /></CardContent></Card>
        : <Button onClick={() => setEditing("new")}><FilePlus2 aria-hidden />Novo modelo</Button>)}
      {!q.data?.length ? <EmptyState icon={FileText} title="Nenhum modelo ainda" description="Crie um termo ou contrato para emitir aos clientes." />
        : <ul className="divide-y rounded-xl border bg-card">
          {q.data.map((t) => (
            <li key={t.id} className="flex flex-wrap items-center justify-between gap-2 p-4">
              <div className="min-w-0"><p className="font-medium">{t.name} {t.archived && <Badge variant="outline">Arquivado</Badge>}</p>
                <p className="text-sm text-muted-foreground">{KIND_LABEL[t.kind]} · versão {t.version} · atualizado em {dt(t.updated_at)}</p></div>
              {isOwner && <div className="flex gap-2">
                <Button size="sm" variant="outline" onClick={() => setEditing(t)}>Editar</Button>
                <Button size="sm" variant="ghost" onClick={() => archive.mutate(t)}><Archive aria-hidden />{t.archived ? "Reativar" : "Arquivar"}</Button>
              </div>}
            </li>
          ))}
        </ul>}
      {!isOwner && <p className="text-sm text-muted-foreground">Somente quem administra o estabelecimento cria e edita modelos.</p>}
    </div>
  );
}

function ClientDocuments({ salonId, clients }: { salonId: string; clients: { id: string; name: string }[] }) {
  const qc = useQueryClient();
  const [client, setClient] = useState("");
  const [template, setTemplate] = useState("");
  const [link, setLink] = useState<{ url: string; expires: string } | null>(null);
  const [cancel, setCancel] = useState<{ id: string; reason: string } | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const templates = useQuery({ queryKey: ["docs-templates", salonId], queryFn: () => rpc<Template[]>("docs_list_templates", { p_salon: salonId }) });
  const key = ["docs-client", salonId, client];
  const docs = useQuery({ queryKey: key, enabled: !!client, queryFn: () => rpc<Doc[]>("docs_list_for_client", { p_salon: salonId, p_client: client }) });
  const refresh = () => void qc.invalidateQueries({ queryKey: key });
  const fail = (e: Error) => toast.error(errorText(e.message));
  const issue = useMutation({
    mutationFn: () => rpc<string>("docs_issue", { p_salon: salonId, p_client: client, p_template: template, p_title: null, p_body: null }),
    onSuccess: () => { toast.success("Documento emitido como rascunho. Gere o link para o cliente aceitar."); setTemplate(""); refresh(); }, onError: fail,
  });
  const send = useMutation({
    mutationFn: (id: string) => rpc<{ token: string; expires_at: string }>("docs_send", { p_salon: salonId, p_document: id, p_days: 7 }),
    onSuccess: (r) => { setLink({ url: `${window.location.origin}/documento/${r.token}`, expires: r.expires_at }); refresh(); }, onError: fail,
  });
  const doCancel = useMutation({
    mutationFn: (c: { id: string; reason: string }) => rpc("docs_cancel", { p_salon: salonId, p_document: c.id, p_reason: c.reason }),
    onSuccess: () => { toast.success("Documento cancelado."); setCancel(null); refresh(); }, onError: fail,
  });
  const active = (templates.data ?? []).filter((t) => !t.archived);
  return (
    <div className="space-y-4" data-tour="docs-client">
      <div className="grid gap-3 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
        <div className="space-y-1"><Label htmlFor="doc-client">Cliente</Label>
          <select id="doc-client" className="block h-10 w-full rounded-md border bg-background px-3 text-sm" value={client} onChange={(e) => setClient(e.target.value)}>
            <option value="">Escolha o cliente</option>{clients.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select></div>
        <div className="space-y-1"><Label htmlFor="doc-template">Modelo</Label>
          <select id="doc-template" className="block h-10 w-full rounded-md border bg-background px-3 text-sm" value={template} onChange={(e) => setTemplate(e.target.value)} disabled={!client}>
            <option value="">Escolha o modelo</option>{active.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
          </select></div>
        <Button disabled={!client || !template || issue.isPending} onClick={() => issue.mutate()}><FilePlus2 aria-hidden />Emitir</Button>
      </div>
      {!active.length && <p className="text-sm text-muted-foreground">Crie um modelo na aba Modelos para emitir documentos.</p>}
      {client && (docs.isLoading ? <Skeleton className="h-24 rounded-xl" />
        : docs.isError ? <p role="alert" className="text-sm text-destructive">{errorText((docs.error as Error).message)}</p>
        : !docs.data?.length ? <p className="text-sm text-muted-foreground">Nenhum documento para este cliente.</p>
        : <ul className="space-y-3" aria-label="Documentos do cliente">
          {docs.data.map((d) => (
            <li key={d.id} className="rounded-xl border bg-card p-4">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="min-w-0"><p className="font-medium">{d.title}</p>
                  <p className="text-sm text-muted-foreground">{KIND_LABEL[d.kind]} · emitido em {dt(d.created_at)}{d.template_version ? ` · modelo v${d.template_version}` : ""}</p></div>
                <Badge variant={STATUS[d.status].variant}>{STATUS[d.status].label}</Badge>
              </div>
              {d.status === "accepted" && <p className="mt-2 text-sm">Aceito por <strong>{d.accepted_name}</strong> em {dt(d.accepted_at)}.</p>}
              <div className="mt-3 flex flex-wrap gap-2">
                {(d.status === "draft" || d.status === "sent" || d.status === "expired") && d.status !== "expired" &&
                  <Button size="sm" variant="outline" onClick={() => send.mutate(d.id)} disabled={send.isPending}><Send aria-hidden />{d.status === "draft" ? "Gerar link de aceite" : "Gerar novo link"}</Button>}
                {(d.status === "draft" || d.status === "sent") &&
                  <Button size="sm" variant="ghost" onClick={() => setCancel({ id: d.id, reason: "" })}><XCircle aria-hidden />Cancelar</Button>}
                <Button size="sm" variant="ghost" onClick={() => setOpen(open === d.id ? null : d.id)} aria-expanded={open === d.id}>{open === d.id ? "Ocultar" : "Ver texto e histórico"}</Button>
              </div>
              {open === d.id && <div className="mt-3 space-y-3">
                <pre className="max-h-64 overflow-auto whitespace-pre-wrap rounded-lg bg-muted p-3 text-sm font-sans">{d.body}</pre>
                <p className="break-all text-xs text-muted-foreground">Código de integridade (SHA-256): {d.content_hash}</p>
                <ol className="space-y-1 text-sm">{d.events.map((e, i) => <li key={i}>{dt(e.at)} · {EVENT[e.action] ?? e.action}{e.detail ? ` — ${e.detail}` : ""}</li>)}</ol>
              </div>}
            </li>
          ))}
        </ul>)}

      <Dialog open={!!link} onOpenChange={(o) => !o && setLink(null)}>
        <DialogContent>
          <DialogHeader><DialogTitle>Link de aceite gerado</DialogTitle>
            <DialogDescription>Envie ao cliente pelo canal de sua preferência. Por segurança, este link aparece só agora; se perder, gere outro.</DialogDescription></DialogHeader>
          <div className="flex gap-2"><Input readOnly value={link?.url ?? ""} aria-label="Link de aceite" onFocus={(e) => e.currentTarget.select()} />
            <Button variant="outline" onClick={() => { void navigator.clipboard?.writeText(link?.url ?? ""); toast.success("Link copiado."); }}><Copy aria-hidden />Copiar</Button></div>
          <p className="text-sm text-muted-foreground"><Link2 className="mr-1 inline h-4 w-4" aria-hidden />Vale até {link ? dt(link.expires) : ""}. Funciona uma vez só.</p>
          <DialogFooter><Button onClick={() => setLink(null)}>Concluir</Button></DialogFooter>
        </DialogContent>
      </Dialog>
      <Dialog open={!!cancel} onOpenChange={(o) => !o && setCancel(null)}>
        <DialogContent>
          <DialogHeader><DialogTitle>Cancelar documento</DialogTitle><DialogDescription>O documento continua no histórico, marcado como cancelado. O link deixa de funcionar.</DialogDescription></DialogHeader>
          <div className="space-y-1"><Label htmlFor="doc-cancel-reason">Motivo</Label>
            <Input id="doc-cancel-reason" maxLength={500} value={cancel?.reason ?? ""} onChange={(e) => setCancel(cancel && { ...cancel, reason: e.target.value })} /></div>
          <DialogFooter><Button variant="ghost" onClick={() => setCancel(null)}>Voltar</Button>
            <Button variant="destructive" disabled={(cancel?.reason.trim().length ?? 0) < 3 || doCancel.isPending} onClick={() => cancel && doCancel.mutate(cancel)}>Cancelar documento</Button></DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

export default function DocumentsPage() {
  const { user, roles } = useAuth();
  const staffSalon = roles.find((r) => r.salon_id && (r.role === "admin" || r.role === "professional"))?.salon_id;
  const salon = useQuery({
    queryKey: ["docs-salon", user?.id, staffSalon], enabled: !!user,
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
  const isOwner = !!salon.data && (salon.data.owner_id === user?.id || roles.some((r) => r.salon_id === salonId && r.role === "admin"));
  const clients = useQuery({
    queryKey: ["docs-clients", salonId], enabled: !!salonId,
    queryFn: async () => { const r = await supabase.from("clients").select("id, name").eq("salon_id", salonId!).order("name"); if (r.error) throw r.error; return r.data ?? []; },
  });
  const list = useMemo(() => clients.data ?? [], [clients.data]);
  return (
    <AdminLayout>
      <PageHeader title="Documentos" description="Termos, contratos e autorizações com texto fixo e aceite do cliente por link." />
      <p className="mb-6 max-w-3xl text-sm text-muted-foreground">O aceite por link é uma assinatura eletrônica simples, com registro de data, nome e código de integridade do texto. Não substitui assinatura com certificado digital (ICP-Brasil) quando a lei exigir.</p>
      {!salonId ? (salon.isLoading ? <Skeleton className="h-40 rounded-xl" /> : <p className="text-sm text-muted-foreground">Cadastre seu estabelecimento em Configurações.</p>) : (
        <Tabs defaultValue="clientes">
          <TabsList><TabsTrigger value="clientes">Por cliente</TabsTrigger><TabsTrigger value="modelos">Modelos</TabsTrigger></TabsList>
          <TabsContent value="clientes" className="pt-4"><ClientDocuments salonId={salonId} clients={list} /></TabsContent>
          <TabsContent value="modelos" className="pt-4"><Templates salonId={salonId} isOwner={isOwner} /></TabsContent>
        </Tabs>
      )}
    </AdminLayout>
  );
}
