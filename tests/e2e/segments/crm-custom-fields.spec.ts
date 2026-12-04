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

test('CRM: delegação — vínculo não basta; pedido, aprovação com código, aceite pela conta, agendamento e revogação', async ({ page }) => {
  await page.route('**/*', (route) => (new URL(route.request().url()).hostname === '127.0.0.1' ? route.continue() : route.abort()));
  await page.goto('/admin/crm');
  await page.getByRole('tab', { name: 'Histórico' }).click();
  await pickClient(page, 'Lucas Oliveira');
  const dlg = page.locator('[data-tour="crm-delegations"]');
  // sem vínculo marcado, o pedido é recusado
  await dlg.getByRole('button', { name: 'Pedir autorização' }).click();
  await page.getByRole('combobox', { name: 'Pessoa autorizada' }).click();
  await page.getByRole('option', { name: 'Mariana Alves' }).click();
  await page.getByLabel('Como a autorização foi comprovada').fill('Mãe apresentou RG e certidão na recepção');
  await page.getByRole('button', { name: 'Registrar pedido' }).click();
  await expect(page.getByText('Antes, marque no vínculo que essa pessoa pode agendar ou recebe avisos.')).toBeVisible();
  await page.getByRole('button', { name: 'Cancelar' }).click();
  // cria o vínculo e pede de novo
  const rel = page.locator('[data-tour="crm-relationships"]');
  await rel.getByRole('button', { name: 'Adicionar vínculo' }).click();
  await page.getByRole('combobox', { name: 'Pessoa' }).click();
  await page.getByRole('option', { name: 'Mariana Alves' }).click();
  await page.getByRole('button', { name: 'Salvar vínculo' }).click();
  await expect(page.getByText('Vínculo adicionado.')).toBeVisible();
  await dlg.getByRole('button', { name: 'Pedir autorização' }).click();
  await page.getByRole('combobox', { name: 'Pessoa autorizada' }).click();
  await page.getByRole('option', { name: 'Mariana Alves' }).click();
  await page.getByLabel('Como a autorização foi comprovada').fill('Mãe apresentou RG e certidão na recepção');
  await page.getByRole('button', { name: 'Registrar pedido' }).click();
  await expect(dlg.getByText('Aguardando revisão')).toBeVisible();
  await dlg.getByRole('button', { name: 'Aprovar e gerar código' }).click();
  const code = (await page.getByTestId('delegation-code').textContent())!.trim();
  expect(code).toMatch(/^[0-9A-F]{12}$/);
  await page.getByRole('button', { name: 'Entendi' }).click();
  await expect(dlg.getByText('Aprovada — aguardando aceite')).toBeVisible();

  // a pessoa autorizada (conta da demo) aceita e agenda
  await page.goto('/profile');
  const area = page.locator('[data-tour="delegated-agenda"]');
  await area.getByLabel('Código de autorização recebido no estabelecimento').fill(code);
  await area.getByRole('button', { name: 'Aceitar autorização' }).click();
  await expect(page.getByText('Autorização aceita.')).toBeVisible();
  await area.getByRole('combobox', { name: 'Serviço' }).click();
  await page.getByRole('option').first().click();
  await area.getByRole('combobox', { name: 'Profissional' }).click();
  await page.getByRole('option').first().click();
  await area.getByLabel('Data').fill(new Date(Date.now() + 3 * 86400000).toISOString().slice(0, 10));
  await area.getByRole('group', { name: 'Horários disponíveis' }).getByRole('button', { name: '10:00' }).click();
  await area.getByRole('button', { name: /Agendar para Lucas/ }).click();
  await expect(page.getByText(/Agendamento de Lucas enviado/)).toBeVisible();

  // gestor revoga; a área deixa de mostrar a autorização
  await page.goto('/admin/crm');
  await page.getByRole('tab', { name: 'Histórico' }).click();
  await pickClient(page, 'Lucas Oliveira');
  await dlg.getByRole('button', { name: 'Revogar' }).click();
  await page.getByLabel('Motivo').fill('Guarda alterada');
  await page.getByRole('button', { name: 'Revogar' }).last().click();
  await expect(dlg.getByText('Revogada')).toBeVisible();
  await page.goto('/profile');
  await expect(page.locator('[data-tour="delegated-agenda"]').getByText('Nenhuma autorização ativa.')).toBeVisible();
});

test('CRM: fusão de duplicados — compara lado a lado, mostra impacto, une só após confirmar e esconde o absorvido', async ({ page }) => {
  await page.route('**/*', (route) => (new URL(route.request().url()).hostname === '127.0.0.1' ? route.continue() : route.abort()));
  await page.goto('/admin/crm');
  await page.getByRole('tab', { name: 'Duplicados' }).click();
  const merge = page.locator('[data-tour="crm-merge"]');
  const pair = merge.getByRole('list', { name: 'Possíveis duplicados' }).getByRole('listitem').filter({ hasText: 'Fernanda C.' });
  await expect(pair).toContainText('mesmo telefone');
  await pair.getByRole('button', { name: 'Comparar' }).click();
  const prev = page.locator('[data-tour="crm-merge-preview"]');
  await expect(prev.getByText('fe.costa@example.com')).toBeVisible();
  // garante que Fernanda Costa (cadastro antigo) é o principal
  if (!(await prev.getByText(/Principal \(fica\): Fernanda Costa/).isVisible())) await prev.getByRole('button', { name: 'Trocar principal' }).click();
  await expect(prev.getByText(/Principal \(fica\): Fernanda Costa/)).toBeVisible();
  await prev.getByRole('button', { name: 'Unir cadastros' }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Voltar' }).click();
  await expect(prev).toBeVisible(); // cancelar não une
  await prev.getByRole('button', { name: 'Unir cadastros' }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Unir', exact: true }).click();
  await expect(page.getByText('Cadastros unidos. O histórico ficou no cadastro principal.')).toBeVisible();
  await expect(merge.getByText('Fernanda C.')).toHaveCount(0);
  // o absorvido não aparece mais na escolha de cliente
  await page.getByRole('tab', { name: 'Histórico' }).click();
  await page.getByRole('tabpanel').getByRole('combobox', { name: 'Cliente' }).first().click();
  await expect(page.getByRole('listbox').getByRole('option', { name: 'Fernanda C.', exact: true })).toHaveCount(0);
  await expect(page.getByRole('listbox').getByRole('option', { name: 'Fernanda Costa', exact: true })).toHaveCount(1);
});

test('CRM: empresas — CNPJ alfanumérico aceito com máscara, DV errado recusado, pessoa ligada com papel comercial', async ({ page }) => {
  await page.route('**/*', (route) => (new URL(route.request().url()).hostname === '127.0.0.1' ? route.continue() : route.abort()));
  await page.goto('/admin/crm');
  await page.getByRole('tab', { name: 'Empresas' }).click();
  const co = page.locator('[data-tour="crm-companies"]');
  await expect(co.getByText('Nenhuma empresa cadastrada.')).toBeVisible();
  await co.getByRole('button', { name: 'Nova empresa' }).click();
  await page.getByLabel('Razão social').fill('Clínica Exemplo Ltda');
  await page.getByLabel('CNPJ (opcional)').fill('12.ABC.345/01DE-36');
  await expect(page.getByRole('alert')).toHaveText('CNPJ inválido. Confira os dígitos verificadores.');
  await expect(page.getByRole('button', { name: 'Cadastrar empresa' })).toBeDisabled();
  await page.getByLabel('CNPJ (opcional)').fill('12.abc.345/01de-35');
  await page.getByRole('button', { name: 'Cadastrar empresa' }).click();
  await expect(page.getByText('Empresa cadastrada.')).toBeVisible();
  await expect(co.getByText('12.ABC.345/01DE-35')).toBeVisible();
  await co.getByRole('button', { name: 'Ligar pessoa' }).click();
  await page.getByRole('combobox', { name: 'Pessoa' }).click();
  await page.getByRole('option', { name: 'Mariana Alves', exact: true }).click();
  await page.getByRole('combobox', { name: 'Papel' }).click();
  await page.getByRole('option', { name: 'Contratante' }).click();
  await page.getByRole('button', { name: 'Ligar', exact: true }).click();
  await expect(co.getByText('Mariana Alves · Contratante')).toBeVisible();
});
