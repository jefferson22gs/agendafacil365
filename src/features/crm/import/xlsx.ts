// Leitura da PRIMEIRA aba de um .xlsx (Office Open XML) como matriz de textos, sem biblioteca nova e sem DOMParser
// (funciona igual no navegador e nos testes em Node). Valores calculados vêm do cache <v> salvo pelo Excel.
// Datas chegam como número de série; a conversão fica em parse.ts (coluna de nascimento).
import { readZipTexts } from "./zip";

export interface SheetRow { row: number; cells: string[] }
export const MAX_COLUMNS = 100;

const ENT: Record<string, string> = { lt: "<", gt: ">", amp: "&", quot: '"', apos: "'" };
export const xmlText = (s: string) =>
  s.replace(/&(#x[0-9a-fA-F]+|#[0-9]+|lt|gt|amp|quot|apos);/g, (_, e: string) =>
    e[0] === "#" ? String.fromCodePoint(e[1] === "x" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10)) : ENT[e])
   .replace(/_x([0-9a-fA-F]{4})_/g, (_, h: string) => String.fromCharCode(parseInt(h, 16)));

const attr = (attrs: string, name: string) => new RegExp(`(?:^|\\s)${name}="([^"]*)"`).exec(attrs)?.[1];
const texts = (xml: string) => {
  let out = "";
  for (const m of xml.replace(/<rPh\b[\s\S]*?<\/rPh>/g, "").matchAll(/<t\b[^>]*>([\s\S]*?)<\/t>|<t\b[^>]*\/>/g)) out += m[1] ?? "";
  return xmlText(out);
};
const colIndex = (ref: string) => {
  const letters = /^[A-Z]+/.exec(ref)?.[0] ?? "";
  let n = 0;
  for (const ch of letters) n = n * 26 + ch.charCodeAt(0) - 64;
  return n - 1;
};
const numberText = (v: string) => {
  if (!/e/i.test(v)) return v;
  const n = Number(v);
  return Number.isFinite(n) && Number.isInteger(n) && Math.abs(n) < 1e17 ? BigInt(n).toString() : v;
};

export function sharedStrings(xml: string | undefined): string[] {
  if (!xml) return [];
  return [...xml.matchAll(/<si\b[^>]*\/>|<si\b[^>]*>([\s\S]*?)<\/si>/g)].map((m) => texts(m[1] ?? ""));
}

export function sheetRows(xml: string, shared: string[], maxRows: number): SheetRow[] {
  const rows: SheetRow[] = [];
  let seq = 0;
  for (const m of xml.matchAll(/<row\b([^>]*?)(?:\/>|>([\s\S]*?)<\/row>)/g)) {
    const r = Number(attr(m[1], "r")) || seq + 1;
    seq = r;
    if (!m[2]) continue;
    const cells: string[] = [];
    let col = -1;
    for (const c of m[2].matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      const ref = attr(c[1], "r");
      col = ref ? colIndex(ref) : col + 1;
      if (col < 0 || col >= MAX_COLUMNS) continue;
      const t = attr(c[1], "t") ?? "n", body = c[2] ?? "";
      const v = /<v\b[^>]*>([\s\S]*?)<\/v>/.exec(body)?.[1];
      let value = "";
      if (t === "s") value = shared[Number(v)] ?? "";
      else if (t === "inlineStr") value = texts(/<is\b[^>]*>([\s\S]*?)<\/is>/.exec(body)?.[1] ?? "");
      else if (t === "b") value = v === "1" ? "VERDADEIRO" : "FALSO";
      else if (t === "e") value = "";
      else if (v !== undefined) value = t === "n" ? numberText(xmlText(v)) : xmlText(v);
      while (cells.length < col) cells.push("");
      cells[col] = value;
    }
    if (cells.some((x) => x.trim() !== "")) rows.push({ row: r, cells });
    if (rows.length > maxRows) throw new Error(`Limite de ${maxRows - 1} linhas por arquivo.`);
  }
  return rows;
}

/** Caminho da primeira aba (ordem do workbook), com queda para sheet1.xml. */
function firstSheetPath(workbook: string | undefined, rels: string | undefined): string {
  const rid = workbook && /<sheet\b[^>]*?\br:id="([^"]+)"/.exec(workbook)?.[1];
  if (rid && rels) {
    for (const m of rels.matchAll(/<Relationship\b([^>]*)\/?>/g)) {
      if (attr(m[1], "Id") !== rid) continue;
      const target = attr(m[1], "Target") ?? "";
      return target.startsWith("/") ? target.slice(1) : `xl/${target.replace(/^\.\//, "")}`;
    }
  }
  return "xl/worksheets/sheet1.xml";
}

export async function readXlsx(bytes: Uint8Array, maxRows: number): Promise<SheetRow[]> {
  const meta = await readZipTexts(bytes, (n) => n === "xl/workbook.xml" || n === "xl/_rels/workbook.xml.rels" || n === "xl/sharedStrings.xml");
  if (!meta.has("xl/workbook.xml")) throw new Error("Planilha inválida: envie um arquivo .xlsx do Excel, Google Planilhas ou LibreOffice.");
  const path = firstSheetPath(meta.get("xl/workbook.xml"), meta.get("xl/_rels/workbook.xml.rels"));
  const sheet = (await readZipTexts(bytes, (n) => n === path)).get(path);
  if (sheet === undefined) throw new Error("A primeira aba da planilha não foi encontrada.");
  return sheetRows(sheet, sharedStrings(meta.get("xl/sharedStrings.xml")), maxRows);
}
