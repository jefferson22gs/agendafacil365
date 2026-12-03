import type { Article } from "../../types";

export const groupSessionsArticles: Article[] = [{
  id: "group-sessions-setup", version: 1, category: "agenda", difficulty: "fácil", minutes: 3,
  title: "Como criar turmas com vagas",
  summary: "Aulas semanais em grupo, com limite de vagas e inscrição de alunos.",
  route: "/admin/groups", tourId: "group-sessions",
  steps: [
    { text: "Abra Turmas e aulas, no grupo Operação, e clique em Nova turma." },
    { text: "Escolha o profissional, a aula (um serviço cadastrado), a data da primeira aula, o horário, quantas semanas repetir e quantas vagas cada aula tem." },
    { text: "Clique em Criar turma. Se houver agendamento, férias ou outra turma no mesmo horário em alguma semana, nada é criado e a mensagem mostra a data do conflito." },
    { text: "Em cada aula, clique em Inscrever e escolha o cliente. Quando as vagas acabam, a aula aparece como Lotada." },
  ],
  notes: ["Cancelar uma aula devolve o horário para a agenda, mas os inscritos não são avisados automaticamente.", "Serviços que exigem sala ou equipamento ainda não podem virar turma."],
  keywords: ["turma", "aula", "grupo", "vagas", "pilates", "recorrente", "semanal", "matrícula"],
}];
