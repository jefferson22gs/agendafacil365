import type { Article } from "../../types";

export const scheduleBlocksArticles: Article[] = [{
  id: "schedule-blocks-setup", version: 1, category: "agenda", difficulty: "fácil", minutes: 2,
  title: "Como cadastrar feriados, férias e folgas",
  summary: "Bloqueie períodos para clientes não agendarem.",
  route: "/admin/blocks", tourId: "schedule-blocks",
  steps: [
    { text: "Abra Bloqueios e férias, no grupo Operação, e clique em Novo bloqueio." },
    { text: "Escolha o tipo (feriado, férias, ausência, folga, manutenção) e para quem vale: todo o estabelecimento, um profissional ou uma sala/equipamento." },
    { text: "Informe as datas. Deixe Dia inteiro ligado, ou desligue para bloquear só uma faixa (por exemplo, 12:00 às 14:00)." },
    { text: "Clique em Salvar. Os horários bloqueados saem do link de agendamento e do WhatsApp na hora." },
  ],
  notes: ["Agendamentos já marcados no período não são cancelados: confira a agenda.", "A equipe ainda pode encaixar um horário manualmente pelo painel."],
  keywords: ["feriado", "férias", "folga", "bloqueio", "ausência", "fechado", "recesso"],
}];
