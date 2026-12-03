import type { TourDef } from "../../types";

export const crmTour: TourDef = {
  id: "crm", version: 2, title: "CRM",
  description: "Tarefas, etiquetas e histórico completo de cada cliente.",
  category: "clients", route: "/admin/crm",
  steps: [
    { title: "Tarefas", body: "Cada tarefa tem o que fazer, o cliente, quem é o responsável e o prazo. As atrasadas ficam destacadas em vermelho." },
    { target: "crm-tasks", title: "Concluir", body: "Clique no círculo ao lado da tarefa para concluí-la. Em Concluídas você pode reabrir, se precisar." },
    { title: "Etiquetas", body: "Na aba Etiquetas, crie marcadores como VIP ou Indicação e aplique aos clientes. Só o dono cria e apaga; a equipe aplica." },
    { title: "Histórico", body: "Na aba Histórico, escolha um cliente para ver numa linha do tempo os agendamentos, chegadas, lista de espera, tarefas e etiquetas, do mais recente para o mais antigo." },
  ],
};
