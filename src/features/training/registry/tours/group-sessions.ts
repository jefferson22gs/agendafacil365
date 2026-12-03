import type { TourDef } from "../../types";

export const groupSessionsTour: TourDef = {
  id: "group-sessions", version: 1, title: "Turmas e aulas",
  description: "Crie aulas em grupo com vagas e repetição semanal.",
  category: "agenda", route: "/admin/groups",
  steps: [
    { title: "Para que serve", body: "Turmas são aulas em grupo (pilates, treino, aula particular em grupo) com número de vagas. Enquanto a turma existe, o horário do profissional não aparece para agendamentos individuais." },
    { target: "groups-new", title: "Criar uma turma", body: "Escolha profissional, aula, primeira data, horário, quantas semanas e quantas vagas. Se alguma semana tiver conflito, nenhuma aula é criada. O tour não grava nada." },
    { title: "Inscrever alunos", body: "Use Inscrever em cada aula. O sistema impede passar do limite de vagas e não duplica a mesma pessoa." },
  ],
};
