import type { TourDef } from "../../types";

export const crmTour: TourDef = {
  id: "crm", version: 1, title: "CRM",
  description: "Tarefas de acompanhamento e etiquetas de clientes.",
  category: "clients", route: "/admin/crm",
  steps: [
    { title: "Tarefas", body: "Cada tarefa tem o que fazer, o cliente, quem é o responsável e o prazo. As atrasadas ficam destacadas em vermelho." },
    { target: "crm-tasks", title: "Concluir", body: "Clique no círculo ao lado da tarefa para concluí-la. Em Concluídas você pode reabrir, se precisar." },
    { title: "Etiquetas", body: "Na aba Etiquetas, crie marcadores como VIP ou Indicação e aplique aos clientes. Só o dono cria e apaga; a equipe aplica." },
  ],
};
