// Perfil operacional (onboarding etapa 2): perguntas, respostas e o efeito em módulos.
import type { ProfileQuestion, Segment } from "./catalog";
import { MODULE_BY_KEY } from "./modules";
import { defaultOverrides } from "./resolve";

export type BillingModel = "avulso" | "pacotes" | "mensalidade" | "misto";
export type OperationalProfile = Partial<Record<Exclude<ProfileQuestion, "billing_model">, boolean>> & { billing_model?: BillingModel };

export const QUESTION_TEXT: Record<ProfileQuestion, string> = {
  team: "Você tem equipe (mais de uma pessoa atendendo)?",
  physical: "Possui estabelecimento físico?",
  home_service: "Atende em domicílio?",
  remote: "Faz atendimento remoto (on-line)?",
  multi_unit: "Tem mais de uma unidade?",
  shared_resources: "Usa salas, cadeiras ou equipamentos compartilhados?",
  group_sessions: "Atende em turmas ou grupos?",
  billing_model: "Como você cobra?",
  records: "Precisa registrar prontuário ou ficha técnica dos atendimentos?",
  insurance: "Trabalha com convênios?",
  sells_products: "Vende produtos?",
};

export const BILLING_OPTIONS: { value: BillingModel; label: string }[] = [
  { value: "avulso", label: "Por atendimento" },
  { value: "pacotes", label: "Pacotes de sessões" },
  { value: "mensalidade", label: "Mensalidade/plano" },
  { value: "misto", label: "Um pouco de cada" },
];

/** Overrides de módulo a partir do segmento + respostas. Só liga o que existe; o resto o dono ajusta depois. */
export function overridesFromProfile(segment: Segment, p: OperationalProfile): { key: string; enabled: boolean }[] {
  const map = new Map(defaultOverrides(segment).map((o) => [o.key, o.enabled]));
  const set = (key: string, enabled: boolean) => { if (MODULE_BY_KEY[key] && !MODULE_BY_KEY[key].core) map.set(key, enabled); };
  if (p.multi_unit === true) set("multiunidades", true);
  if (p.multi_unit === false && !segment.modules.includes("multiunidades")) map.delete("multiunidades");
  if (p.sells_products === true) set("produtos", true);
  if (p.sells_products === false && segment.modules.includes("produtos")) set("produtos", false);
  if (p.shared_resources === true) set("recursos", true);
  if (p.group_sessions === true) set("turmas", true);
  if (p.billing_model === "pacotes" || p.billing_model === "misto") set("pacotes", true);
  if (p.billing_model === "mensalidade" || p.billing_model === "misto") set("matriculas", true);
  if (p.records === true) set(segment.regulated ? "prontuario" : "formularios", true);
  if (p.insurance === true) set("convenios", true);
  return [...map].map(([key, enabled]) => ({ key, enabled }));
}

/** Só as perguntas pertinentes ao segmento. */
export const questionsFor = (segment: Segment): ProfileQuestion[] => segment.questions;
