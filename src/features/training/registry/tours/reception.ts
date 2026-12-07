import type { TourDef } from "../../types";

export const receptionTour: TourDef = {
  id: "reception", version: 2, title: "Recepção",
  description: "Check-in, fila do dia e painel de chamada.",
  category: "agenda", route: "/admin/reception",
  steps: [
    { title: "Fila de hoje", body: "Mostra os agendamentos de hoje na ordem do atendimento: quem está sendo atendido, quem espera e quem ainda vai chegar, com tempo de espera e atraso." },
    { target: "reception-queue", title: "Avançar etapas", body: "Use Chegou, Iniciar atendimento e Finalizar. Finalizar conclui o agendamento; Faltou marca como não compareceu. O tour não altera nada." },
    { target: "walkin-tab", title: "Fila de chegada", body: "Quem chega sem horário entra na fila por senha. Ao atender, o sistema confere se o profissional está livre e cria o agendamento de agora." },
    { title: "Painel de chamada", body: "Abra o Painel de chamada numa TV da recepção. Ele mostra só as iniciais de quem é chamado, sem nome completo nem serviço." },
  ],
};
