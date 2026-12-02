import type { Article } from "../../types";

export const resourcesArticles: Article[] = [{
  id: "resources-setup", version: 1, category: "agenda", difficulty: "fácil", minutes: 3,
  title: "Como cadastrar salas, cadeiras e equipamentos",
  summary: "Evite dois atendimentos no mesmo recurso ao mesmo tempo.",
  route: "/admin/resources", tourId: "resources",
  steps: [
    { text: "Abra Salas e equipamentos, no grupo Operação. Se o item não aparecer, o recurso não faz parte da configuração do seu segmento." },
    { text: "Clique em Novo recurso. Dê um nome (por exemplo, Sala 1 ou Máquina de laser), escolha o tipo e informe quantos atendimentos cabem ao mesmo tempo." },
    { text: "Em Higienização, informe os minutos que o recurso fica indisponível depois de cada uso. Esse tempo bloqueia o próximo horário automaticamente." },
    { text: "Marque os serviços que precisam desse recurso e clique em Salvar. O link de agendamento e o WhatsApp passam a oferecer esses serviços só quando houver recurso livre." },
  ],
  notes: ["Cancelar um agendamento libera o recurso na hora.", "Recurso inativo deixa de ser usado em novos agendamentos; os já marcados continuam como estão."],
  keywords: ["sala", "cadeira", "box", "maca", "equipamento", "recurso", "higienização", "laser"],
}];
