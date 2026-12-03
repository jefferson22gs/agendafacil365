import type { Article } from "../../types";

export const crmArticles: Article[] = [{
  id: "crm-tasks-tags", version: 2, category: "clients", difficulty: "fácil", minutes: 3,
  title: "Como usar tarefas, etiquetas e histórico no CRM",
  summary: "Organize o acompanhamento dos clientes com tarefas com prazo e etiquetas.",
  route: "/admin/crm", tourId: "crm",
  steps: [
    { text: "Abra CRM, no grupo Operação." },
    { text: "Clique em Nova tarefa. Escreva o que precisa ser feito, escolha o cliente, o responsável e, se quiser, o prazo e a prioridade." },
    { text: "Quando terminar, clique no círculo ao lado da tarefa. Ela vai para Concluídas." },
    { text: "Na aba Etiquetas, crie marcadores (ex.: VIP, Indicação). Em Etiquetar cliente, escolha o cliente e clique nas etiquetas para aplicar ou remover." },
    { text: "Na aba Histórico, escolha o cliente para ver tudo o que aconteceu com ele, inclusive agendamentos antigos feitos só com o telefone, quando esse telefone pertence a um único cliente. Se o número for de mais de um cadastro, nada é ligado automaticamente e aparece um aviso para conferir." },
  ],
  notes: ["Só o dono cria e apaga etiquetas e tarefas; profissionais criam, concluem e aplicam etiquetas.", "O histórico só mostra informações administrativas; prontuário não aparece aqui.", "O funil de vendas chega na próxima versão."],
  keywords: ["crm", "tarefa", "etiqueta", "tag", "acompanhamento", "follow-up", "cliente", "prazo", "histórico", "linha do tempo"],
}];
