import type { Article } from "../../types";

export const membershipsArticles: Article[] = [{
  id: "memberships-plans-rollcall", version: 1, category: "agenda", difficulty: "fácil", minutes: 5,
  title: "Como matricular alunos e fazer a chamada",
  summary: "Crie planos mensais ou pacotes, matricule o aluno e marque a presença nas turmas.",
  route: "/admin/memberships", tourId: "memberships",
  steps: [
    { text: "Abra Matrículas e vá em Planos. Clique em Novo plano: escolha Mensal (com aulas por semana ou livre) ou Pacote de aulas (quantidade e validade)." },
    { text: "Defina quantas reposições o aluno ganha por falta avisada." },
    { text: "Em Alunos, escolha o aluno e o plano e clique em Matricular." },
    { text: "As aulas são criadas em Turmas. Em Chamada, escolha o dia e marque cada aluno como Presente, Faltou (avisou) ou Faltou." },
    { text: "Em Mensalidades, escolha o mês e clique em Gerar mensalidades." },
  ],
  notes: [
    "No pacote, cada presença usa 1 crédito. Marcar de novo não desconta outra vez.",
    "Pacote vencido encerra a matrícula sozinho; o aluno precisa de um novo pacote.",
    "Encerrar a matrícula exige motivo. Matrícula encerrada não volta: faça uma nova.",
    "As mensalidades não são cobradas automaticamente do aluno; elas registram o que deve ser recebido.",
  ],
  keywords: ["matrícula", "aluno", "plano", "pacote", "crédito", "chamada", "presença", "frequência", "reposição", "mensalidade"],
}];
