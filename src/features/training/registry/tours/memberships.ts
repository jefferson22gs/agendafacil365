import type { TourDef } from "../../types";

export const membershipsTour: TourDef = {
  id: "memberships", version: 1, title: "Matrículas",
  description: "Planos, matrículas, chamada com créditos e reposições, e mensalidades.",
  category: "agenda", route: "/admin/memberships",
  steps: [
    { title: "Para que serve", body: "Academias, estúdios de pilates, personal e professores controlam alunos, planos e frequência num só lugar, junto com as turmas." },
    { target: "memberships-tabs", title: "Abas", body: "Chamada mostra as aulas do dia; Alunos traz as matrículas; Planos guarda os mensais e pacotes; Mensalidades gera as cobranças do mês." },
    { title: "Chamada", body: "Marque Presente, Faltou (avisou) ou Faltou. No pacote, a presença usa 1 crédito — uma vez só. Falta avisada dá direito a reposição até o limite do plano." },
    { title: "Mensalidades", body: "Escolha a competência e gere: uma mensalidade por matrícula mensal ativa, sem duplicar. Com o Financeiro completo, cada uma vira conta a receber." },
  ],
};
