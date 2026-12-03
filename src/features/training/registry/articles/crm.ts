import type { Article } from "../../types";

export const crmArticles: Article[] = [{
  id: "crm-tasks-tags", version: 1, category: "clients", difficulty: "fácil", minutes: 3,
  title: "Como usar tarefas e etiquetas no CRM",
  summary: "Organize o acompanhamento dos clientes com tarefas com prazo e etiquetas.",
  route: "/admin/crm", tourId: "crm",
  steps: [
    { text: "Abra CRM, no grupo Operação." },
    { text: "Clique em Nova tarefa. Escreva o que precisa ser feito, escolha o cliente, o responsável e, se quiser, o prazo e a prioridade." },
    { text: "Quando terminar, clique no círculo ao lado da tarefa. Ela vai para Concluídas." },
    { text: "Na aba Etiquetas, crie marcadores (ex.: VIP, Indicação). Em Etiquetar cliente, escolha o cliente e clique nas etiquetas para aplicar ou remover." },
  ],
  notes: ["Só o dono cria e apaga etiquetas e tarefas; profissionais criam, concluem e aplicam etiquetas.", "Funil e linha do tempo do cliente chegam nas próximas versões."],
  keywords: ["crm", "tarefa", "etiqueta", "tag", "acompanhamento", "follow-up", "cliente", "prazo"],
}];
