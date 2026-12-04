import type { Article } from "../../types";

export const crmArticles: Article[] = [{
  id: "crm-tasks-tags", version: 9, category: "clients", difficulty: "fácil", minutes: 3,
  title: "Como usar tarefas, funil, etiquetas e histórico no CRM",
  summary: "Organize o acompanhamento dos clientes com tarefas com prazo e etiquetas.",
  route: "/admin/crm", tourId: "crm",
  steps: [
    { text: "Abra CRM, no grupo Operação." },
    { text: "Clique em Nova tarefa. Escreva o que precisa ser feito, escolha o cliente, o responsável e, se quiser, o prazo e a prioridade." },
    { text: "Quando terminar, clique no círculo ao lado da tarefa. Ela vai para Concluídas." },
    { text: "Na aba Funil, clique em Novo negócio, informe o título, o valor, o cliente e o responsável. Para avançar, escolha a nova etapa no seletor do cartão. Perdido pede o motivo." },
    { text: "O dono pode criar etapas (elas entram antes de Ganho e Perdido) e apagar etapas vazias." },
    { text: "Na aba Etiquetas, crie marcadores (ex.: VIP, Indicação). Em Etiquetar cliente, escolha o cliente e clique nas etiquetas para aplicar ou remover." },
    { text: "Para ligar um responsável legal, dependente ou contato: na aba Histórico, escolha o cliente e clique em Adicionar vínculo. Defina se a pessoa pode agendar em nome do cliente e se recebe os avisos." },
    { text: "Para autorizar alguém a agendar ou receber avisos em nome do cliente: marque isso no vínculo, depois, em Autorizações para agir em nome, clique em Pedir autorização, descreva a comprovação (ex.: documento conferido) e o prazo. O gestor aprova e recebe um código que aparece uma única vez; entregue-o pessoalmente. A pessoa entra com a própria conta, abre o perfil e informa o código." },
    { text: "Para atender empresas, use a aba Empresas: clique em Nova empresa, informe a razão social e, se quiser, o CNPJ (com ou sem pontos; o novo CNPJ com letras também é aceito). O sistema confere os dígitos, mas não consulta a Receita. Depois clique em Ligar pessoa para indicar quem contrata, quem é atendido e quem é o contato." },
    { text: "Cliente cadastrado duas vezes? Na aba Duplicados, clique em Comparar, confira os dados lado a lado e escolha qual cadastro fica (use Trocar principal). A tela mostra quantos agendamentos, pagamentos e outros registros vão passar. Clique em Unir cadastros e confirme. O cadastro absorvido fica guardado no histórico; quem pediu para não receber marketing continua sem receber; autorizações para agir em nome do absorvido são revogadas." },
    { text: "Na aba Histórico, selecione o cliente e abra Preferências de comunicação. Escolha canal e finalidade e confira o estado efetivo e seu motivo. Para registrar consentimento, transcreva o texto aceito e informe a versão, se houver. Para revogar, escolha Bloquear ou revogar e salve. Confira a mudança no Histórico de preferências." },
    { text: "Salões segmentados exigem consentimento expresso para marketing. A equipe não pode desfazer o descadastro PARAR/SAIR. SMS e push apenas registram a decisão: não há despacho integrado a estas preferências. Salvar não envia mensagens." },
    { text: "Em Informações adicionais, o dono cria campos próprios (texto, número, data, sim/não ou lista de opções). A equipe preenche e salva; o sistema recusa valores no formato errado." },
    { text: "Em Cadastros vinculados, registre os animais do tutor e os veículos do proprietário (a placa é conferida)." },
    { text: "Para trazer clientes de outra ferramenta, use a aba Importar: escolha o arquivo, confira as colunas, gere a prévia e importe só os selecionados. Clientes já cadastrados não são duplicados." },
    { text: "Na aba Histórico, escolha o cliente para ver tudo o que aconteceu com ele, inclusive agendamentos antigos feitos só com o telefone, quando esse telefone pertence a um único cliente. Se o número for de mais de um cadastro, nada é ligado automaticamente e aparece um aviso para conferir." },
  ],
  notes: ["Só o dono cria e apaga etiquetas e tarefas; profissionais criam, concluem e aplicam etiquetas.", "O histórico só mostra informações administrativas; prontuário não aparece aqui.", "Todo movimento no funil aparece no histórico do cliente."],
  keywords: ["crm", "tarefa", "etiqueta", "tag", "acompanhamento", "follow-up", "cliente", "prazo", "histórico", "linha do tempo", "funil", "negócio", "venda", "kanban", "dependente", "responsável legal", "vínculo", "família", "importar", "planilha", "csv", "excel", "vcf", "campos personalizados", "animal", "pet", "veículo", "placa", "autorização", "responsável", "menor", "agendar em nome", "delegação", "duplicado", "unir", "fusão", "mesclar", "empresa", "cnpj", "pessoa jurídica", "contratante", "preferências de comunicação", "consentimento", "marketing", "descadastro", "PARAR"],
}];
