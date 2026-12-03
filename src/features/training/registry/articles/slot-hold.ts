import type { Article } from "../../types";

export const slotHoldArticles: Article[] = [{
  id: "slot-hold", version: 1, category: "agenda", difficulty: "fácil", minutes: 2,
  title: "Segurar o horário enquanto o cliente agenda",
  summary: "Evite que duas pessoas escolham o mesmo horário ao mesmo tempo no link de agendamento.",
  route: "/admin/settings",
  steps: [
    { text: "Abra Configurações, na aba Agendamento." },
    { text: "Ligue Segurar horário durante o agendamento. A opção salva na hora." },
    { text: "Quando o cliente escolhe um horário no seu link, ele fica reservado por 10 minutos enquanto preenche nome e telefone. Nesse tempo o horário não aparece para mais ninguém, nem no WhatsApp." },
    { text: "Se o cliente desistir, o horário volta sozinho depois dos 10 minutos." },
  ],
  notes: ["Começa desligado.", "A equipe continua podendo encaixar pelo painel."],
  keywords: ["reserva", "segurar horário", "checkout", "link", "agendamento online", "duplicado", "mesmo horário"],
}];
