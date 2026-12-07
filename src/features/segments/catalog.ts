// Catálogo de segmentos (24 + "Outros serviços"), agrupados em 7 famílias comerciais.
// Famílias são classificações comerciais dentro do Agenda Fácil 365, não aplicativos separados.
// Novos segmentos que só combinam módulos existentes podem ser criados pelo Super Admin no banco (business_segments);
// este arquivo é o seed versionado e o padrão quando o banco não responde.

export type FamilyKey = "dental" | "health" | "beauty" | "pet" | "fitness" | "auto" | "business";

export interface Family { key: FamilyKey; label: string; description: string }

export const FAMILIES: Family[] = [
  { key: "dental", label: "365 Dental", description: "Clínicas e consultórios odontológicos." },
  { key: "health", label: "365 Health", description: "Saúde, terapias e bem-estar." },
  { key: "beauty", label: "365 Beauty", description: "Beleza, estética e cuidados pessoais." },
  { key: "pet", label: "365 Pet", description: "Veterinária, banho e tosa." },
  { key: "fitness", label: "365 Fitness", description: "Treino, pilates e academias." },
  { key: "auto", label: "365 Auto", description: "Estética automotiva e oficinas." },
  { key: "business", label: "365 Business", description: "Consultorias, aulas, fotografia, serviços e espaços." },
];

/** Palavras que mudam por segmento. Padrão = experiência atual do salão. */
export interface Terminology {
  client: string; clients: string;
  professional: string; professionals: string;
  appointment: string; appointments: string;
  service: string; services: string;
}

export const DEFAULT_TERMS: Terminology = {
  client: "Cliente", clients: "Clientes",
  professional: "Profissional", professionals: "Profissionais",
  appointment: "Agendamento", appointments: "Agendamentos",
  service: "Serviço", services: "Serviços",
};

/** Pergunta do perfil operacional (onboarding etapa 2). */
export type ProfileQuestion =
  | "team" | "physical" | "home_service" | "remote" | "multi_unit" | "shared_resources"
  | "group_sessions" | "billing_model" | "records" | "insurance" | "sells_products";

export interface Segment {
  key: string;
  family: FamilyKey;
  label: string;
  description: string;
  /** Nome do ícone Lucide (renderizado por SegmentIcon). */
  icon: string;
  keywords: string;
  /** Módulos sugeridos além do núcleo. Os planejados/restritos ficam registrados e só ativam quando disponíveis. */
  modules: string[];
  terms?: Partial<Terminology>;
  /** Perguntas pertinentes no onboarding (as demais são ocultadas). */
  questions: ProfileQuestion[];
  /** Saúde/regulado: desliga cupons, indicação, fidelidade e galeria pública por padrão (§24 da missão). */
  regulated?: boolean;
  /** Serviços sugeridos. SEMPRE marcados como sugestão; preço 0 = o dono define (nunca inventamos preço real). */
  starterServices: { name: string; duration: number; icon?: string }[];
}

const base = ["financeiro", "whatsapp", "avaliacoes", "lista_espera"];
const beauty = [...base, "retornos", "pacotes", "cupons", "produtos", "fidelidade", "marketing", "galeria", "recursos", "estoque", "comandas"];
const health = ["financeiro", "whatsapp", "lista_espera", "retornos", "pacotes", "formularios", "documentos", "prontuario", "recursos"];
const patient: Partial<Terminology> = { client: "Paciente", clients: "Pacientes", appointment: "Consulta", appointments: "Consultas", service: "Procedimento", services: "Procedimentos" };
const student: Partial<Terminology> = { client: "Aluno", clients: "Alunos", appointment: "Aula", appointments: "Aulas", professional: "Instrutor", professionals: "Instrutores" };
const Q_HEALTH: ProfileQuestion[] = ["team", "physical", "remote", "multi_unit", "shared_resources", "billing_model", "records", "insurance"];
const Q_SERVICE: ProfileQuestion[] = ["team", "physical", "home_service", "multi_unit", "shared_resources", "billing_model", "sells_products"];

export const SEGMENTS: Segment[] = [
  // 365 Dental
  { key: "odontologia", family: "dental", label: "Odontologia", description: "Clínicas e consultórios odontológicos de todas as especialidades.", icon: "Smile", keywords: "dentista odonto ortodontia implante clinica dentaria", modules: [...health, "orcamentos", "odontograma", "convenios", "estoque"], terms: { ...patient, professional: "Dentista", professionals: "Dentistas" }, questions: Q_HEALTH, regulated: true, starterServices: [{ name: "Avaliação odontológica", duration: 30, icon: "🦷" }, { name: "Limpeza (profilaxia)", duration: 45, icon: "🦷" }, { name: "Restauração", duration: 60, icon: "🦷" }, { name: "Manutenção ortodôntica", duration: 30, icon: "🦷" }] },
  // 365 Health
  { key: "clinica_medica", family: "health", label: "Clínicas médicas", description: "Consultórios e clínicas de diversas especialidades.", icon: "Stethoscope", keywords: "medico clinica consultorio consulta exame", modules: [...health, "recepcao", "convenios"], terms: { ...patient, professional: "Médico", professionals: "Médicos" }, questions: Q_HEALTH, regulated: true, starterServices: [{ name: "Consulta", duration: 30, icon: "🩺" }, { name: "Retorno", duration: 20, icon: "🩺" }] },
  { key: "estetica_avancada", family: "beauty", label: "Estética avançada", description: "Estética facial e corporal, depilação a laser e procedimentos autorizados.", icon: "Sparkles", keywords: "estetica facial corporal laser harmonizacao drenagem", modules: [...beauty, "formularios", "documentos", "prontuario"], terms: { service: "Procedimento", services: "Procedimentos" }, questions: [...Q_SERVICE, "records"], regulated: true, starterServices: [{ name: "Avaliação estética", duration: 30, icon: "🧖‍♀️" }, { name: "Limpeza de pele", duration: 60, icon: "🧖‍♀️" }, { name: "Drenagem linfática", duration: 50, icon: "🦵" }] },
  { key: "psicologia", family: "health", label: "Psicologia", description: "Atendimento psicológico presencial e on-line.", icon: "Brain", keywords: "psicologo terapia sessao psicoterapia", modules: ["financeiro", "whatsapp", "pacotes", "formularios", "documentos", "prontuario"], terms: { ...patient, appointment: "Sessão", appointments: "Sessões", professional: "Psicólogo(a)", professionals: "Psicólogos(as)", service: "Atendimento", services: "Atendimentos" }, questions: ["team", "physical", "remote", "billing_model", "records", "insurance"], regulated: true, starterServices: [{ name: "Sessão individual", duration: 50, icon: "🧠" }, { name: "Primeira sessão (acolhimento)", duration: 50, icon: "🧠" }] },
  { key: "fisioterapia", family: "health", label: "Fisioterapia", description: "Avaliação funcional, sessões e reavaliações.", icon: "Activity", keywords: "fisio reabilitacao pilates clinico rpg", modules: [...health, "convenios"], terms: { ...patient, appointment: "Sessão", appointments: "Sessões", professional: "Fisioterapeuta", professionals: "Fisioterapeutas" }, questions: Q_HEALTH, regulated: true, starterServices: [{ name: "Avaliação fisioterapêutica", duration: 60, icon: "🦴" }, { name: "Sessão de fisioterapia", duration: 50, icon: "🦴" }] },
  { key: "nutricao", family: "health", label: "Nutrição", description: "Avaliação nutricional, plano alimentar e acompanhamento.", icon: "Apple", keywords: "nutricionista dieta plano alimentar", modules: ["financeiro", "whatsapp", "retornos", "pacotes", "formularios", "documentos", "prontuario"], terms: { ...patient, professional: "Nutricionista", professionals: "Nutricionistas" }, questions: ["team", "physical", "remote", "billing_model", "records", "insurance"], regulated: true, starterServices: [{ name: "Consulta nutricional", duration: 60, icon: "🥗" }, { name: "Retorno", duration: 30, icon: "🥗" }] },
  { key: "podologia", family: "health", label: "Podologia", description: "Cuidados com os pés, procedimentos e manutenção.", icon: "Footprints", keywords: "podologo pes unha encravada", modules: [...health, "estoque"], terms: { ...patient, professional: "Podólogo(a)", professionals: "Podólogos(as)" }, questions: Q_HEALTH, regulated: true, starterServices: [{ name: "Avaliação podológica", duration: 30, icon: "👣" }, { name: "Podologia (procedimento)", duration: 45, icon: "👣" }] },
  { key: "massoterapia", family: "health", label: "Massoterapia", description: "Massagens terapêuticas e relaxantes.", icon: "HandHeart", keywords: "massagem massoterapeuta relaxante spa", modules: ["financeiro", "whatsapp", "retornos", "pacotes", "cupons", "fidelidade", "avaliacoes", "formularios", "recursos", "estoque"], terms: { appointment: "Sessão", appointments: "Sessões", professional: "Massoterapeuta", professionals: "Massoterapeutas" }, questions: Q_SERVICE, starterServices: [{ name: "Massagem relaxante", duration: 60, icon: "💆" }, { name: "Drenagem linfática", duration: 50, icon: "🦵" }] },
  // 365 Pet
  { key: "veterinaria", family: "pet", label: "Veterinária", description: "Consultas, vacinas, exames e internação.", icon: "PawPrint", keywords: "veterinario clinica pet animal vacina", modules: [...health, "pets", "estoque"], terms: { client: "Tutor", clients: "Tutores", professional: "Veterinário(a)", professionals: "Veterinários(as)", appointment: "Consulta", appointments: "Consultas" }, questions: Q_HEALTH, regulated: true, starterServices: [{ name: "Consulta veterinária", duration: 30, icon: "🐾" }, { name: "Vacinação", duration: 15, icon: "🐾" }] },
  { key: "pet_shop", family: "pet", label: "Pet shop", description: "Banho, tosa, leva e traz e venda de produtos.", icon: "Dog", keywords: "banho tosa petshop cachorro gato", modules: [...base, "pets", "pacotes", "produtos", "estoque", "fidelidade", "recursos", "retornos"], terms: { client: "Tutor", clients: "Tutores" }, questions: Q_SERVICE, starterServices: [{ name: "Banho", duration: 60, icon: "🛁" }, { name: "Banho e tosa", duration: 90, icon: "🐶" }] },
  // 365 Beauty
  { key: "salao_beleza", family: "beauty", label: "Salão de beleza", description: "Cabelo, coloração, tratamentos e serviços combinados.", icon: "Scissors", keywords: "salao cabeleireiro cabelo coloracao escova", modules: beauty, questions: Q_SERVICE, starterServices: [{ name: "Corte feminino", duration: 60, icon: "💇‍♀️" }, { name: "Escova", duration: 45, icon: "💁‍♀️" }, { name: "Coloração", duration: 120, icon: "🎨" }] },
  { key: "barbearia", family: "beauty", label: "Barbearia", description: "Corte, barba, combos, fila e clube de assinatura.", icon: "Scissors", keywords: "barbeiro barba corte masculino", modules: [...beauty, "matriculas"], terms: { professional: "Barbeiro", professionals: "Barbeiros" }, questions: Q_SERVICE, starterServices: [{ name: "Corte", duration: 30, icon: "💈" }, { name: "Barba", duration: 30, icon: "🧔" }, { name: "Corte + barba", duration: 60, icon: "💈" }] },
  { key: "manicure", family: "beauty", label: "Manicure e nail designer", description: "Unhas, alongamentos, manutenção e nail art.", icon: "Paintbrush", keywords: "manicure pedicure unha gel alongamento nail", modules: beauty, terms: { professional: "Manicure", professionals: "Manicures" }, questions: Q_SERVICE, starterServices: [{ name: "Manicure", duration: 45, icon: "💅" }, { name: "Pedicure", duration: 45, icon: "🦶" }, { name: "Alongamento em gel", duration: 120, icon: "💎" }] },
  { key: "tatuagem", family: "beauty", label: "Tatuagem e piercing", description: "Projetos, orçamento, sinal, sessões e retoques.", icon: "PenTool", keywords: "tatuador tattoo piercing estudio", modules: [...base, "orcamentos", "documentos", "formularios", "pacotes", "galeria", "estoque", "recursos"], terms: { appointment: "Sessão", appointments: "Sessões", professional: "Tatuador(a)", professionals: "Tatuadores(as)" }, questions: Q_SERVICE, starterServices: [{ name: "Avaliação de projeto", duration: 30, icon: "🖋️" }, { name: "Sessão de tatuagem", duration: 180, icon: "🖋️" }, { name: "Piercing", duration: 30, icon: "💍" }] },
  // 365 Fitness
  { key: "personal_trainer", family: "fitness", label: "Personal trainer", description: "Avaliação física, treinos e sessões individuais ou em grupo.", icon: "Dumbbell", keywords: "personal treino musculacao avaliacao fisica", modules: [...base, "pacotes", "matriculas", "turmas", "formularios"], terms: { ...student, professional: "Personal", professionals: "Personais" }, questions: ["team", "physical", "home_service", "remote", "group_sessions", "billing_model"], starterServices: [{ name: "Avaliação física", duration: 60, icon: "💪" }, { name: "Treino personalizado", duration: 60, icon: "💪" }] },
  { key: "pilates", family: "fitness", label: "Pilates", description: "Turmas, aparelhos, reposições e mensalidades.", icon: "PersonStanding", keywords: "pilates studio aparelho solo reposicao", modules: [...base, "pacotes", "matriculas", "turmas", "recursos", "formularios"], terms: student, questions: ["team", "physical", "multi_unit", "shared_resources", "group_sessions", "billing_model", "records"], starterServices: [{ name: "Aula experimental", duration: 50, icon: "🧘" }, { name: "Aula de pilates", duration: 50, icon: "🧘" }] },
  { key: "academia", family: "fitness", label: "Academia", description: "Matrículas, planos, check-in, turmas e frequência.", icon: "Dumbbell", keywords: "academia musculacao matricula aula coletiva", modules: [...base, "matriculas", "turmas", "recursos", "formularios", "produtos"], terms: student, questions: ["team", "multi_unit", "group_sessions", "billing_model", "sells_products"], starterServices: [{ name: "Avaliação física", duration: 45, icon: "💪" }, { name: "Aula coletiva", duration: 60, icon: "💪" }] },
  // 365 Auto
  { key: "estetica_automotiva", family: "auto", label: "Estética automotiva", description: "Lavagem, polimento, vitrificação e detalhamento.", icon: "Car", keywords: "lava jato lavagem polimento vitrificacao detalhamento", modules: [...base, "veiculos", "orcamentos", "ordens_servico", "recursos", "estoque", "pacotes", "fidelidade"], terms: { appointment: "Serviço agendado", appointments: "Serviços agendados" }, questions: Q_SERVICE, starterServices: [{ name: "Lavagem completa", duration: 60 }, { name: "Polimento", duration: 180 }, { name: "Higienização interna", duration: 120 }] },
  { key: "oficina", family: "auto", label: "Oficina mecânica", description: "Diagnóstico, orçamento, peças, ordem de serviço e garantia.", icon: "Wrench", keywords: "mecanico oficina revisao manutencao carro", modules: [...base, "veiculos", "orcamentos", "ordens_servico", "recursos", "estoque"], terms: { appointment: "Entrada", appointments: "Entradas", professional: "Mecânico", professionals: "Mecânicos" }, questions: Q_SERVICE, starterServices: [{ name: "Avaliação/diagnóstico", duration: 60 }, { name: "Revisão", duration: 120 }, { name: "Troca de óleo", duration: 45 }] },
  // 365 Business
  { key: "consultoria", family: "business", label: "Consultoria", description: "Reuniões, propostas, contratos, projetos e horas.", icon: "Briefcase", keywords: "consultor consultoria reuniao projeto assessoria", modules: [...base, "crm", "orcamentos", "documentos", "projetos"], terms: { appointment: "Reunião", appointments: "Reuniões", professional: "Consultor(a)", professionals: "Consultores(as)" }, questions: ["team", "physical", "remote", "multi_unit", "billing_model"], starterServices: [{ name: "Reunião de diagnóstico", duration: 60 }, { name: "Reunião de acompanhamento", duration: 60 }] },
  { key: "professor", family: "business", label: "Professores particulares", description: "Aulas individuais e em turma, frequência e mensalidades.", icon: "GraduationCap", keywords: "professor aula particular reforco idioma musica", modules: [...base, "pacotes", "matriculas", "turmas", "documentos"], terms: { ...student, professional: "Professor(a)", professionals: "Professores(as)" }, questions: ["team", "physical", "home_service", "remote", "group_sessions", "billing_model"], starterServices: [{ name: "Aula individual", duration: 60 }, { name: "Aula experimental", duration: 30 }] },
  { key: "fotografo", family: "business", label: "Fotógrafos", description: "Eventos, ensaios, contratos, sinal e entrega de galerias.", icon: "Camera", keywords: "fotografo ensaio evento casamento book", modules: [...base, "orcamentos", "documentos", "projetos", "galeria"], terms: { appointment: "Sessão", appointments: "Sessões", professional: "Fotógrafo(a)", professionals: "Fotógrafos(as)" }, questions: ["team", "physical", "home_service", "billing_model"], starterServices: [{ name: "Ensaio fotográfico", duration: 120 }, { name: "Cobertura de evento", duration: 240 }] },
  { key: "prestador_servicos", family: "business", label: "Prestadores de serviços", description: "Assistência técnica, limpeza, instalação e manutenção.", icon: "Hammer", keywords: "assistencia tecnica limpeza instalacao manutencao jardinagem", modules: [...base, "orcamentos", "ordens_servico", "estoque", "documentos"], terms: { appointment: "Visita", appointments: "Visitas", professional: "Técnico(a)", professionals: "Técnicos(as)" }, questions: ["team", "home_service", "multi_unit", "billing_model", "sells_products"], starterServices: [{ name: "Visita técnica", duration: 60 }, { name: "Manutenção", duration: 120 }] },
  { key: "locacao_espacos", family: "business", label: "Locação de espaços", description: "Salas, quadras, coworking, estúdios e auditórios.", icon: "Building2", keywords: "locacao sala quadra coworking estudio auditorio aluguel", modules: [...base, "recursos", "documentos", "pacotes"], terms: { client: "Locatário", clients: "Locatários", appointment: "Reserva", appointments: "Reservas", service: "Espaço", services: "Espaços", professional: "Responsável", professionals: "Responsáveis" }, questions: ["team", "multi_unit", "shared_resources", "billing_model"], starterServices: [{ name: "Reserva por hora", duration: 60 }] },
  // Modo personalizável
  { key: "outros", family: "business", label: "Outros serviços", description: "Monte a configuração do seu jeito: nomes, módulos e regras.", icon: "Settings2", keywords: "outro personalizado diferente", modules: base, questions: ["team", "physical", "home_service", "remote", "multi_unit", "shared_resources", "group_sessions", "billing_model", "sells_products"], starterServices: [] },
];

export const SEGMENT_BY_KEY: Record<string, Segment> = Object.fromEntries(SEGMENTS.map((s) => [s.key, s]));

/** Busca sem acento por nome, descrição ou palavra-chave. */
export function searchSegments(query: string, list: Segment[] = SEGMENTS): Segment[] {
  const fold = (t: string) => t.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").trim();
  const q = fold(query);
  if (!q) return list;
  return list.filter((s) => fold(`${s.label} ${s.description} ${s.keywords}`).includes(q));
}

export const termsFor = (segmentKey: string | null | undefined): Terminology =>
  ({ ...DEFAULT_TERMS, ...(segmentKey ? SEGMENT_BY_KEY[segmentKey]?.terms : undefined) });
