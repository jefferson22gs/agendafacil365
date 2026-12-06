// Dinheiro em centavos (inteiro), como no banco. Conversão de/para texto em reais sem ponto flutuante na soma.

/** 12345 → "R$ 123,45" */
export const brl = (cents: number | string | null | undefined) =>
  (Number(cents ?? 0) / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

/** "1.234,56" | "1234.56" | "1234" → 123456. Inválido → null. */
export function parseBRL(text: string): number | null {
  const t = text.trim().replace(/^R\$\s*/, "");
  if (!t) return null;
  // Último separador decimal (vírgula ou ponto com 1–2 dígitos depois); o resto é milhar.
  const m = t.match(/^(\d{1,3}(?:[.\s]\d{3})*|\d+)(?:[,.](\d{1,2}))?$/);
  if (!m) return null;
  const reais = Number(m[1].replace(/[.\s]/g, ""));
  const cents = Number((m[2] ?? "").padEnd(2, "0") || "0");
  const v = reais * 100 + cents;
  return Number.isSafeInteger(v) ? v : null;
}

/** Total de uma linha (quantidade × unitário − desconto), arredondado em centavos, nunca negativo. Igual ao banco. */
export const lineTotal = (qty: number, unit: number, discount = 0) => Math.max(Math.round(qty * unit) - discount, 0);
