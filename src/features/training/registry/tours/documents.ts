import type { TourDef } from "../../types";

export const documentsTour: TourDef = {
  id: "documents", version: 1, title: "Documentos",
  description: "Modelos de termos e contratos, emissão por cliente e aceite por link.",
  category: "clients", route: "/admin/documents",
  steps: [
    { title: "Para que serve", body: "Termos de consentimento, contratos de serviço, autorização de imagem ou de retirada: o cliente lê e aceita por um link, e tudo fica registrado." },
    { target: "docs-client", title: "Emitir para um cliente", body: "Escolha o cliente e o modelo e clique em Emitir. O texto é preenchido com os dados do cliente e fica congelado: não muda mais, nem se o modelo for editado." },
    { title: "Link de aceite", body: "Gere o link e envie ao cliente. Ele aparece só uma vez, vale por 7 dias e funciona uma vez. O cliente confirma o nome completo para aceitar." },
    { title: "Modelos", body: "Na aba Modelos, quem administra cria e edita os textos. Cada edição vira uma nova versão; os documentos já emitidos continuam com o texto original." },
  ],
};
