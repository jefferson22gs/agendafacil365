import type { TourDef } from "../../types";

export const scheduleBlocksTour: TourDef = {
  id: "schedule-blocks", version: 1, title: "Bloqueios e férias",
  description: "Tire feriados, férias e folgas da agenda on-line.",
  category: "agenda", route: "/admin/blocks",
  steps: [
    { title: "Para que serve", body: "Um bloqueio impede que clientes agendem pelo link ou pelo WhatsApp naquele período. Agendamentos já marcados continuam; confira a agenda e remarque se precisar." },
    { target: "blocks-new", title: "Criar um bloqueio", body: "Escolha o tipo, para quem vale (todo o estabelecimento, um profissional ou um recurso), as datas e, se quiser, só uma faixa de horário. O tour não grava nada." },
    { title: "Remover", body: "Ao remover um bloqueio, os horários voltam a aparecer na agenda on-line imediatamente." },
  ],
};
