// CNPJ numérico e alfanumérico (Receita Federal, a partir de jul/2026): 12 posições A–Z/0–9 + 2 dígitos verificadores.
// DV por módulo 11 com valor de cada caractere = código ASCII − 48. Mesma regra de public.cnpj_is_valid (o banco decide).
// Validar formato não comprova a situação cadastral na Receita.
export const cnpjNormalize = (v: string) => v.replace(/[^0-9A-Za-z]/g, "").toUpperCase();

export function cnpjIsValid(v: string): boolean {
  const c = cnpjNormalize(v);
  if (!/^[0-9A-Z]{12}[0-9]{2}$/.test(c) || /^(.)\1{13}$/.test(c)) return false;
  const val = (ch: string) => ch.charCodeAt(0) - 48;
  const dv = (len: number, w: number[]) => { let s = 0; for (let i = 0; i < len; i++) s += val(c[i]) * w[i]; const r = s % 11; return r < 2 ? 0 : 11 - r; };
  const d1 = dv(12, [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2]);
  const d2 = dv(13, [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2]);
  return Number(c[12]) === d1 && Number(c[13]) === d2;
}

export function cnpjFormat(v: string | null | undefined): string {
  const c = cnpjNormalize(v ?? "");
  return c.length === 14 ? `${c.slice(0, 2)}.${c.slice(2, 5)}.${c.slice(5, 8)}/${c.slice(8, 12)}-${c.slice(12)}` : c;
}
