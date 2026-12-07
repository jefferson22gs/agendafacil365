import type { TourDef } from "../../types";

export const inventoryTour: TourDef = {
  id: "inventory", version: 1, title: "Estoque",
  description: "Insumos e produtos, compras com lote e validade, movimentações e ficha técnica.",
  category: "sales", route: "/admin/inventory",
  steps: [
    { title: "Para que serve", body: "Controle o que entra e sai: tinturas, luvas, shampoos, óleo, peças. Um só estoque para revenda e para os materiais usados nos atendimentos." },
    { target: "inventory-tabs", title: "Abas", body: "Itens mostra saldos e alertas; Compras traz pedidos e recebimentos; Movimentações guarda o histórico; Ficha técnica diz quanto cada serviço gasta." },
    { title: "Compras", body: "Crie o pedido com vários itens. Quando a mercadoria chegar, registre o que veio, com lote e validade. Pode receber em partes; repetir o mesmo recebimento não duplica o saldo." },
    { title: "Saídas e ajustes", body: "Perdas, quebras e devoluções exigem motivo e ficam no histórico com o responsável. Saídas usam primeiro o lote que vence antes." },
    { title: "Ficha técnica e consumo", body: "Monte a ficha do serviço e, ao terminar a ordem de serviço, use Baixar materiais. Cada atendimento baixa uma vez só." },
  ],
};
