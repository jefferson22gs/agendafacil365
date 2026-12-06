import type { TourDef } from "../../types";

export const financeTour: TourDef = {
  id: "finance", version: 1, title: "Contas e caixa",
  description: "Contas a receber e a pagar, parcelas, caixa do dia, estornos e comissões.",
  category: "finance", route: "/admin/finance",
  steps: [
    { title: "Para que serve", body: "Aqui ficam as contas do estabelecimento: o que entra, o que sai, o dinheiro da gaveta e as comissões. Só o dono e administradores veem." },
    { target: "finance-tabs", title: "Resumo e abas", body: "No topo, o recebido e o pago no mês e o que está em aberto ou vencido. Abaixo, as abas A receber, A pagar, Caixa e Comissões." },
    { title: "Parcelas e baixas", body: "Uma conta pode ser dividida em até 60 parcelas mensais. Abra a conta e clique em Dar baixa: pode pagar a parcela inteira ou só uma parte." },
    { title: "Estorno", body: "Baixa registrada não é apagada. Para desfazer, use Estornar e informe o motivo. O estorno aparece no histórico e a comissão é descontada." },
    { title: "Caixa", body: "Pagamento em dinheiro exige caixa aberto. Registre sangrias e suprimentos com motivo e, no fim do dia, informe o valor contado. Diferença exige observação." },
    { title: "Comissões", body: "Ao receber uma conta com profissional, a comissão é calculada pela taxa dele. Em Comissões, feche o período para gerar a conta a pagar." },
  ],
};
