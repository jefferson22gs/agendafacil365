import type { TourDef } from "../../types";

export const segmentOnboarding: TourDef = {
  id: "segment-onboarding", version: 1, title: "Configurar meu segmento",
  description: "Entenda o que muda no painel antes de aplicar o modelo.",
  category: "start", route: "/admin/onboarding",
  steps: [
    { title: "Primeiro, identifique o estabelecimento", body: "O assistente usa o estabelecimento cadastrado em Configurações. Se o recurso ainda não foi liberado, o fluxo atual continua disponível." },
    { title: "Escolha sua atividade", body: "Use a busca ou filtre por família. A primeira atividade selecionada será a principal; outras são complementares. Os serviços apresentados são sugestões, não um catálogo de preços." },
    { title: "Confira antes de aplicar", body: "Revise as atividades, os recursos e as sugestões de serviço. A alteração só é aplicada quando você confirma. O tour não grava dados nem ativa integrações." },
  ],
};
