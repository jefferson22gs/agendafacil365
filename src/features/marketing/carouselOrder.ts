// Ordem dos slides de segmento: sorteada UMA vez por sessão do navegador e mantida estável (re-render, resize,
// navegação, volta à página). Sem armazenamento disponível: ordem do catálogo (determinística).
// Testado em tests/segments/segment-carousel.test.cjs.

export const ORDER_KEY = "agendafacil365.segmentOrder.v1";

interface StorageLike { getItem(k: string): string | null; setItem(k: string, v: string): void }

/** Embaralhamento Fisher–Yates com uma fonte de inteiros aleatórios [0, n). */
export function shuffle<T>(items: readonly T[], randInt: (n: number) => number): T[] {
  const a = [...items];
  for (let i = a.length - 1; i > 0; i--) {
    const j = randInt(i + 1);
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

const cryptoRandInt = (n: number) => {
  const buf = new Uint32Array(1);
  crypto.getRandomValues(buf);
  return buf[0] % n;
};

/**
 * Ordem da sessão. Reaproveita a guardada se ela tiver exatamente os mesmos itens (catálogo mudou = sorteia de novo).
 * Qualquer falha de armazenamento devolve a ordem original, sem lançar.
 */
export function sessionOrder(keys: readonly string[], storage: StorageLike | null | undefined, randInt: (n: number) => number = cryptoRandInt): string[] {
  if (!storage) return [...keys];
  try {
    const saved = JSON.parse(storage.getItem(ORDER_KEY) ?? "null");
    if (Array.isArray(saved) && saved.length === keys.length && new Set(saved).size === keys.length && saved.every((k) => keys.includes(k))) {
      return saved as string[];
    }
    const fresh = shuffle(keys, randInt);
    storage.setItem(ORDER_KEY, JSON.stringify(fresh));
    return fresh;
  } catch {
    return [...keys];
  }
}

/** sessionStorage do navegador ou null (navegação privada, bloqueio, ambiente sem window). */
export function browserSessionStorage(): StorageLike | null {
  try {
    if (typeof window === "undefined") return null;
    const s = window.sessionStorage;
    const probe = "__af365_probe";
    s.setItem(probe, "1");
    s.removeItem(probe);
    return s;
  } catch {
    return null;
  }
}
