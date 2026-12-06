import type { Article } from "../../types";

export const financeArticles: Article[] = [{
  id: "finance-accounts", version: 1, category: "finance", difficulty: "médio", minutes: 5,
  title: "Como lançar contas a receber e a pagar com parcelas",
  summary: "Lance uma conta, divida em parcelas, dê baixa total ou parcial e estorne quando precisar.",
  route: "/admin/finance", tourId: "finance",
  steps: [
    { text: "Abra Contas e caixa, no grupo Financeiro. Escolha a aba A receber ou A pagar." },
    { text: "Clique em Nova conta, preencha descrição, valor total, número de parcelas e o primeiro vencimento. As demais vencem no mesmo dia dos meses seguintes." },
    { text: "Para cobrar a comissão de um profissional, escolha o profissional na conta a receber." },
    { text: "Abra a conta e clique em Dar baixa na parcela. Informe o valor recebido (pode ser só parte), a forma e a data." },
    { text: "Se uma baixa foi feita por engano ou o pagamento voltou, clique em Estornar e escreva o motivo." },
    { text: "Ordens de serviço ainda não lançadas aparecem na aba A receber: clique em Lançar a receber." },
  ],
  notes: [
    "Baixas e estornos não podem ser apagados; ficam no histórico.",
    "Só dá para cancelar uma conta sem baixas (estorne antes).",
    "Nada é cobrado do cliente automaticamente: esta tela registra o que aconteceu.",
    "O Financeiro antigo (faturamento calculado pelos agendamentos) continua igual.",
  ],
  keywords: ["contas", "receber", "pagar", "parcela", "baixa", "estorno", "vencimento", "despesa", "fornecedor"],
}, {
  id: "finance-cash-commissions", version: 1, category: "finance", difficulty: "médio", minutes: 4,
  title: "Como abrir e fechar o caixa e fechar comissões",
  summary: "Controle o dinheiro da gaveta e transforme comissões em contas a pagar.",
  route: "/admin/finance", tourId: "finance",
  steps: [
    { text: "Na aba Caixa, informe o valor inicial da gaveta e clique em Abrir caixa." },
    { text: "Recebimentos e pagamentos em dinheiro entram no caixa aberto. Para retirar ou colocar dinheiro, registre sangria ou suprimento com o motivo." },
    { text: "No fim do dia, conte o dinheiro, informe o valor contado e clique em Fechar caixa. Se houver diferença, escreva uma observação." },
    { text: "Na aba Comissões, veja quanto cada profissional tem a receber e clique em Fechar e lançar a pagar." },
  ],
  notes: [
    "Só existe um caixa aberto por vez. Caixa fechado não pode ser alterado.",
    "Pagamento em dinheiro sem caixa aberto é recusado.",
    "Se cancelar a conta de comissões, as comissões voltam para pendentes.",
  ],
  keywords: ["caixa", "sangria", "suprimento", "fechamento", "gaveta", "dinheiro", "comissão", "profissional"],
}];
