import type { TourDef } from "../../types";

export const tabsTour: TourDef = {
  id: "tabs", version: 1, title: "Comandas",
  description: "Conta do cliente no balcão: serviços, produtos, comissão e recebimento em um passo.",
  category: "finance", route: "/admin/tabs",
  steps: [
    { title: "Para que serve", body: "A comanda junta tudo que o cliente consumiu: serviços de cada profissional e produtos vendidos. Ao fechar, o sistema faz o resto." },
    { target: "tabs-list", title: "Abrir e preencher", body: "Abra a comanda para o cliente e adicione serviços e produtos. Escolha o profissional de cada serviço para calcular a comissão." },
    { title: "Fechar e receber", body: "Informe o desconto e a forma de pagamento. Os produtos saem do estoque, o valor entra como recebido e a comissão fica registrada — uma vez só." },
    { title: "Quem pode fechar", body: "A recepção abre e preenche comandas. Fechar exige acesso ao financeiro, porque lança o recebimento." },
  ],
};
