// Somente demo/treinamento: documentos e termos (20261202002600) em memória, com as mesmas mensagens de erro do banco.
// Regras reais (texto congelado, hash, link de uso único, permissões) nas migrations e em tests/db/client-documents.test.cjs.
import { SALON_ID, type DemoDb, type DemoRow } from "./fixtures";

type R = { data: unknown; error: { message: string } | null };
const err = (message: string): R => ({ data: null, error: { message } });
const ok = (data: unknown): R => ({ data, error: null });

// Hash ilustrativo (a demo não calcula SHA-256 de verdade; o banco calcula).
const fakeHash = (s: string) => { let h = 0; for (const c of s) h = (Math.imul(h, 31) + c.charCodeAt(0)) | 0; return (Math.abs(h).toString(16).padStart(8, "0")).repeat(8); };

function seed(db: DemoDb) {
  if (db.doc_templates) return;
  const now = new Date().toISOString();
  db.doc_templates = [
    { id: "tpl-imagem", salon_id: SALON_ID, kind: "image_authorization", name: "Autorização de uso de imagem", version: 1, archived: false, updated_at: now,
      title: "Autorização de uso de imagem — {{cliente}}",
      body: "Eu, {{cliente}}, autorizo o {{estabelecimento}} a publicar fotos do meu atendimento de {{data}} nas redes sociais do estabelecimento, sem fins de venda de imagem. Posso revogar esta autorização a qualquer momento." },
    { id: "tpl-servico", salon_id: SALON_ID, kind: "service_contract", name: "Contrato de pacote", version: 2, archived: false, updated_at: now,
      title: "Contrato de pacote de serviços",
      body: "{{cliente}} contrata um pacote de serviços do {{estabelecimento}} em {{data}}. As sessões valem por 6 meses. Remarcações com 24 horas de antecedência." },
  ];
  db.client_documents = [];
}

function render(db: DemoDb, client: DemoRow | undefined, text: string) {
  return text.replace(/\{\{cliente\}\}/g, String(client?.name ?? "")).replace(/\{\{estabelecimento\}\}/g, "Studio Bella Demo")
    .replace(/\{\{data\}\}/g, new Date().toLocaleDateString("pt-BR")).replace(/\{\{[a-z_]+\}\}/g, "");
}

export function documentsDemoRpc(db: DemoDb, name: string, args: Record<string, unknown>): R | null {
  if (!name.startsWith("docs_")) return null;
  seed(db);
  const templates = db.doc_templates!, docs = db.client_documents!;
  if (name === "docs_public_get" || name === "docs_public_answer") return err("invalid_link"); // a demo não envia links reais
  if (args.p_salon !== SALON_ID) return err("forbidden");
  const client = (db.clients ?? []).find((c) => c.id === args.p_client);
  const log = (d: DemoRow, action: string, detail: string | null = null) => ((d.events as DemoRow[]).push({ action, at: new Date().toISOString(), detail }));

  if (name === "docs_list_templates") return ok([...templates].sort((a, b) => Number(a.archived) - Number(b.archived) || String(a.name).localeCompare(String(b.name))));
  if (name === "docs_save_template") {
    const title = String(args.p_title ?? "").trim(), body = String(args.p_body ?? "");
    if (title.length < 2 || body.trim().length < 10) return err("invalid_document");
    const t = args.p_template ? templates.find((x) => x.id === args.p_template) : null;
    if (args.p_template && !t) return err("template_not_found");
    if (t) { Object.assign(t, { kind: args.p_kind, name: args.p_name, title, body, version: Number(t.version) + 1, updated_at: new Date().toISOString() }); return ok({ id: t.id, version: t.version }); }
    const id = crypto.randomUUID();
    templates.push({ id, salon_id: SALON_ID, kind: args.p_kind, name: args.p_name, title, body, version: 1, archived: false, updated_at: new Date().toISOString() });
    return ok({ id, version: 1 });
  }
  if (name === "docs_archive_template") {
    const t = templates.find((x) => x.id === args.p_template); if (!t) return err("template_not_found");
    t.archived = args.p_archived !== false; return ok(t.archived);
  }
  if (name === "docs_list_for_client") {
    if (!client) return err("client_not_found");
    return ok(docs.filter((d) => d.client_id === args.p_client).sort((a, b) => String(b.created_at).localeCompare(String(a.created_at))));
  }
  if (name === "docs_issue") {
    if (!client) return err("client_not_found");
    const t = templates.find((x) => x.id === args.p_template && !x.archived); if (!t) return err("template_not_found");
    const title = render(db, client, String(t.title)), body = render(db, client, String(t.body));
    const d: DemoRow = { id: crypto.randomUUID(), client_id: client.id, kind: t.kind, title, body, content_hash: fakeHash(title + body), status: "draft",
      created_at: new Date().toISOString(), sent_at: null, accepted_at: null, accepted_name: null, token_expires_at: null, template_version: t.version, events: [] };
    log(d, "created"); docs.push(d);
    return ok(d.id);
  }
  const d = docs.find((x) => x.id === args.p_document);
  if (!d) return err("document_not_found");
  if (name === "docs_send") {
    if (!["draft", "sent"].includes(String(d.status))) return err("document_locked");
    const expires = new Date(Date.now() + 7 * 86400000).toISOString();
    log(d, d.status === "sent" ? "link_renewed" : "sent");
    Object.assign(d, { status: "sent", sent_at: d.sent_at ?? new Date().toISOString(), token_expires_at: expires });
    return ok({ token: "0".repeat(64), expires_at: expires });
  }
  if (name === "docs_cancel") {
    if (!["draft", "sent"].includes(String(d.status))) return err("document_locked");
    if (String(args.p_reason ?? "").trim().length < 3) return err("reason_required");
    d.status = "cancelled"; log(d, "cancelled", String(args.p_reason)); return ok(true);
  }
  return null;
}
