import type { TourDef } from "../../types";

export const waitlistOffersTour: TourDef = {
  id: "waitlist-offers", version: 1, title: "Lista de espera",
  description: "Ofereça horários cancelados a quem está esperando.",
  category: "agenda", route: "/admin/waitlist",
  steps: [
    { title: "Vagas que voltaram", body: "Quando um agendamento é cancelado e o horário continua livre, ele aparece aqui com o número de interessados compatíveis." },
    { target: "waitlist-slots", title: "Oferecer a vaga", body: "Oferecer vaga escolhe a pessoa de maior prioridade que espera há mais tempo e combina com profissional, dia e horário. Avise o cliente por telefone ou WhatsApp: o sistema não envia mensagem sozinho." },
    { title: "Resposta do cliente", body: "Registre Aceitou para confirmar o agendamento ou Recusou para passar a vaga ao próximo. Sem resposta no prazo, a oferta expira e a vaga volta a ficar livre." },
    { target: "waitlist-auto", title: "Modo automático", body: "Ligado, cada cancelamento já gera a oferta para o próximo da fila. Começa desligado." },
  ],
};
