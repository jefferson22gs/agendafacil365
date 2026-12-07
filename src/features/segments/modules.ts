// Catálogo de módulos da plataforma (fonte única: front, banco via seed e testes).
// `status` é honesto: só "available" aparece para uso real. Módulos clínicos começam "restricted" (exigem validação
// regulatória antes de uso real — ver docs/multissegmento/MATRIZ_CONFORMIDADE.md).

export type ModuleStatus = "available" | "beta" | "planned" | "restricted";

export interface ModuleDef {
  key: string;
  label: string;
  description: string;
  status: ModuleStatus;
  /** Módulos que precisam estar ativos antes. */
  requires: string[];
  /** Rotas do painel que este módulo libera (menu e guarda de rota). */
  paths: string[];
  /** Dados sensíveis (saúde, menores, financeiro pessoal): exige permissão própria e nunca vai para telas públicas. */
  sensitive?: boolean;
  /** Módulo do núcleo: sempre ativo, não pode ser desligado. */
  core?: boolean;
  /** Só vale quando a plataforma libera para a empresa (nunca ligado por padrão, nem no legado nem por segmento). */
  optIn?: boolean;
}

export const MODULES: ModuleDef[] = [
  // Núcleo: o que todo estabelecimento já usa hoje.
  { key: "agenda", label: "Agenda", description: "Agendamentos, calendário e link público.", status: "available", requires: [], paths: ["/admin", "/admin/appointments", "/admin/blocks"], core: true },
  { key: "clientes", label: "Clientes", description: "Cadastro e histórico de clientes.", status: "available", requires: [], paths: ["/admin/clients"], core: true },
  { key: "equipe", label: "Equipe", description: "Profissionais, horários e comissões.", status: "available", requires: [], paths: ["/admin/professionals"], core: true },
  { key: "servicos", label: "Serviços", description: "Catálogo com preço e duração.", status: "available", requires: [], paths: ["/admin/services"], core: true },
  { key: "configuracoes", label: "Configurações", description: "Dados, horários, link, assinatura e treinamento.", status: "available", requires: [], paths: ["/admin/settings", "/admin/onboarding", "/admin/subscription", "/admin/contract", "/admin/training"], core: true },
  // Já existentes, opcionais por segmento.
  { key: "financeiro", label: "Financeiro", description: "Faturamento, comissões e relatórios.", status: "available", requires: ["agenda"], paths: ["/admin/financial", "/admin/analytics"] },
  { key: "retornos", label: "Retornos e lembretes", description: "Avisos de retorno por procedimento.", status: "available", requires: ["agenda", "servicos"], paths: ["/admin/returns"] },
  { key: "pacotes", label: "Pacotes e sessões", description: "Pacotes com créditos de sessões.", status: "available", requires: ["servicos"], paths: ["/admin/packages"] },
  { key: "cupons", label: "Cupons", description: "Descontos e promoções.", status: "available", requires: ["agenda"], paths: ["/admin/coupons"] },
  { key: "produtos", label: "Produtos e loja", description: "Venda de produtos com estoque simples.", status: "available", requires: [], paths: ["/admin/products"] },
  { key: "multiunidades", label: "Multiunidades", description: "Grupo de unidades e franquias.", status: "available", requires: [], paths: ["/admin/multi-units"] },
  { key: "fidelidade", label: "Fidelidade, metas e indicação", description: "Pontos, níveis, metas, indicação e lista de espera.", status: "available", requires: ["clientes"], paths: ["/admin/advanced"] },
  { key: "whatsapp", label: "WhatsApp", description: "Central, chatbot, disparos, status e automações.", status: "available", requires: ["clientes"], paths: ["/admin/whatsapp", "/admin/broadcast", "/admin/status-scheduler", "/admin/chatbot", "/admin/import-contacts", "/admin/export-contacts"] },
  { key: "marketing", label: "Marketing", description: "Campanhas por notificação.", status: "available", requires: ["clientes"], paths: ["/admin/marketing"] },
  { key: "avaliacoes", label: "Avaliações", description: "Notas e comentários de clientes.", status: "available", requires: ["agenda"], paths: ["/admin/reviews"] },
  { key: "galeria", label: "Galeria pública", description: "Portfólio e antes/depois públicos.", status: "available", requires: [], paths: ["/admin/gallery"] },
  // Novos (planejados nas fases 2 e 3). Não aparecem no menu até ficarem "available".
  { key: "recursos", label: "Salas, equipamentos e recursos", description: "Agenda por sala, cadeira, box ou equipamento.", status: "available", requires: ["agenda"], paths: ["/admin/resources"] },
  { key: "turmas", label: "Turmas e capacidade", description: "Aulas coletivas com vagas e reposição.", status: "available", requires: ["agenda", "clientes"], paths: ["/admin/groups"] },
  { key: "recepcao", label: "Recepção e fila", description: "Check-in, fila de atendimento e painel de chamadas.", status: "available", requires: ["agenda"], paths: ["/admin/reception"] },
  { key: "lista_espera", label: "Lista de espera inteligente", description: "Oferece horários cancelados a quem espera, com prazo de resposta.", status: "available", requires: ["agenda", "clientes"], paths: ["/admin/waitlist"] },
  { key: "crm", label: "CRM e funil", description: "Etiquetas de clientes e tarefas com responsável e prazo (funil e linha do tempo em seguida).", status: "beta", requires: ["clientes"], paths: ["/admin/crm"] },
  { key: "formularios", label: "Formulários", description: "Construtor de formulários e anamneses.", status: "planned", requires: ["clientes"], paths: [] },
  // Liberado em 20261202002600_client_documents.sql (o seed 0300 aplicado continua com o estado antigo).
  { key: "documentos", label: "Documentos", description: "Modelos versionados, emissão por cliente e aceite eletrônico por link.", status: "available", requires: ["clientes"], paths: ["/admin/documents"] },
  // Liberados em 20261202002700_quotes_work_orders.sql (o seed 0300 aplicado continua com o estado antigo).
  { key: "orcamentos", label: "Orçamentos", description: "Orçamentos com itens, versões e aprovação total ou parcial por link.", status: "available", requires: ["clientes", "servicos"], paths: ["/admin/quotes"] },
  { key: "ordens_servico", label: "Ordens de serviço", description: "Ordens de serviço com etapas, responsável e entrega registrada.", status: "available", requires: ["orcamentos"], paths: ["/admin/work-orders"] },
  { key: "financeiro_completo", label: "Financeiro completo", description: "Contas a pagar e a receber, parcelas, caixa, estornos e comissões.", status: "available", requires: ["financeiro"], paths: ["/admin/finance"] },
  { key: "estoque", label: "Estoque e compras", description: "Fornecedores, compras, lotes, validade, movimentações, inventário e ficha técnica.", status: "available", requires: ["produtos"], paths: ["/admin/inventory"], optIn: true },
  { key: "comandas", label: "Comandas", description: "Conta do cliente no balcão com serviços, produtos, comissões e pagamento.", status: "available", requires: ["financeiro_completo", "agenda"], paths: ["/admin/tabs"] },
  { key: "automacoes", label: "Automações", description: "Construtor de fluxos com gatilhos e ações.", status: "planned", requires: [], paths: [] },
  { key: "pets", label: "Pets", description: "Tutor e animais com histórico individual.", status: "planned", requires: ["clientes"], paths: [] },
  { key: "veiculos", label: "Veículos", description: "Proprietário e veículos com histórico.", status: "planned", requires: ["clientes"], paths: [] },
  { key: "matriculas", label: "Matrículas e mensalidades", description: "Planos, matrículas, créditos, presença, reposições e mensalidades.", status: "available", requires: ["clientes"], paths: ["/admin/memberships"] },
  { key: "projetos", label: "Projetos e tarefas", description: "Entregáveis, prazos e horas.", status: "planned", requires: ["clientes"], paths: [] },
  // Clínicos: dependem de validação regulatória (prontuário, conselhos, LGPD de saúde).
  { key: "prontuario", label: "Prontuário profissional", description: "Registros por atendimento com autoria, versões e auditoria.", status: "restricted", requires: ["clientes", "agenda"], paths: [], sensitive: true },
  { key: "odontograma", label: "Odontograma", description: "Mapa dentário interativo e plano de tratamento.", status: "restricted", requires: ["prontuario"], paths: [], sensitive: true },
  { key: "convenios", label: "Convênios", description: "Planos de saúde, autorizações e faturamento.", status: "restricted", requires: ["prontuario"], paths: [], sensitive: true },
];

export const MODULE_BY_KEY: Record<string, ModuleDef> = Object.fromEntries(MODULES.map((m) => [m.key, m]));
export const CORE_MODULES = MODULES.filter((m) => m.core).map((m) => m.key);

/** Fecha a lista com as dependências (ordem estável: dependência antes de quem depende). Lança em ciclo ou chave inválida. */
export function withDependencies(keys: string[]): string[] {
  const out: string[] = [];
  const visiting = new Set<string>();
  const visit = (k: string) => {
    if (out.includes(k)) return;
    const m = MODULE_BY_KEY[k];
    if (!m) throw new Error(`módulo desconhecido: ${k}`);
    if (visiting.has(k)) throw new Error(`dependência circular em ${k}`);
    visiting.add(k);
    m.requires.forEach(visit);
    visiting.delete(k);
    out.push(k);
  };
  [...CORE_MODULES, ...keys].forEach(visit);
  return out;
}

/** Só módulos utilizáveis hoje. Planejados e restritos ficam registrados, mas não liberam menu nem rota. */
export const isUsable = (key: string) => MODULE_BY_KEY[key]?.status === "available" || MODULE_BY_KEY[key]?.status === "beta";
