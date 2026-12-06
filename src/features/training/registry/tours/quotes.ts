import type { TourDef } from "../../types";

export const quotesTour: TourDef = {
  id: "quotes", version: 1, title: "Orçamentos",
  description: "Monte o orçamento, envie o link e receba a aprovação total ou parcial do cliente.",
  category: "sales", route: "/admin/quotes",
  steps: [
    { title: "Para que serve", body: "Orçamento com itens de serviço, produto ou livres. O cliente escolhe o que aprova pelo link, e a resposta fica registrada com nome e horário." },
    { target: "quotes-list", title: "Lista de orçamentos", body: "Cada orçamento mostra número, cliente, total e situação: rascunho, aguardando cliente, aprovado, aprovado em parte, recusado ou cancelado." },
    { title: "Enviar para aprovação", body: "Ao gerar o link, os itens e valores ficam fixos. O link aparece só uma vez, vale 7 dias e funciona uma vez. Para mudar algo, volte para rascunho e envie de novo." },
    { title: "Itens opcionais e desconto", body: "Itens marcados como opcionais não entram no total. O desconto geral só vale se o cliente aprovar todos os itens obrigatórios." },
    { title: "Virar ordem de serviço", body: "Com o orçamento aprovado, clique em Gerar ordem de serviço. A ordem leva só os itens aprovados e o total aprovado." },
  ],
};

export const workOrdersTour: TourDef = {
  id: "work-orders", version: 1, title: "Ordens de serviço",
  description: "Acompanhe cada serviço por etapas até a entrega registrada.",
  category: "agenda", route: "/admin/work-orders",
  steps: [
    { title: "Para que serve", body: "Uma ordem de serviço acompanha um trabalho do começo à entrega: banho e tosa, revisão do carro, polimento, conserto." },
    { target: "work-orders-list", title: "Ordens em aberto", body: "A lista mostra as ordens em aberto com o andamento das etapas. Troque para Todas para ver as entregues e canceladas." },
    { title: "Etapas e situação", body: "Marque as etapas conforme o trabalho avança e mude a situação: em andamento, aguardando peças, aguardando cliente, pronta para entrega." },
    { title: "Entrega", body: "Só dá para entregar uma ordem pronta, informando quem retirou. Depois de entregue ou cancelada, a ordem não muda mais." },
  ],
};
