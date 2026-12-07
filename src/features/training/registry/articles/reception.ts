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
}, {
  id: "reception-walkin", version: 1, category: "agenda", difficulty: "fácil", minutes: 3,
  title: "Como atender por ordem de chegada (encaixe)",
  summary: "Ponha na fila quem chega sem horário e atenda pela senha, sem furar a agenda.",
  route: "/admin/reception", tourId: "reception",
  steps: [
    { text: "Abra Recepção e escolha a aba Fila de chegada." },
    { text: "Informe o nome (ou escolha o cliente cadastrado), o serviço e, se ele pedir, o profissional. Clique em Pôr na fila: o cliente recebe a próxima senha." },
    { text: "A lista mostra a ordem, há quanto tempo cada um espera e quem está livre agora para aquele serviço." },
    { text: "Clique em Atender agora. O sistema cria o agendamento de agora e ele aparece em Agendados como em atendimento; finalize por lá." },
  ],
  notes: [
    "Só aparece como livre quem não tem atendimento em andamento, agendamento no intervalo do serviço nem folga.",
    "Para atender alguém antes de quem chegou primeiro, informe o motivo; ele fica registrado.",
    "A fila guarda só o nome, sem telefone, e começa de novo a cada dia.",
  ],
  keywords: ["encaixe", "fila", "ordem de chegada", "senha", "walk-in", "sem horário", "barbearia", "espera"],
}];
