import type { TourDef } from "../../types";

export const crmTour: TourDef = {
  id: "crm", version: 4, title: "CRM",
  description: "Tarefas, funil de vendas, etiquetas e histórico de cada cliente.",
  category: "clients", route: "/admin/crm",
  steps: [
    { title: "Tarefas", body: "Cada tarefa tem o que fazer, o cliente, quem é o responsável e o prazo. As atrasadas ficam destacadas em vermelho." },
    { target: "crm-tasks", title: "Concluir", body: "Clique no círculo ao lado da tarefa para concluí-la. Em Concluídas você pode reabrir, se precisar." },
    { title: "Funil", body: "Na aba Funil, cada coluna é uma etapa da venda. Crie um negócio com valor e responsável e mude a etapa pelo seletor do cartão. Ao marcar como perdido, informe o motivo." },
    { title: "Etiquetas", body: "Na aba Etiquetas, crie marcadores como VIP ou Indicação e aplique aos clientes. Só o dono cria e apaga; a equipe aplica." },
    { title: "Vínculos", body: "Na aba Histórico, ao escolher um cliente, a seção Vínculos mostra responsáveis legais, dependentes e contatos, e se cada um pode agendar ou receber avisos." },
    { title: "Histórico", body: "Na aba Histórico, escolha um cliente para ver numa linha do tempo os agendamentos, chegadas, lista de espera, tarefas e etiquetas, do mais recente para o mais antigo." },
  ],
};
