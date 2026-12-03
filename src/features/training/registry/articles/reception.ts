import type { Article } from "../../types";

export const receptionArticles: Article[] = [{
  id: "reception-checkin", version: 1, category: "agenda", difficulty: "fácil", minutes: 3,
  title: "Como usar a recepção e o check-in",
  summary: "Acompanhe chegada, espera e atendimento de cada cliente do dia.",
  route: "/admin/reception", tourId: "reception",
  steps: [
    { text: "Abra Recepção, no grupo Operação. A lista mostra os agendamentos de hoje." },
    { text: "Quando o cliente chegar, clique em Chegou. Se ele não vier, clique em Faltou: o agendamento fica como não compareceu." },
    { text: "Clique em Iniciar atendimento quando ele entrar. Ao terminar, clique em Finalizar (ou Aguardar pagamento, se o pagamento for depois)." },
    { text: "Para a TV da recepção, abra o Painel de chamada: aparecem só as iniciais, para proteger a privacidade." },
  ],
  notes: ["Check-in só vale para agendamentos de hoje.", "Finalizar pela recepção conclui o agendamento, como na tela de Agendamentos."],
  keywords: ["recepção", "check-in", "chegada", "fila", "espera", "chamada", "painel", "atendimento"],
}];
