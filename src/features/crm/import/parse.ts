// Importação de clientes do CRM: leitura de CSV, XLSX e VCF no navegador, mapeamento de colunas e montagem das linhas.
// O navegador só lê e normaliza (telefone E.164, data AAAA-MM-DD). Quem decide novo/já cadastrado/ambíguo/conflito
// e quem grava é o banco (crm_import_preview / crm_import_clients em 20261202001900_crm_import.sql).
import Papa from "papaparse";
import { parseVcf } from "@/features/whatsapp/contacts/parse";
import { normalizePhone } from "@/features/whatsapp/contacts/phone";
import { readXlsx, type SheetRow } from "./xlsx";

export type Source = "csv" | "xlsx" | "vcf";
export type Field = "name" | "phone" | "email" | "birth_date" | "notes";
export type Mapping = Record<Field, string>;
export type Status = "new" | "existing" | "ambiguous" | "conflict" | "duplicate_in_file" | "invalid";

export const MAX_FILE_BYTES = 5 * 1024 * 1024;
export const MAX_ROWS = 5000;
/** Linhas por chamada de RPC (o banco aceita 1 a 1000). */
export const CHUNK = 1000;
export const FIELDS: Field[] = ["name", "phone", "email", "birth_date", "notes"];
export const FIELD_LABEL: Record<Field, string> = {
  name: "Nome", phone: "Telefone", email: "E-mail", birth_date: "Data de nascimento", notes: "Observações",
};

export interface ImportTable { source: Source; fileName: string; headers: string[]; rows: (SheetRow & { error?: string })[] }
export interface ImportRow {
  row: number; name: string; phone: string | null; email: string | null; birth_date: string | null; notes: string | null;
  rawPhone: string; localReason?: string;
}
export interface ServerResult { row: number; status: Status; reason: string | null; client_id: string | null; client_name: string | null }
export interface PreviewItem extends ImportRow { status: Status; reason: string | null; clientId: string | null; clientName: string | null; selected: boolean }

export const STATUS_LABEL: Record<Status, string> = {
  new: "Novo", existing: "Já cadastrado", ambiguous: "Ambíguo", conflict: "Conflito", duplicate_in_file: "Repetido no arquivo", invalid: "Inválido",
};
export const REASON_TEXT: Record<string, string> = {
  invalid_row: "Linha ilegível.",
  invalid_name: "Nome ausente ou com mais de 120 caracteres.",
  missing_contact: "Informe telefone ou e-mail.",
  invalid_phone: "Telefone inválido. Inclua DDD (e país, se não for do Brasil).",
  invalid_email: "E-mail inválido.",
  invalid_birth_date: "Data de nascimento inválida (use DD/MM/AAAA).",
  invalid_notes: "Observações com mais de 2.000 caracteres.",
  duplicate_in_file: "Mesmo telefone ou e-mail de uma linha anterior do arquivo.",
  phone_shared: "Telefone de mais de um cliente cadastrado. Confira antes; não será importado.",
  email_shared: "E-mail de mais de um cliente cadastrado. Confira antes; não será importado.",
  phone_email_mismatch: "Telefone de um cliente e e-mail de outro. Não será importado.",
  already_exists: "Cliente já cadastrado; nada foi alterado.",
  vcard: "Contato do vCard ilegível.",
};

const label = (v: string) => v.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z]/g, "");
const ALIASES: Record<Field, string[]> = {
  name: ["nome", "name", "nomecompleto", "fullname", "cliente", "nomedocliente", "contato"],
  phone: ["telefone", "phone", "celular", "whatsapp", "mobile", "fone", "tel", "telefonecelular", "numero"],
  email: ["email", "mail", "emailaddress", "correioeletronico"],
  birth_date: ["nascimento", "datanascimento", "datadenascimento", "aniversario", "birthday", "birthdate", "dtnasc", "dtnascimento"],
  notes: ["observacoes", "observacao", "obs", "notas", "notes", "anotacoes", "nota"],
};

export function detectMapping(headers: string[]): Mapping {
  const used = new Set<string>();
  const out = {} as Mapping;
  for (const f of FIELDS) {
    const h = headers.find((x) => !used.has(x) && ALIASES[f].includes(label(x))) ?? "";
    if (h) used.add(h);
    out[f] = h;
  }
  return out;
}

export function decodeText(bytes: Uint8Array): string {
  let text: string;
  try { text = new TextDecoder("utf-8", { fatal: true }).decode(bytes); }
  catch { text = new TextDecoder("windows-1252").decode(bytes); }
  return text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
}

function uniqueHeaders(cells: string[]): string[] {
  const seen = new Map<string, number>();
  return cells.map((c, i) => {
    const base = c.trim() || `Coluna ${i + 1}`;
    const n = (seen.get(base) ?? 0) + 1;
    seen.set(base, n);
    return n === 1 ? base : `${base} (${n})`;
  });
}

function tableFromMatrix(source: Source, fileName: string, matrix: SheetRow[]): ImportTable {
  const [head, ...body] = matrix;
  if (!head) throw new Error("Arquivo vazio.");
  if (!body.length) throw new Error("O arquivo só tem o cabeçalho; nenhuma linha de cliente.");
  if (body.length > MAX_ROWS) throw new Error(`Limite de ${MAX_ROWS.toLocaleString("pt-BR")} linhas por arquivo.`);
  return { source, fileName, headers: uniqueHeaders(head.cells), rows: body };
}

export function readCsvTable(text: string, fileName = "clientes.csv"): ImportTable {
  const parsed = Papa.parse<string[]>(text, { header: false, skipEmptyLines: false, preview: MAX_ROWS + 2, dynamicTyping: false });
  if (parsed.errors.some((e) => e.type === "Quotes")) throw new Error("CSV inválido. Confira aspas, separadores e cabeçalhos.");
  const matrix: SheetRow[] = [];
  parsed.data.forEach((cells, i) => {
    if (Array.isArray(cells) && cells.some((c) => String(c ?? "").trim() !== "")) matrix.push({ row: i + 1, cells: cells.map((c) => String(c ?? "")) });
  });
  return tableFromMatrix("csv", fileName, matrix);
}

export function readVcfTable(text: string, fileName = "contatos.vcf"): ImportTable {
  const cards = parseVcf(text);
  if (cards.length > MAX_ROWS) throw new Error(`Limite de ${MAX_ROWS.toLocaleString("pt-BR")} contatos por arquivo.`);
  // BDAY e NOTE não são lidos pelo parser de contatos do WhatsApp; leitura própria, na mesma ordem dos cartões.
  const unfolded = text.replace(/\r\n?/g, "\n").replace(/=\n/g, "").replace(/\n[ \t]/g, "");
  const blocks = unfolded.split(/^BEGIN:VCARD$/im).slice(1);
  const prop = (block: string, name: string) => {
    const m = new RegExp(`^(?:[^:\\n]*\\.)?${name}(?:;[^:\\n]*)?:(.*)$`, "im").exec(block);
    return m ? m[1].replace(/\\n/gi, "\n").replace(/\\([,;\\])/g, "$1").trim() : "";
  };
  return {
    source: "vcf", fileName, headers: ["Nome", "Telefone", "E-mail", "Nascimento", "Observações"],
    rows: cards.map((c, i) => {
      const phone = c.phones.find((p) => normalizePhone(p)) ?? c.phones[0] ?? "";
      const block = blocks[i] ?? "";
      return { row: i + 1, cells: [c.name, phone, c.email ?? "", prop(block, "BDAY"), prop(block, "NOTE")], error: c.error ? "vcard" : undefined };
    }),
  };
}

export async function readImportFile(fileName: string, bytes: Uint8Array): Promise<ImportTable> {
  if (bytes.length > MAX_FILE_BYTES) throw new Error("Envie arquivo de até 5 MB.");
  if (/\.xlsx$/i.test(fileName)) return tableFromMatrix("xlsx", fileName, await readXlsx(bytes, MAX_ROWS + 1));
  if (/\.csv$/i.test(fileName)) return readCsvTable(decodeText(bytes), fileName);
  if (/\.vcf$/i.test(fileName)) return readVcfTable(decodeText(bytes), fileName);
  if (/\.xls$/i.test(fileName)) throw new Error("Planilha .xls antiga: salve como .xlsx ou .csv e envie de novo.");
  throw new Error("Formatos aceitos: CSV, XLSX e VCF.");
}

const validYmd = (y: number, m: number, d: number) => {
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
};
const ymd = (y: number, m: number, d: number) => `${String(y).padStart(4, "0")}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;

/** Data de nascimento → AAAA-MM-DD; "" = vazio; null = ilegível. Aceita DD/MM/AAAA, AAAA-MM-DD, AAAAMMDD (vCard) e número de série do Excel. */
export function parseBirthDate(raw: string, source: Source): string | "" | null {
  const v = raw.trim();
  if (!v) return "";
  if (/^--\d{2}-?\d{2}$/.test(v)) return ""; // vCard sem ano: não dá para guardar
  let m = /^(\d{4})-?(\d{2})-?(\d{2})(?:[T ].*)?$/.exec(v);
  if (m) return validYmd(+m[1], +m[2], +m[3]) ? ymd(+m[1], +m[2], +m[3]) : null;
  m = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})(?: .*)?$/.exec(v);
  if (m) return validYmd(+m[3], +m[2], +m[1]) ? ymd(+m[3], +m[2], +m[1]) : null;
  if (source === "xlsx" && /^\d{3,5}(\.\d+)?$/.test(v)) {
    const dt = new Date(Date.UTC(1899, 11, 30) + Math.floor(Number(v)) * 86_400_000);
    return ymd(dt.getUTCFullYear(), dt.getUTCMonth() + 1, dt.getUTCDate());
  }
  return null;
}

/** Mesma chave do banco (portal_phone_key) a partir do E.164: só dígitos, sem DDI 55. */
export const phoneKey = (e164: string) => { const d = e164.replace(/\D/g, ""); return (d.length === 12 || d.length === 13) && d.startsWith("55") ? d.slice(2) : d; };

export function buildRows(table: ImportTable, mapping: Mapping): ImportRow[] {
  if (!mapping.name || !table.headers.includes(mapping.name)) throw new Error("Escolha a coluna do nome.");
  if (!mapping.phone && !mapping.email) throw new Error("Escolha a coluna do telefone ou do e-mail.");
  const col = (f: Field) => (mapping[f] ? table.headers.indexOf(mapping[f]) : -1);
  const idx = Object.fromEntries(FIELDS.map((f) => [f, col(f)])) as Record<Field, number>;
  const cell = (r: SheetRow, f: Field) => (idx[f] >= 0 ? String(r.cells[idx[f]] ?? "").trim() : "");
  const seenPhone = new Set<string>(), seenEmail = new Set<string>();
  return table.rows.map((r) => {
    const rawPhone = cell(r, "phone");
    const phone = rawPhone ? (rawPhone.split(/[,;/|]/).map((p) => normalizePhone(p.trim())).find(Boolean) ?? null) : null;
    const email = cell(r, "email").toLowerCase() || null;
    const bd = parseBirthDate(cell(r, "birth_date"), table.source);
    const out: ImportRow = {
      row: r.row, name: cell(r, "name").replace(/\s+/g, " "), phone, email, birth_date: bd || null, notes: cell(r, "notes") || null, rawPhone,
    };
    if (r.error) out.localReason = r.error;
    else if (rawPhone && !phone) out.localReason = "invalid_phone";
    else if (bd === null) out.localReason = "invalid_birth_date";
    if (!out.localReason) {
      const pk = phone ? phoneKey(phone) : null;
      if ((pk && seenPhone.has(pk)) || (email && seenEmail.has(email))) out.localReason = "duplicate_in_file";
      if (pk) seenPhone.add(pk);
      if (email) seenEmail.add(email);
    }
    return out;
  });
}

/** Corpo enviado às RPCs (só linhas sem erro local). */
export const payload = (r: ImportRow) => ({ row: r.row, name: r.name, phone: r.phone, email: r.email, birth_date: r.birth_date, notes: r.notes });

export function chunks<T>(list: T[], size = CHUNK): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < list.length; i += size) out.push(list.slice(i, i + size));
  return out;
}

/** Junta a prévia do banco com os erros locais. Seleção inicial: só os novos. */
export function mergePreview(rows: ImportRow[], server: ServerResult[]): PreviewItem[] {
  const byRow = new Map(server.map((s) => [s.row, s]));
  return rows.map((r) => {
    if (r.localReason) {
      const status: Status = r.localReason === "duplicate_in_file" ? "duplicate_in_file" : "invalid";
      return { ...r, status, reason: r.localReason, clientId: null, clientName: null, selected: false };
    }
    const s = byRow.get(r.row);
    if (!s) return { ...r, status: "invalid", reason: "invalid_row", clientId: null, clientName: null, selected: false };
    return { ...r, status: s.status, reason: s.reason, clientId: s.client_id, clientName: s.client_name, selected: s.status === "new" };
  });
}

export const selectable = (p: PreviewItem, fillExisting: boolean) => p.status === "new" || (fillExisting && p.status === "existing");

export const countBy = (items: PreviewItem[]) => {
  const c = { new: 0, existing: 0, ambiguous: 0, conflict: 0, duplicate_in_file: 0, invalid: 0 } as Record<Status, number>;
  for (const i of items) c[i.status] += 1;
  return c;
};

export const errorText = (m = "") =>
  /forbidden|42501/.test(m) ? "Só quem administra o estabelecimento importa clientes."
  : /module_disabled/.test(m) ? "Ative o módulo CRM para importar clientes."
  : /invalid_rows|invalid_source/.test(m) ? "Arquivo sem linhas válidas para importar."
  : "Não foi possível concluir. Lotes já confirmados foram preservados; repetir não duplica clientes.";
