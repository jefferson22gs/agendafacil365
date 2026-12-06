import type { Article } from "../../types";

export const documentsArticles: Article[] = [{
  id: "documents-issue-accept", version: 1, category: "clients", difficulty: "fácil", minutes: 4,
  title: "Como emitir um termo e receber o aceite do cliente",
  summary: "Crie um modelo, emita para o cliente e envie o link para ele aceitar.",
  route: "/admin/documents", tourId: "documents",
  steps: [
    { text: "Abra Documentos, no grupo Operação. Na aba Modelos, clique em Novo modelo, escolha o tipo e escreva o texto. Use {{cliente}}, {{data}} e {{estabelecimento}} para preencher sozinho." },
    { text: "Na aba Por cliente, escolha o cliente e o modelo e clique em Emitir. O documento fica como rascunho, com o texto já preenchido." },
    { text: "Clique em Gerar link de aceite e copie o link. Envie ao cliente pelo WhatsApp ou e-mail." },
    { text: "O cliente abre o link, lê, digita o nome completo e aceita. O documento passa para Aceito, com data e nome." },
    { text: "Para ver o texto exato e o histórico (emitido, aberto, aceito), clique em Ver texto e histórico." },
  ],
  notes: [
    "O texto do documento não muda depois de emitido. Editar o modelo cria uma nova versão para os próximos.",
    "O link funciona uma vez e vence em 7 dias. Se o cliente perder, gere um novo: o anterior deixa de valer.",
    "É uma assinatura eletrônica simples. Para casos em que a lei exige certificado digital (ICP-Brasil), use o meio próprio.",
    "Prescrições, atestados e prontuário não são feitos aqui.",
  ],
  keywords: ["documento", "termo", "consentimento", "contrato", "autorização", "aceite", "assinatura", "link", "modelo"],
}];
