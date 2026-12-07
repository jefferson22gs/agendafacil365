// Contexto operacional: empresa com mais de um segmento (ex.: salão + pet shop) escolhe qual rotina ver.
// Regra pura (testada em tests/segments/context.test.cjs). Só filtra o que aparece; o banco continua autorizando tudo
// que a empresa tem (trocar de contexto nunca concede módulo nem esconde dado de outro jeito que não seja a navegação).
import { CORE_MODULES, MODULE_BY_KEY, withDependencies } from "./modules";
import { SEGMENT_BY_KEY } from "./catalog";
import type { TenantProfile } from "./resolve";

/** "all" = visão geral (tudo que a empresa tem). */
export type SegmentContext = "all" | string;

/** Módulos que valem para qualquer atividade da empresa (não pertencem a um segmento só). */
export const SHARED_MODULES = ["financeiro", "financeiro_completo", "whatsapp", "crm", "documentos", "multiunidades", "avaliacoes", "marketing"];

export function contextOptions(p: TenantProfile): { key: SegmentContext; label: string }[] {
  const segs = [p.primarySegment, ...p.secondarySegments].filter((k): k is string => !!k && !!SEGMENT_BY_KEY[k]);
  if (segs.length < 2) return [];
  return [{ key: "all", label: "Visão geral" }, ...segs.map((k) => ({ key: k, label: SEGMENT_BY_KEY[k].label }))];
}

/** Contexto válido para o perfil: se o segmento foi revogado, volta para a visão geral. */
export function normalizeContext(p: TenantProfile, ctx: SegmentContext | null | undefined): SegmentContext {
  if (!ctx || ctx === "all") return "all";
  return contextOptions(p).some((o) => o.key === ctx) ? ctx : "all";
}

/** Módulos visíveis no contexto: os do segmento escolhido (com dependências) ∩ ativos, mais núcleo e compartilhados ativos. */
export function contextModules(p: TenantProfile, active: Set<string>, ctx: SegmentContext): Set<string> {
  const c = normalizeContext(p, ctx);
  if (c === "all") return active;
  const own = new Set(withDependencies(SEGMENT_BY_KEY[c].modules.filter((k) => MODULE_BY_KEY[k])));
  // Liberações explícitas da empresa (Super Admin ou dono) continuam visíveis em qualquer contexto.
  p.moduleOverrides.filter((o) => o.enabled).forEach((o) => own.add(o.key));
  return new Set([...active].filter((k) => own.has(k) || CORE_MODULES.includes(k) || SHARED_MODULES.includes(k)));
}

const storageKey = (salonId: string) => `agendafacil365.context.${salonId}`;
export function loadContext(salonId: string | null): SegmentContext | null {
  if (!salonId) return null;
  try { return sessionStorage.getItem(storageKey(salonId)); } catch { return null; }
}
export function saveContext(salonId: string, ctx: SegmentContext) {
  try { sessionStorage.setItem(storageKey(salonId), ctx); } catch { /* sem armazenamento: vale só nesta tela */ }
  window.dispatchEvent(new CustomEvent(CONTEXT_EVENT, { detail: { salonId, ctx } }));
}
export const CONTEXT_EVENT = "agendafacil365:segment-context";
