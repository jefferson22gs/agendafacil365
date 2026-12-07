import type { Article } from "../../types";

export const tabsArticles: Article[] = [{
  id: "tabs-open-close", version: 1, category: "finance", difficulty: "fácil", minutes: 3,
  title: "Como usar a comanda no balcão",
  summary: "Abra, adicione serviços e produtos e feche recebendo o pagamento.",
  route: "/admin/tabs", tourId: "tabs",
  steps: [
    { text: "Abra Comandas, escolha o cliente e clique em Abrir comanda." },
    { text: "Adicione os serviços (com o profissional que atendeu) e os produtos vendidos." },
    { text: "Na hora de pagar, informe o desconto, se houver, a forma de pagamento e clique em Fechar e receber." },
  ],
  notes: [
    "Ao fechar, os produtos saem do estoque e o valor entra em Contas e caixa como recebido. Fechar de novo não lança duas vezes.",
    "Se faltar produto no estoque, a comanda não fecha e nada é lançado.",
    "Para desfazer um recebimento depois de fechar, use o estorno em Contas e caixa.",
    "Comandas precisam do Financeiro completo ativo.",
  ],
  keywords: ["comanda", "conta", "balcão", "fechar", "pagamento", "produto", "comissão"],
}];
