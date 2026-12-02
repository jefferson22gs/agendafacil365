import type { TourDef } from "../../types";

export const resourcesTour: TourDef = {
  id: "resources", version: 1, title: "Salas e equipamentos",
  description: "Cadastre o que a equipe compartilha e vincule aos serviços.",
  category: "agenda", route: "/admin/resources",
  steps: [
    { title: "Para que serve", body: "Use quando duas pessoas não podem atender ao mesmo tempo porque dividem uma sala, cadeira, box, maca ou máquina. Sem recursos cadastrados, a agenda funciona como sempre." },
    { target: "resources-new", title: "Cadastrar um recurso", body: "Informe o nome, quantos atendimentos cabem ao mesmo tempo e os minutos de higienização após cada uso. O tour não salva nada." },
    { title: "Vincular aos serviços", body: "Marque os serviços que precisam do recurso. A agenda passa a oferecer esses serviços só quando houver um recurso livre, incluindo a higienização." },
  ],
};
