import { test, expect, type Page } from '@playwright/test';

async function pickClient(page: Page, name: string) {
  const box = page.getByRole('tabpanel').getByRole('combobox', { name: 'Cliente' }).first();
  await box.click();
  const opt = page.getByRole('listbox').getByRole('option', { name, exact: true });
  await opt.scrollIntoViewIfNeeded();
  await opt.click();
  await expect(box).toContainText(name);
}

// Demo isolada. Regras reais (tipo, opções, obrigatório, salão, segmento, módulo) em tests/db/crm-custom-fields.test.cjs.
// Depende da integração do pai: <CustomFields> na aba Histórico de /admin/crm e demo das 3 RPCs crm_*custom_field*.
test('CRM: dono cria campos, banco valida e ficha guarda informações adicionais', async ({ page }) => {
  await page.route('**/*', (route) => (new URL(route.request().url()).hostname === '127.0.0.1' ? route.continue() : route.abort()));
  await page.goto('/admin/crm');
  await page.getByRole('tab', { name: 'Histórico' }).click();
  await pickClient(page, 'Mariana Alves');
  const block = page.locator('[data-tour="crm-custom-fields"]');
  await expect(block.getByRole('heading', { name: 'Informações adicionais' })).toBeVisible();
  await expect(block.getByText(/^Nenhum campo personalizado/)).toBeVisible();

  await block.getByRole('button', { name: 'Novo campo' }).click();
  await page.getByLabel('Nome do campo').fill('Como conheceu');
  await page.getByRole('combobox', { name: 'Tipo' }).click();
  await page.getByRole('option', { name: 'Lista de opções' }).click();
  await page.getByLabel('Opções (uma por linha)').fill('Instagram\nIndicação');
  await page.getByLabel('Obrigatório ao salvar a ficha').click();
  await page.getByRole('button', { name: 'Criar campo' }).click();
  await expect(page.getByText('Campo criado.', { exact: true })).toBeVisible();

  await block.getByRole('button', { name: 'Novo campo' }).click();
  await page.getByLabel('Nome do campo').fill('Filhos');
  await page.getByRole('combobox', { name: 'Tipo' }).click();
  await page.getByRole('option', { name: 'Número' }).click();
  await page.getByRole('button', { name: 'Criar campo' }).click();
  await expect(block.getByLabel('Filhos')).toBeVisible();

  await block.getByLabel('Filhos').fill('dois');
  await block.getByRole('button', { name: 'Salvar informações' }).click();
  await expect(page.getByText('Preencha os campos obrigatórios.', { exact: true })).toBeVisible();
  await block.getByRole('combobox', { name: 'Como conheceu' }).click();
  await page.getByRole('option', { name: 'Indicação' }).click();
  await block.getByRole('button', { name: 'Salvar informações' }).click();
  await expect(page.getByText('Algum valor não combina com o tipo do campo.', { exact: true })).toBeVisible();
  await block.getByLabel('Filhos').fill('2');
  await block.getByRole('button', { name: 'Salvar informações' }).click();
  await expect(page.getByText('Informações salvas.', { exact: true })).toBeVisible();

  await pickClient(page, 'Lucas Oliveira');
  await expect(block.getByLabel('Filhos')).toHaveValue('');
  await pickClient(page, 'Mariana Alves');
  await expect(block.getByLabel('Filhos')).toHaveValue('2');
  await expect(block.getByRole('combobox', { name: 'Como conheceu' })).toContainText('Indicação');
});

test('CRM: cadastro de animal do tutor e veículo com placa validada', async ({ page }) => {
  await page.route('**/*', (route) => (new URL(route.request().url()).hostname === '127.0.0.1' ? route.continue() : route.abort()));
  await page.goto('/admin/crm');
  await page.getByRole('tab', { name: 'Importar' }).click();
  const settings = page.locator('[data-tour="crm-asset-settings"]');
  await expect(settings.getByRole('switch', { name: 'Animais dos tutores' })).not.toBeChecked();
  await settings.getByRole('switch', { name: 'Animais dos tutores' }).click();
  await settings.getByRole('switch', { name: 'Veículos dos proprietários' }).click();
  await expect(settings.getByRole('switch', { name: 'Veículos dos proprietários' })).toBeChecked();
  await page.getByRole('tab', { name: 'Histórico' }).click();
  await pickClient(page, 'Mariana Alves');
  const assets = page.locator('[data-tour="crm-assets"]');
  await expect(assets.getByRole('heading', { name: 'Animais' })).toBeVisible();
  await expect(assets.getByText('Nenhum animal cadastrado.')).toBeVisible();
  await assets.getByLabel('Nome do animal').fill('Thor');
  await assets.getByLabel('Espécie ou raça').fill('Cão, golden');
  await assets.getByRole('button', { name: 'Adicionar' }).first().click();
  await expect(assets.getByText('Thor')).toBeVisible();

  await assets.getByLabel('Modelo').fill('Onix');
  await assets.getByLabel('Placa').fill('AB-12');
  await assets.getByRole('button', { name: 'Adicionar' }).last().click();
  await expect(page.getByText('Informe uma placa válida.')).toBeVisible();
  await assets.getByLabel('Placa').fill('abc1d23');
  await assets.getByRole('button', { name: 'Adicionar' }).last().click();
  await expect(assets.getByText('ABC1D23')).toBeVisible();
});

test('CRM: importação mostra prévia antes de gravar e só grava após confirmar', async ({ page }) => {
  await page.route('**/*', (route) => (new URL(route.request().url()).hostname === '127.0.0.1' ? route.continue() : route.abort()));
  await page.goto('/admin/crm');
  await page.getByRole('tab', { name: 'Importar' }).click();
  const root = page.locator('[data-tour="crm-import"]');
  await expect(root).toBeVisible();
  const csv = ['Nome;Telefone;E-mail', 'Cliente Novo Importado;(11) 95555-1212;novo@example.com', 'Mariana Alves;(11) 90000-0000;', ';;', ''].join('\n');
  await page.getByTestId('crm-import-file').setInputFiles({ name: 'clientes.csv', mimeType: 'text/csv', buffer: Buffer.from(csv, 'utf8') });
  await root.getByRole('button', { name: /Gerar prévia/ }).click();
  const preview = page.locator('[data-tour="crm-import-preview"]');
  await expect(preview).toBeVisible();
  await expect(preview).toContainText('Cliente Novo Importado');
  await page.getByRole('tab', { name: 'Tarefas' }).click();
  await page.getByRole('tab', { name: 'Histórico' }).click();
  await page.getByRole('tabpanel').getByRole('combobox', { name: 'Cliente' }).first().click();
  await expect(page.getByRole('listbox').getByRole('option', { name: 'Cliente Novo Importado', exact: true })).toHaveCount(0);
  await page.keyboard.press('Escape');
  await page.getByRole('tab', { name: 'Importar' }).click();
  await page.getByTestId('crm-import-file').setInputFiles({ name: 'clientes.csv', mimeType: 'text/csv', buffer: Buffer.from(csv, 'utf8') });
  await root.getByRole('button', { name: /Gerar prévia/ }).click();
  await preview.getByRole('button', { name: /Importar \d+ selecionados/ }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Importar', exact: true }).click();
  await expect(root.locator('[data-tour="crm-import-result"]')).toBeVisible();
  await page.getByRole('tab', { name: 'Histórico' }).click();
  await pickClient(page, 'Cliente Novo Importado');
});
