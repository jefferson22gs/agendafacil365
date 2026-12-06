import { SEGMENT_BY_KEY } from "./catalog";

// Segmento escolhido na landing antes do cadastro. Preferência local do navegador (não é dado do negócio);
// o assistente de onboarding só usa como pré-seleção e o dono confirma.
const KEY = "agendafacil365.chosenSegment";
const valid = (k: string | null | undefined): k is string => !!k && Object.prototype.hasOwnProperty.call(SEGMENT_BY_KEY, k);

export function rememberChosenSegment(key: string | null | undefined) {
  if (!valid(key)) return;
  try { localStorage.setItem(KEY, key); } catch { /* navegação privada: sem pré-seleção */ }
}

export function readChosenSegment(): string | null {
  try { const k = localStorage.getItem(KEY); return valid(k) ? k : null; } catch { return null; }
}
