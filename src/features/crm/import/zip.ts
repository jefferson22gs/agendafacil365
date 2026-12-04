// Leitor ZIP mínimo para .xlsx, sem dependência nova: diretório central + DecompressionStream("deflate-raw")
// (navegadores atuais e Node 18+). Só lê as entradas pedidas, com teto de tamanho descompactado contra "zip bomb".
// Fora do escopo: ZIP64, criptografia, arquivos divididos.

export const MAX_ENTRY_BYTES = 40 * 1024 * 1024;

const u16 = (b: Uint8Array, o: number) => b[o] | (b[o + 1] << 8);
const u32 = (b: Uint8Array, o: number) => (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)) >>> 0;

interface Entry { name: string; method: number; flags: number; compressed: number; size: number; local: number }

function centralDirectory(bytes: Uint8Array): Entry[] {
  const min = Math.max(0, bytes.length - 65_557);
  let eocd = -1;
  for (let i = bytes.length - 22; i >= min; i--) if (u32(bytes, i) === 0x06054b50) { eocd = i; break; }
  if (eocd < 0) throw new Error("Planilha inválida: não é um arquivo .xlsx.");
  const count = u16(bytes, eocd + 10), offset = u32(bytes, eocd + 16);
  if (count === 0xffff || offset === 0xffffffff) throw new Error("Planilha muito grande (ZIP64 não suportado).");
  const entries: Entry[] = [];
  const dec = new TextDecoder();
  let p = offset;
  for (let i = 0; i < count; i++) {
    if (p + 46 > bytes.length || u32(bytes, p) !== 0x02014b50) throw new Error("Planilha corrompida.");
    const nameLen = u16(bytes, p + 28), extra = u16(bytes, p + 30), comment = u16(bytes, p + 32);
    entries.push({
      flags: u16(bytes, p + 8), method: u16(bytes, p + 10), compressed: u32(bytes, p + 20), size: u32(bytes, p + 24),
      local: u32(bytes, p + 42), name: dec.decode(bytes.subarray(p + 46, p + 46 + nameLen)),
    });
    p += 46 + nameLen + extra + comment;
  }
  return entries;
}

async function inflateRaw(data: Uint8Array, max: number): Promise<Uint8Array> {
  const ds = new DecompressionStream("deflate-raw");
  const writer = ds.writable.getWriter();
  writer.write(data as unknown as BufferSource).catch(() => undefined);
  writer.close().catch(() => undefined);
  const reader = ds.readable.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.length;
      if (total > max) { await reader.cancel().catch(() => undefined); throw new Error("Planilha grande demais depois de descompactada."); }
      chunks.push(value);
    }
  } catch (e) {
    if (e instanceof Error && /grande demais/.test(e.message)) throw e;
    throw new Error("Planilha corrompida.");
  }
  const out = new Uint8Array(total);
  let o = 0;
  for (const c of chunks) { out.set(c, o); o += c.length; }
  return out;
}

/** Devolve o texto (UTF-8) das entradas pedidas que existirem no ZIP. */
export async function readZipTexts(bytes: Uint8Array, wanted: (name: string) => boolean, max = MAX_ENTRY_BYTES): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  const dec = new TextDecoder("utf-8");
  for (const e of centralDirectory(bytes)) {
    if (!wanted(e.name)) continue;
    if (e.flags & 1) throw new Error("Planilha protegida por senha não é suportada.");
    if (e.size > max) throw new Error("Planilha grande demais depois de descompactada.");
    const p = e.local;
    if (p + 30 > bytes.length || u32(bytes, p) !== 0x04034b50) throw new Error("Planilha corrompida.");
    const start = p + 30 + u16(bytes, p + 26) + u16(bytes, p + 28);
    const raw = bytes.subarray(start, start + e.compressed);
    if (raw.length !== e.compressed) throw new Error("Planilha corrompida.");
    const data = e.method === 0 ? raw : e.method === 8 ? await inflateRaw(raw, max) : null;
    if (!data) throw new Error("Compressão da planilha não suportada.");
    out.set(e.name, dec.decode(data));
  }
  return out;
}
