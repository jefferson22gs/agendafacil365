import type { Article } from "../../types";

export const waitlistOfferArticles: Article[] = [{
  id: "waitlist-offers", version: 1, category: "agenda", difficulty: "fácil", minutes: 3,
  title: "Como preencher horários cancelados com a lista de espera",
  summary: "Ofereça a vaga a quem está esperando e registre a resposta.",
  route: "/admin/waitlist", tourId: "waitlist-offers",
  steps: [
    { text: "Abra Lista de espera, no grupo Operação. No fim da página ficam as pessoas que estão esperando; cadastre ali quem pedir encaixe." },
    { text: "Em Horários liberados aparecem os cancelamentos dos próximos 30 dias que ainda estão livres. Clique em Oferecer vaga." },
    { text: "O sistema escolhe a pessoa compatível com maior prioridade e há mais tempo na fila. Avise essa pessoa: nenhuma mensagem é enviada automaticamente." },
    { text: "Quando ela responder, clique em Aceitou (o agendamento é confirmado) ou Recusou (a vaga vai para o próximo). Sem resposta em 2 horas, a oferta expira." },
  ],
  notes: ["O horário só é oferecido se ainda estiver livre na agenda oficial.", "O modo automático começa desligado; ligue em Oferecer automaticamente ao cancelar."],
  keywords: ["lista de espera", "fila", "vaga", "cancelamento", "encaixe", "desistência", "oferta"],
}];
