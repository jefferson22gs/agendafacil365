import type { Article } from "../../types";

export const inventoryArticles: Article[] = [{
  id: "inventory-purchase-receive", version: 1, category: "sales", difficulty: "médio", minutes: 5,
  title: "Como comprar e receber mercadoria com lote e validade",
  summary: "Cadastre o item e o fornecedor, faça o pedido e registre a entrega, inteira ou em partes.",
  route: "/admin/inventory", tourId: "inventory",
  steps: [
    { text: "Abra Estoque. Na aba Itens, clique em Novo item e informe nome, tipo (insumo, revenda ou ambos), unidade e estoque mínimo." },
    { text: "Na aba Compras, clique em Novo pedido de compra. Escolha ou cadastre o fornecedor e adicione os itens com quantidade e custo." },
    { text: "Quando a mercadoria chegar, abra o pedido, informe o que veio de cada item, o lote e a validade, e clique em Confirmar recebimento." },
    { text: "Se faltou algo, o pedido fica como Recebido em parte. Receba o restante depois ou encerre o pedido informando o motivo." },
    { text: "Com o financeiro completo ativo, use Lançar em contas a pagar: o valor é o que foi recebido, uma vez por pedido." },
  ],
  notes: [
    "O saldo só muda por compras, consumo, ajustes, devoluções e inventário — tudo fica no histórico.",
    "Lote vencido não pode ser recebido. Itens perto do vencimento aparecem nos alertas.",
    "Insumos não aparecem na loja online; produtos de revenda continuam como antes.",
    "O estoque é liberado pela equipe do Agenda Fácil 365. Se a aba não aparecer, fale com o suporte.",
  ],
  keywords: ["estoque", "compra", "fornecedor", "pedido", "recebimento", "lote", "validade", "insumo", "reposição"],
}, {
  id: "inventory-adjust-recipe", version: 1, category: "sales", difficulty: "médio", minutes: 4,
  title: "Como ajustar o estoque e baixar materiais pela ficha técnica",
  summary: "Registre perdas e devoluções com motivo e desconte os materiais gastos em cada serviço.",
  route: "/admin/inventory", tourId: "inventory",
  steps: [
    { text: "Na aba Itens, clique em Movimentar no item. Escolha ajuste de saída ou entrada, devolução ao fornecedor ou de cliente, informe a quantidade e o motivo." },
    { text: "Na aba Ficha técnica, clique em Editar ficha no serviço e diga quanto de cada insumo ele gasta." },
    { text: "Ao terminar uma ordem de serviço, abra-a e clique em Baixar materiais do estoque. Produtos lançados na ordem também são baixados." },
    { text: "Confira em Movimentações e no relatório Saídas no mês o que foi consumido e o custo." },
  ],
  notes: [
    "Cada atendimento ou ordem baixa uma vez só; repetir não desconta de novo.",
    "Reabrir um atendimento não devolve o material automaticamente. Para devolver, faça um ajuste de entrada com o motivo.",
    "O estoque não dá acesso a anotações do atendimento nem a prontuários.",
  ],
  keywords: ["ajuste", "perda", "quebra", "devolução", "ficha técnica", "consumo", "material", "baixa"],
}];
