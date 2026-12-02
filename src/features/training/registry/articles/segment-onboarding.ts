import type { Article } from '../../types';

export const segmentOnboardingArticles: Article[] = [{
  id: 'configure-business-segment', version: 1, category: 'start', difficulty: 'fácil', minutes: 3,
  title: 'Como configurar a atividade do estabelecimento', summary: 'Escolha seu segmento e confira os recursos antes de mudar o painel.',
  route: '/admin/onboarding', tourId: 'segment-onboarding',
  steps: [
    { text: 'Depois de salvar o estabelecimento, abra Configurações e escolha Configurar segmento e recursos. O botão aparece apenas quando o recurso está disponível.' },
    { text: 'Busque sua atividade e selecione a principal. Se precisar, acrescente até cinco atividades complementares. Clique em Continuar para guardar a escolha.' },
    { text: 'Informe como trabalha e avance. Na revisão, confira os nomes, recursos e sugestões. Desative a criação de serviços sugeridos se preferir manter apenas seu catálogo.' },
    { text: 'Clique em Aplicar configuração. Os serviços sugeridos são criados inativos: revise preço e duração antes de publicá-los. As assinaturas e os preços existentes não mudam.' },
  ], notes: ['Escolher um segmento de saúde não habilita prontuário nem valida o uso clínico.'], keywords: ['segmento', 'configuração', 'atividade', 'onboarding'],
}];
