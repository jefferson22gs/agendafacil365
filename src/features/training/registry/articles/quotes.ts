import type { Article } from "../../types";

export const quotesArticles: Article[] = [{
  id: "quotes-send-approve", version: 1, category: "sales", difficulty: "fácil", minutes: 5,
  title: "Como enviar um orçamento e receber a aprovação",
  summary: "Monte os itens, gere o link e acompanhe a resposta do cliente, inclusive aprovação parcial.",
  route: "/admin/quotes", tourId: "quotes",
  steps: [
    { text: "Abra Orçamentos e clique em Novo orçamento. Escolha o cliente e dê um título." },
    { text: "Adicione os itens: serviço do catálogo, produto ou descrição livre, com quantidade e valor. Marque como opcional o que o cliente pode escolher não fazer." },
    { text: "Se quiser, informe desconto geral e validade e clique em Salvar rascunho." },
    { text: "Abra o orçamento e clique em Enviar para aprovação. Copie o link e envie ao cliente pelo WhatsApp ou e-mail." },
    { text: "O cliente marca os itens que aprova, digita o nome completo e confirma. Se ele decidiu por telefone ou pessoalmente, use Registrar decisão do cliente e escreva como foi." },
    { text: "Com o orçamento aprovado (todo ou em parte), clique em Gerar ordem de serviço." },
  ],
  notes: [
    "Depois de enviado, o orçamento não muda. Para ajustar, use Voltar para rascunho e envie de novo: o link anterior deixa de valer.",
    "O desconto geral só vale quando todos os itens obrigatórios são aprovados.",
    "O link aparece uma única vez, vale 7 dias e funciona uma vez. Se o cliente perder, gere um novo.",
    "Orçamento aprovado ainda não lança nada no financeiro.",
  ],
  keywords: ["orçamento", "proposta", "aprovação", "aprovar", "parcial", "desconto", "opcional", "link", "cotação"],
}, {
  id: "work-orders-track", version: 1, category: "agenda", difficulty: "fácil", minutes: 4,
  title: "Como acompanhar uma ordem de serviço até a entrega",
  summary: "Abra a ordem, marque as etapas e registre quem retirou.",
  route: "/admin/work-orders", tourId: "work-orders",
  steps: [
    { text: "Abra Ordens de serviço e clique em Nova ordem, ou gere a ordem a partir de um orçamento aprovado." },
    { text: "Escolha o cliente, dê um título e escreva as etapas, uma por linha (por exemplo: Recepção, Execução, Conferência)." },
    { text: "Abra a ordem para marcar as etapas concluídas e mudar a situação: em andamento, aguardando peças, aguardando cliente." },
    { text: "Quando terminar, mude para Pronta para entrega. Na retirada, informe o nome de quem retirou e clique em Registrar entrega." },
  ],
  notes: [
    "Ordem entregue ou cancelada não pode mais ser alterada.",
    "Para cancelar é preciso informar o motivo; ele fica no histórico.",
    "Fotos e checklist com assinatura do cliente na entrada ainda não fazem parte da ordem.",
  ],
  keywords: ["ordem de serviço", "os", "etapa", "checklist", "entrega", "retirada", "oficina", "veículo", "pet"],
}];
