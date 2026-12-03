import { test, expect } from '@playwright/test';

// CRM na demo isolada. Regras reais (RLS por papel, isolamento, módulo) em tests/db/crm.test.cjs.
test('CRM: cria tarefa, conclui, cria etiqueta e aplica a um cliente', async ({ page }) => {
  await page.route('**/*', (route) => (new URL(route.request().url()).hostname === '127.0.0.1' ? route.continue() : route.abort()));
  await page.goto('/admin/crm');
  await expect(page.getByRole('main').getByRole('heading', { name: 'CRM' })).toBeVisible();
  const tasks = page.locator('[data-tour="crm-tasks"] > li');
  await expect(tasks).toHaveCount(3);
  await expect(page.getByText(/^Atrasada/).first()).toBeVisible();

  await page.getByRole('button', { name: 'Nova tarefa' }).click();
  await page.getByLabel('O que fazer').fill('Agendar retorno da Mariana');
  await page.getByRole('button', { name: 'Criar tarefa' }).click();
  await expect(page.getByText('Tarefa criada.')).toBeVisible();
  await expect(tasks).toHaveCount(4);

  await page.getByRole('button', { name: 'Concluir: Agendar retorno da Mariana' }).click();
  await expect(page.getByText('Tarefa concluída.')).toBeVisible();
  await expect(tasks).toHaveCount(3);
  await page.getByRole('button', { name: 'Concluídas' }).click();
  await expect(page.getByText('Agendar retorno da Mariana')).toBeVisible();

  await page.getByRole('tab', { name: 'Etiquetas' }).click();
  await page.getByRole('button', { name: 'Nova etiqueta' }).click();
  await page.getByLabel('Nome').fill('Aniversariante');
  await page.getByRole('button', { name: 'Criar etiqueta' }).click();
  await expect(page.locator('[data-tour="crm-tags"]').getByText('Aniversariante')).toBeVisible();

  await page.getByRole('combobox', { name: 'Cliente' }).click();
  await page.getByRole('option', { name: 'João Pereira' }).click();
  const apply = page.getByRole('group', { name: 'Etiquetas do cliente' }).getByRole('button', { name: 'Aniversariante' });
  await expect(apply).toHaveAttribute('aria-pressed', 'false');
  await apply.click();
  await expect(apply).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('button', { name: 'Editar etiqueta Aniversariante' }).click();
  await page.getByLabel('Nome', { exact: true }).fill('Retorno anual');
  await page.getByRole('button', { name: 'Salvar alterações' }).click();
  await expect(page.getByRole('group', { name: 'Etiquetas do cliente' }).getByRole('button', { name: 'Retorno anual' })).toHaveAttribute('aria-pressed', 'true');
});

test('CRM: histórico do cliente reúne agendamentos, etiquetas, tarefas e cadastro', async ({ page }) => {
  await page.route('**/*', (route) => (new URL(route.request().url()).hostname === '127.0.0.1' ? route.continue() : route.abort()));
  await page.goto('/admin/crm');
  await page.getByRole('tab', { name: 'Histórico' }).click();
  await page.getByRole('combobox', { name: 'Cliente' }).click();
  await page.getByRole('option', { name: 'Mariana Alves' }).click();
  const timeline = page.locator('[data-tour="crm-timeline"]');
  await expect(timeline.getByText('Etiqueta aplicada: VIP')).toBeVisible();
  await expect(timeline.getByText('Cadastro do cliente')).toBeVisible();
  await expect(timeline.getByText(/· Agendamento$/).first()).toBeVisible();
  // ordem decrescente: o cadastro é o evento mais antigo
  await expect(timeline.locator('> li').last()).toContainText('Cadastro do cliente');
});

test('CRM: funil cria negócio, move entre etapas, exige motivo ao perder e mostra no histórico', async ({ page }) => {
  await page.route('**/*', (route) => (new URL(route.request().url()).hostname === '127.0.0.1' ? route.continue() : route.abort()));
  await page.goto('/admin/crm');
  await page.getByRole('tab', { name: 'Funil' }).click();
  const board = page.locator('[data-tour="crm-pipeline"]');
  await expect(board.getByRole('heading', { name: 'Novo contato' })).toBeVisible();
  await expect(board.getByRole('heading', { name: 'Perdido' })).toBeVisible();

  await page.getByRole('button', { name: 'Novo negócio' }).click();
  await page.getByLabel('Título').fill('Pacote noiva');
  await page.getByLabel('Valor (R$)').fill('1.250,50');
  await page.getByRole('combobox', { name: 'Cliente' }).click();
  await page.getByRole('option', { name: 'Mariana Alves' }).click();
  await page.getByRole('button', { name: 'Criar negócio' }).click();
  await expect(page.getByText('Negócio criado.')).toBeVisible();
  await expect(board.getByText('R$ 1.250,50').first()).toBeVisible();

  await page.getByRole('combobox', { name: 'Mover Pacote noiva' }).click();
  await page.getByRole('option', { name: 'Proposta enviada' }).click();
  await expect(page.getByText('Negócio movido.')).toBeVisible();
  await expect(page.getByRole('listitem', { name: /Proposta enviada: 1 negócio/ })).toBeVisible();

  await page.getByRole('combobox', { name: 'Mover Pacote noiva' }).click();
  await page.getByRole('option', { name: 'Perdido' }).click();
  const confirm = page.getByRole('button', { name: 'Marcar como perdido' });
  await expect(confirm).toBeDisabled();
  await page.getByLabel('Motivo da perda').fill('Escolheu outra data');
  await confirm.click();
  await expect(page.getByText('Motivo: Escolheu outra data')).toBeVisible();

  await page.getByRole('tab', { name: 'Histórico' }).click();
  await page.getByRole('combobox', { name: 'Cliente' }).click();
  await page.getByRole('option', { name: 'Mariana Alves' }).click();
  await expect(page.locator('[data-tour="crm-timeline"]').getByText('Proposta enviada → Perdido')).toBeVisible();
});

test('CRM: vínculo de responsável legal aparece na ficha e no histórico dos dois clientes', async ({ page }) => {
  await page.route('**/*', (route) => (new URL(route.request().url()).hostname === '127.0.0.1' ? route.continue() : route.abort()));
  await page.goto('/admin/crm');
  await page.getByRole('tab', { name: 'Histórico' }).click();
  await page.getByRole('combobox', { name: 'Cliente' }).click();
  await page.getByRole('option', { name: 'Lucas Oliveira' }).click();
  const rel = page.locator('[data-tour="crm-relationships"]');
  await expect(rel.getByText('Nenhum responsável, dependente ou contato vinculado.')).toBeVisible();
  await rel.getByRole('button', { name: 'Adicionar vínculo' }).click();
  await page.getByRole('combobox', { name: 'Pessoa' }).click();
  await page.getByRole('option', { name: 'Mariana Alves' }).click();
  await page.getByRole('button', { name: 'Salvar vínculo' }).click();
  await expect(page.getByText('Vínculo adicionado.')).toBeVisible();
  await expect(rel.getByText('Mariana Alves')).toBeVisible();
  await expect(rel.getByText('Pode agendar')).toBeVisible();
  await expect(page.locator('[data-tour="crm-timeline"]').getByText('Vínculo adicionado: Mariana Alves')).toBeVisible();

  await page.getByRole('combobox', { name: 'Cliente' }).click();
  await page.getByRole('option', { name: 'Mariana Alves' }).click();
  await expect(rel.getByText(/responsável legal de Lucas Oliveira/)).toBeVisible();
  await expect(page.locator('[data-tour="crm-timeline"]').getByText('Vinculado a Lucas Oliveira')).toBeVisible();
});
