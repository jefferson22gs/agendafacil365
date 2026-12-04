import type { TourDef } from "../../types";

export const crmTour: TourDef = {
  id: "crm", version: 9, title: "CRM",
  description: "Tarefas, funil de vendas, etiquetas e histórico de cada cliente.",
  category: "clients", route: "/admin/crm",
  steps: [
    { title: "Tarefas", body: "Cada tarefa tem o que fazer, o cliente, quem é o responsável e o prazo. As atrasadas ficam destacadas em vermelho." },
    { target: "crm-tasks", title: "Concluir", body: "Clique no círculo ao lado da tarefa para concluí-la. Em Concluídas você pode reabrir, se precisar." },
    { title: "Funil", body: "Na aba Funil, cada coluna é uma etapa da venda. Crie um negócio com valor e responsável e mude a etapa pelo seletor do cartão. Ao marcar como perdido, informe o motivo." },
    { title: "Etiquetas", body: "Na aba Etiquetas, crie marcadores como VIP ou Indicação e aplique aos clientes. Só o dono cria e apaga; a equipe aplica." },
    { title: "Vínculos", body: "Na aba Histórico, ao escolher um cliente, a seção Vínculos mostra responsáveis legais, dependentes e contatos, e se cada um pode agendar ou receber avisos." },
    { title: "Autorizações", body: "Para alguém agendar ou receber avisos em nome de um cliente (ex.: mãe de um menor), o vínculo não basta: registre o pedido com a comprovação, aprove e entregue o código de uso único. A pessoa aceita com a própria conta. Você pode revogar a qualquer momento." },
    { title: "Empresas", body: "Na aba Empresas, cadastre empresas clientes com razão social e CNPJ (aceita o novo CNPJ com letras) e ligue pessoas com papel: contratante, pessoa atendida, contato operacional ou financeiro. O papel não dá acesso a nada." },
    { title: "Duplicados", body: "A aba Duplicados sugere cadastros que podem ser da mesma pessoa (telefone, e-mail ou nome iguais). Compare lado a lado, escolha o principal e veja o que vai passar para ele antes de unir. Nada é unido sozinho e não há desfazer automático." },
    { title: "Preferências de comunicação", body: "Na aba Histórico, escolha o cliente, o canal e a finalidade. Confira se o contato é permitido e por quê. Registre o texto aceito para autorizar marketing, ou bloqueie o contato e confira o histórico da decisão. SMS e push só registram a preferência, sem despacho integrado." },
    { title: "Ficha completa", body: "Ao escolher um cliente na aba Histórico aparecem também as Informações adicionais (campos que você cria) e os Cadastros vinculados, como animais e veículos." },
    { title: "Importar", body: "Na aba Importar, o dono envia uma planilha CSV ou XLSX, ou contatos VCF. Nada é salvo antes da prévia: o sistema mostra quem é novo, quem já existe e quem está duplicado, e só grava o que você confirmar." },
    { title: "Histórico", body: "Na aba Histórico, escolha um cliente para ver numa linha do tempo os agendamentos, chegadas, lista de espera, tarefas e etiquetas, do mais recente para o mais antigo." },
  ],
};
