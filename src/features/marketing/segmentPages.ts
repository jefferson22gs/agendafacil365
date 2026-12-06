// Conteúdo comercial das páginas de segmento. Fonte de verdade para o que é PROMETIDO: o catálogo de módulos
// (src/features/segments/modules.ts). Uma funcionalidade só aparece como "disponível" se o módulo dela estiver
// available/beta; planejados aparecem como "em desenvolvimento" e restritos (clínicos) como "em validação".
// Testado em tests/segments/segment-pages.test.cjs (slug único, textos próprios, nada prometido além do catálogo).
import { SEGMENT_BY_KEY } from "@/features/segments/catalog";
import { MODULE_BY_KEY } from "@/features/segments/modules";

export interface SegmentPage {
  slug: string;
  segment: string;
  /** H1 da página. */
  title: string;
  /** <title> (até ~60 caracteres). */
  seoTitle: string;
  /** meta description (até ~155 caracteres). */
  seoDescription: string;
  lead: string;
  /** Rotina do dia a dia, em passos curtos. */
  routine: string[];
  /** Benefícios ligados a módulos reais. */
  benefits: { module: string; text: string }[];
  faq: { q: string; a: string }[];
}

export type FeatureState = "available" | "soon" | "review";
export function featureState(module: string): FeatureState {
  const s = MODULE_BY_KEY[module]?.status;
  return s === "available" || s === "beta" ? "available" : s === "restricted" ? "review" : "soon";
}
export const FEATURE_LABEL: Record<FeatureState, string> = { available: "Disponível", soon: "Em desenvolvimento", review: "Em validação regulatória" };

const common = {
  trial: { q: "Posso testar antes de assinar?", a: "Sim. São 30 dias grátis com todas as funcionalidades liberadas, sem cartão de crédito." },
  multi: { q: "Atendo mais de um tipo de serviço. Funciona?", a: "Sim. Você escolhe um segmento principal e até cinco adicionais; o painel junta os módulos de cada um, sem misturar cadastros incompatíveis." },
};

export const SEGMENT_PAGES: SegmentPage[] = [
  {
    slug: "salao-de-beleza", segment: "salao_beleza", title: "Sistema para salão de beleza",
    seoTitle: "Sistema para salão de beleza | Agenda Fácil 365",
    seoDescription: "Agenda online, lembretes por WhatsApp, pacotes, fidelidade e retorno automático de procedimentos para salões de beleza. Teste grátis por 30 dias.",
    lead: "A cliente agenda pelo link, recebe o lembrete e volta na hora certa do retoque — sem você precisar lembrar de ninguém.",
    routine: ["Cliente escolhe serviço, profissional e horário pelo link", "Lembrete automático por WhatsApp e e-mail", "Recepção marca chegada e início do atendimento", "Retorno do retoque avisado sozinho no prazo certo"],
    benefits: [
      { module: "agenda", text: "Vários serviços no mesmo horário, com a duração somada no servidor." },
      { module: "retornos", text: "Retorno de coloração, escova e manutenção avisado automaticamente." },
      { module: "pacotes", text: "Pacotes com créditos de sessões controlados por cliente." },
      { module: "fidelidade", text: "Pontos, níveis e indicação para trazer a cliente de volta." },
      { module: "galeria", text: "Portfólio público de trabalhos (antes e depois autorizados)." },
      { module: "estoque", text: "Controle de cosméticos com lote e validade." },
    ],
    faq: [{ q: "Dá para controlar comissão da equipe?", a: "O financeiro mostra o faturamento por profissional. O cálculo completo de comissões com regras por serviço está em desenvolvimento." }, common.trial, common.multi],
  },
  {
    slug: "barbearia", segment: "barbearia", title: "Sistema para barbearia",
    seoTitle: "Sistema para barbearia com agenda e WhatsApp | Agenda Fácil 365",
    seoDescription: "Agenda online para barbearia, combos de corte e barba, lista de espera e lembretes no WhatsApp. App com a marca da sua barbearia.",
    lead: "Corte e barba agendados pelo link, cadeira cheia com a lista de espera e o cliente lembrado no WhatsApp.",
    routine: ["Cliente reserva corte, barba ou combo", "Horário cancelado vai para quem está na lista de espera", "Barbeiro vê a própria agenda no celular", "Lembrete do próximo corte no prazo combinado"],
    benefits: [
      { module: "lista_espera", text: "Horário cancelado oferecido automaticamente a quem espera." },
      { module: "pacotes", text: "Pacotes de cortes com saldo por cliente." },
      { module: "whatsapp", text: "Confirmação, lembrete e chatbot de agendamento no WhatsApp." },
      { module: "produtos", text: "Venda de pomadas e produtos com estoque simples." },
    ],
    faq: [{ q: "Tem fila por ordem de chegada?", a: "A recepção registra chegadas e chama pela ordem. A fila híbrida (agendado + avulso) com previsão de espera está em desenvolvimento." }, common.trial],
  },
  {
    slug: "estetica", segment: "estetica_avancada", title: "Sistema para clínica de estética",
    seoTitle: "Sistema para clínica de estética | Agenda Fácil 365",
    seoDescription: "Agenda por sala e equipamento, pacotes de sessões e retorno automático de procedimentos para clínicas de estética avançada.",
    lead: "Sala, equipamento e profissional reservados juntos — e a sessão seguinte avisada na data certa.",
    routine: ["Avaliação agendada com sala e equipamento", "Pacote de sessões com saldo por cliente", "Retorno de procedimento avisado automaticamente", "Termos e fotos privadas (em desenvolvimento)"],
    benefits: [
      { module: "recursos", text: "Sala, maca e equipamento reservados junto com o horário." },
      { module: "pacotes", text: "Protocolos vendidos como pacotes de sessões." },
      { module: "retornos", text: "Retorno de toxina, preenchimento e manutenção." },
      { module: "documentos", text: "Termos de consentimento e documentos do cliente." },
      { module: "prontuario", text: "Registro de procedimento com autoria e versões." },
    ],
    faq: [{ q: "Posso guardar fotos de antes e depois?", a: "A galeria pública existe para trabalhos autorizados. Fotos privadas de evolução estão em desenvolvimento e terão acesso restrito." }, common.trial],
  },
  {
    slug: "odontologia", segment: "odontologia", title: "Sistema para clínica odontológica",
    seoTitle: "Agenda para clínica odontológica | Agenda Fácil 365",
    seoDescription: "Agenda por consultório e cadeira, recepção com check-in e lembretes para clínicas odontológicas. Prontuário e odontograma em validação regulatória.",
    lead: "Consultórios organizados, paciente lembrado e recepção sem papel. Os módulos clínicos passam por validação antes de liberar.",
    routine: ["Paciente agenda pelo link ou pela recepção", "Cadeira e consultório reservados com o horário", "Check-in na recepção e painel de chamada", "Retorno de revisão avisado automaticamente"],
    benefits: [
      { module: "recursos", text: "Agenda por consultório, cadeira e equipamento." },
      { module: "recepcao", text: "Check-in, fila do dia e painel de chamada com iniciais." },
      { module: "retornos", text: "Revisões e manutenções lembradas no prazo." },
      { module: "orcamentos", text: "Orçamentos com aceite por item." },
      { module: "odontograma", text: "Odontograma e plano de tratamento." },
      { module: "convenios", text: "Convênios, autorizações e faturamento TISS." },
    ],
    faq: [{ q: "O prontuário já está disponível?", a: "Ainda não. Prontuário, odontograma e convênios estão em validação regulatória (CFO/LGPD) e só serão liberados após essa revisão." }, { q: "A recepção vê dados clínicos?", a: "Não. Mesmo quando liberados, os registros clínicos terão permissão própria, separada da recepção." }, common.trial],
  },
  {
    slug: "clinicas", segment: "clinica_medica", title: "Sistema de agenda para clínicas médicas",
    seoTitle: "Agenda para clínicas médicas | Agenda Fácil 365",
    seoDescription: "Agenda por especialidade e consultório, recepção com fila e lembretes para clínicas médicas. Prontuário em validação regulatória.",
    lead: "Recepção organizada, consultórios sem conflito de horário e pacientes avisados.",
    routine: ["Agendamento por especialidade e consultório", "Check-in e fila da recepção", "Painel de chamada sem expor nome completo", "Retornos avisados no prazo"],
    benefits: [
      { module: "recursos", text: "Consultórios e salas sem conflito de horário." },
      { module: "recepcao", text: "Fila do dia, tempo de espera e chamada." },
      { module: "lista_espera", text: "Encaixe automático de quem aguarda vaga." },
      { module: "prontuario", text: "Prontuário com autoria, versões e auditoria." },
    ],
    faq: [{ q: "Tem prescrição e atestado?", a: "Não neste momento. Documentos clínicos exigem fluxo próprio e validação regulatória antes de serem oferecidos." }, common.trial],
  },
  {
    slug: "psicologia", segment: "psicologia", title: "Agenda para psicólogos",
    seoTitle: "Agenda para psicólogos e psicoterapeutas | Agenda Fácil 365",
    seoDescription: "Agenda online, lembretes discretos e pacotes de sessões para psicólogos. Sem promoções na experiência do paciente.",
    lead: "Sessões organizadas, lembretes discretos e nenhuma ferramenta promocional na experiência do paciente.",
    routine: ["Paciente agenda pelo link", "Lembrete discreto antes da sessão", "Pacotes de sessões com saldo", "Registro restrito do profissional (em validação)"],
    benefits: [
      { module: "agenda", text: "Agenda online com horários de atendimento próprios." },
      { module: "pacotes", text: "Pacotes de sessões com saldo." },
      { module: "whatsapp", text: "Lembretes respeitando a preferência de contato do paciente." },
      { module: "prontuario", text: "Registro restrito do profissional." },
    ],
    faq: [{ q: "Tem sessão recorrente semanal?", a: "Turmas recorrentes existem; a recorrência para atendimento individual está em desenvolvimento." }, { q: "Aparecem cupons e promoções?", a: "Não. Em atividades de saúde, cupons, fidelidade, marketing e galeria pública ficam desligados." }, common.trial],
  },
  {
    slug: "fisioterapia", segment: "fisioterapia", title: "Sistema para fisioterapia",
    seoTitle: "Agenda para clínica de fisioterapia | Agenda Fácil 365",
    seoDescription: "Agenda por equipamento e sala, pacotes de sessões e turmas para clínicas de fisioterapia.",
    lead: "Sessões, equipamentos e turmas em uma agenda só, sem conflito de aparelho.",
    routine: ["Avaliação agendada", "Plano vendido como pacote de sessões", "Aparelho e sala reservados por sessão", "Turmas de grupo com vagas"],
    benefits: [
      { module: "recursos", text: "Equipamentos e salas sem conflito." },
      { module: "pacotes", text: "Planos de sessões com saldo." },
      { module: "turmas", text: "Grupos terapêuticos com vagas." },
      { module: "prontuario", text: "Avaliação e evolução registradas." },
    ],
    faq: [common.trial, common.multi],
  },
  {
    slug: "nutricao", segment: "nutricao", title: "Agenda para nutricionistas",
    seoTitle: "Agenda para nutricionistas | Agenda Fácil 365",
    seoDescription: "Consultas e retornos agendados, lembretes e pacotes de acompanhamento para nutricionistas.",
    lead: "Consulta, retorno e acompanhamento lembrados no prazo, sem planilha.",
    routine: ["Primeira consulta pelo link", "Retorno avisado no prazo", "Pacote de acompanhamento", "Medidas e plano alimentar (em validação)"],
    benefits: [
      { module: "retornos", text: "Retornos de acompanhamento avisados automaticamente." },
      { module: "pacotes", text: "Pacotes de acompanhamento." },
      { module: "formularios", text: "Anamnese e questionários." },
    ],
    faq: [common.trial],
  },
  {
    slug: "veterinaria", segment: "veterinaria", title: "Sistema para clínica veterinária",
    seoTitle: "Agenda para clínica veterinária | Agenda Fácil 365",
    seoDescription: "Tutor e animais vinculados, agenda por consultório e retornos para clínicas veterinárias. Prontuário veterinário em validação.",
    lead: "Tutor e animal no mesmo cadastro, consulta agendada e retorno de vacina lembrado.",
    routine: ["Tutor cadastra o animal", "Consulta reservada com consultório", "Retorno e vacina lembrados", "Prontuário veterinário (em validação)"],
    benefits: [
      { module: "pets", text: "Animais vinculados ao tutor." },
      { module: "recursos", text: "Consultórios e salas de procedimento." },
      { module: "retornos", text: "Retornos de vacina e revisão." },
      { module: "prontuario", text: "Prontuário veterinário com autoria." },
    ],
    faq: [{ q: "Tem carteira de vacinação?", a: "A vacinação estruturada faz parte do prontuário veterinário, em validação (CFMV). Hoje o retorno da vacina já pode ser lembrado." }, common.trial],
  },
  {
    slug: "petshop", segment: "pet_shop", title: "Sistema para pet shop e banho e tosa",
    seoTitle: "Sistema para pet shop e banho e tosa | Agenda Fácil 365",
    seoDescription: "Agenda de banho e tosa, animais vinculados ao tutor, pacotes e lembretes para pet shops.",
    lead: "Banho e tosa agendados por animal, tutor avisado e pacotes controlados.",
    routine: ["Tutor agenda banho ou tosa", "Animal vinculado ao cadastro do tutor", "Recepção marca chegada", "Pacote mensal com saldo"],
    benefits: [
      { module: "pets", text: "Cada animal com o próprio cadastro ligado ao tutor." },
      { module: "pacotes", text: "Pacotes de banhos com saldo." },
      { module: "recursos", text: "Mesas e boxes de banho sem conflito." },
      { module: "produtos", text: "Venda de produtos com estoque simples." },
    ],
    faq: [{ q: "Tem checklist de entrada e retirada autorizada?", a: "Estão em desenvolvimento. Hoje a recepção registra chegada e etapas do atendimento." }, common.trial],
  },
  {
    slug: "pilates", segment: "pilates", title: "Sistema para estúdio de pilates",
    seoTitle: "Sistema para estúdio de pilates | Agenda Fácil 365",
    seoDescription: "Turmas com vagas, aulas recorrentes, lista de espera e pacotes de aulas para estúdios de pilates.",
    lead: "Turmas com vagas contadas, aula recorrente toda semana e lista de espera que preenche sozinha.",
    routine: ["Aluno entra na turma recorrente", "Vaga liberada vai para a lista de espera", "Aparelho reservado por aula", "Pacote de aulas com saldo"],
    benefits: [
      { module: "turmas", text: "Turmas com capacidade e recorrência semanal." },
      { module: "lista_espera", text: "Vaga liberada oferecida a quem espera." },
      { module: "recursos", text: "Reformer, cadillac e aparelhos sem conflito." },
      { module: "matriculas", text: "Matrícula, frequência e reposição." },
    ],
    faq: [{ q: "Controla presença e reposição?", a: "Turmas e vagas já funcionam. Matrícula, frequência e reposição limitada estão em desenvolvimento." }, common.trial],
  },
  {
    slug: "fitness", segment: "academia", title: "Sistema para academias e estúdios",
    seoTitle: "Agenda de aulas para academias | Agenda Fácil 365",
    seoDescription: "Aulas coletivas com vagas, recorrência e lista de espera para academias e estúdios de treino.",
    lead: "Aulas coletivas com limite de vagas e lista de espera, sem planilha.",
    routine: ["Grade de aulas recorrentes", "Aluno reserva a vaga", "Lista de espera preenche desistências", "Lembrete antes da aula"],
    benefits: [
      { module: "turmas", text: "Aulas coletivas com capacidade." },
      { module: "lista_espera", text: "Desistência vira vaga para quem espera." },
      { module: "matriculas", text: "Planos recorrentes e controle de acesso." },
    ],
    faq: [common.trial, common.multi],
  },
  {
    slug: "estetica-automotiva", segment: "estetica_automotiva", title: "Sistema para estética automotiva",
    seoTitle: "Sistema para estética automotiva | Agenda Fácil 365",
    seoDescription: "Agenda por box, veículos com placa vinculados ao cliente e pacotes para lava-rápido e estética automotiva.",
    lead: "Box reservado, veículo identificado pela placa e cliente avisado quando o carro fica pronto.",
    routine: ["Cliente agenda o serviço", "Veículo cadastrado pela placa", "Box e equipamento reservados", "Orçamento e ordem de serviço (em desenvolvimento)"],
    benefits: [
      { module: "veiculos", text: "Veículos com placa ligados ao proprietário." },
      { module: "recursos", text: "Boxes e equipamentos sem conflito." },
      { module: "pacotes", text: "Pacotes de lavagens com saldo." },
      { module: "orcamentos", text: "Orçamento com aprovação." },
      { module: "ordens_servico", text: "Ordem de serviço com checklist e fotos." },
    ],
    faq: [{ q: "Tem checklist com fotos do veículo?", a: "Está em desenvolvimento junto com orçamento e ordem de serviço." }, common.trial],
  },
];

// Demais segmentos do catálogo: página própria gerada a partir do catálogo, com texto de abertura escrito à mão.
const EXTRA: Record<string, { slug: string; lead: string; routine: string[] }> = {
  podologia: { slug: "podologia", lead: "Sessões e retornos de tratamento organizados, com sala e material reservados.", routine: ["Avaliação inicial", "Sessões do tratamento", "Retorno avisado no prazo"] },
  massoterapia: { slug: "massoterapia", lead: "Maca e terapeuta reservados juntos, pacotes de sessões e lembrete automático.", routine: ["Cliente escolhe a técnica", "Maca reservada", "Pacote de sessões"] },
  manicure: { slug: "manicure", lead: "Agenda cheia de unhas e alongamentos, com retorno da manutenção na data certa.", routine: ["Cliente agenda pelo link", "Manutenção lembrada no prazo", "Portfólio de trabalhos"] },
  tatuagem: { slug: "tatuagem", lead: "Sessões longas bem encaixadas e cliente lembrado antes de cada uma.", routine: ["Agendamento da sessão", "Lembrete antes do dia", "Orçamento e sinal (em desenvolvimento)"] },
  personal_trainer: { slug: "personal-trainer", lead: "Treinos agendados com cada aluno e aulas em grupo com vagas.", routine: ["Aluno agenda o treino", "Aula em grupo com vagas", "Pacote de aulas"] },
  oficina: { slug: "oficina-mecanica", lead: "Veículo identificado pela placa e box reservado para cada serviço.", routine: ["Cliente agenda a revisão", "Veículo pela placa", "Orçamento e OS (em desenvolvimento)"] },
  consultoria: { slug: "consultoria", lead: "Reuniões agendadas, clientes e empresas organizados no CRM.", routine: ["Cliente agenda a reunião", "Empresa e contatos no CRM", "Tarefas e funil de negócios"] },
  professor: { slug: "professor-particular", lead: "Aulas avulsas e pacotes de aulas com lembrete para o aluno.", routine: ["Aluno agenda a aula", "Pacote de aulas", "Lembrete automático"] },
  fotografo: { slug: "fotografo", lead: "Ensaios agendados, estúdio reservado e cliente lembrado.", routine: ["Cliente agenda o ensaio", "Estúdio reservado", "Lembrete antes do dia"] },
  prestador_servicos: { slug: "prestador-de-servicos", lead: "Visitas e serviços agendados com o cliente avisado.", routine: ["Cliente agenda a visita", "Lembrete automático", "Histórico do cliente"] },
  locacao_espacos: { slug: "locacao-de-espacos", lead: "Salas e espaços reservados por hora, sem dupla reserva.", routine: ["Cliente reserva o espaço", "Bloqueio automático do horário", "Lembrete da reserva"] },
};
const GENERIC = new Set(["financeiro", "whatsapp", "avaliacoes", "lista_espera"]);
for (const [segment, e] of Object.entries(EXTRA)) {
  const s = SEGMENT_BY_KEY[segment];
  if (!s) continue;
  SEGMENT_PAGES.push({
    slug: e.slug, segment, title: `Agenda Fácil 365 para ${s.label.toLowerCase()}`,
    seoTitle: `${s.label} | Agenda Fácil 365`,
    seoDescription: `${s.description} Agenda online, lembretes e app com a sua marca. Teste grátis por 30 dias.`.slice(0, 160),
    lead: e.lead, routine: e.routine,
    // Específicos do segmento primeiro; os genéricos (presentes em quase todos) só completam a lista.
    benefits: [...s.modules.filter((m) => MODULE_BY_KEY[m] && !GENERIC.has(m)), ...s.modules.filter((m) => GENERIC.has(m))]
      .slice(0, 6).map((m) => ({ module: m, text: MODULE_BY_KEY[m].description })),
    faq: s.regulated
      ? [{ q: "Aparecem promoções para os pacientes?", a: "Não. Em atividades de saúde, cupons, fidelidade, marketing e galeria pública ficam desligados." }, common.trial]
      : [common.trial, common.multi],
  });
}

/** Ilustração vetorial (fallback e prévia leve): scripts/gen-segment-art.cjs → public/segments/<slug>.svg. */
export const segmentImage = (p: SegmentPage) => `/segments/${p.slug}.svg`;
/** Larguras das fotos de marketing (16:10, WebP) geradas por scripts/optimize-segment-photos.py. */
export const PHOTO_WIDTHS = [480, 800, 1200] as const;
/** Foto do segmento: src (1200) e srcset com as três larguras. Arquivos em public/segments/<slug>-<largura>.webp. */
export const segmentPhoto = (p: SegmentPage) => ({
  src: `/segments/${p.slug}-1200.webp`,
  srcSet: PHOTO_WIDTHS.map((w) => `/segments/${p.slug}-${w}.webp ${w}w`).join(", "),
});
/** Até 3 destaques do carrossel: só módulos disponíveis hoje (nunca planejado nem restrito), na ordem da página. */
export function availableHighlights(p: SegmentPage, max = 3): { module: string; text: string }[] {
  return p.benefits.filter((b) => featureState(b.module) === "available").slice(0, max);
}
/** Segmentos com oferta pública: página própria + ao menos 2 destaques disponíveis. "Outros" não tem página. */
export const PUBLIC_SEGMENT_PAGES = SEGMENT_PAGES.filter((p) => availableHighlights(p).length >= 2);

export const SEGMENT_PAGE_BY_SLUG: Record<string, SegmentPage> = Object.fromEntries(SEGMENT_PAGES.map((p) => [p.slug, p]));
export const SITE_URL = "https://agendafacil365.com.br";
