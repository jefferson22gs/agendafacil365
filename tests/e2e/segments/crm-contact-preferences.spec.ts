import { expect, test, type Page } from '@playwright/test';

async function pickClient(page: Page, name: string) {
  const box = page.getByRole('tabpanel').getByRole('combobox', { name: 'Cliente', exact: true }).first();
  await box.click();
  const option = page.getByRole('listbox').getByRole('option', { name, exact: true });
  await option.scrollIntoViewIfNeeded();
  await option.click();
  await expect(box).toContainText(name);
}

async function openRecord(page: Page) {
  await page.goto('/admin/crm');
  await page.getByRole('tab', { name: 'Histórico' }).click();
  await pickClient(page, 'Mariana Alves');
  return page.getByRole('region', { name: 'Preferências de comunicação' });
}

test.beforeEach(async ({ context, baseURL }) => {
  await context.route('**/*', route => new URL(route.request().url()).origin === baseURL ? route.continue() : route.abort());
});

test('CRM legado: registrar bloqueio de SMS não altera outro cliente nem outros canais', async ({ page }) => {
  const section = await openRecord(page);
  await expect(section.getByText(/SMS e push: apenas registro/)).toBeVisible();
  await section.getByLabel('Canal').selectOption('sms');
  await expect(section.getByText('Permitido · Regra padrão do salão')).toBeVisible();
  await section.getByLabel('Nova decisão').selectOption('blocked');
  await section.getByRole('button', { name: 'Salvar preferência' }).click();
  await expect(section.getByText('Bloqueado · Preferência registrada')).toBeVisible();
  await pickClient(page, 'Lucas Oliveira');
  await section.getByLabel('Canal').selectOption('sms');
  await expect(section.getByText('Permitido · Regra padrão do salão')).toBeVisible();
  await pickClient(page, 'Mariana Alves');
  await expect(section.getByText('Permitido · Regra padrão do salão')).toBeVisible();
  await section.getByLabel('Canal').selectOption('sms');
  await expect(section.getByText('Bloqueado · Preferência registrada')).toBeVisible();
});

test('CRM segmentado: marketing exige consentimento; histórico preserva autorização e revogação', async ({ page }) => {
  await page.goto('/admin/onboarding');
  await page.getByRole('textbox', { name: 'Buscar segmento' }).fill('Consultoria');
  await page.getByRole('button', { name: /^Consultoria/ }).click();
  await page.getByRole('button', { name: 'Continuar', exact: true }).click();
  await page.getByRole('button', { name: 'Continuar', exact: true }).click();
  await page.getByRole('button', { name: 'Aplicar configuração' }).click();
  await expect(page.getByRole('heading', { name: 'Tudo pronto!' })).toBeVisible();
  const section = await openRecord(page);
  await expect(section.getByText('Marketing exige consentimento expresso neste salão.')).toBeVisible();
  await expect(section.getByText('Bloqueado · Regra padrão do salão')).toBeVisible();
  await section.getByLabel('Nova decisão').selectOption('allowed');
  await expect(section.getByLabel('Fundamento').locator('option')).toHaveText(['Consentimento']);
  const save = section.getByRole('button', { name: 'Salvar preferência' });
  await expect(save).toBeDisabled();
  await section.getByLabel('Texto aceito pelo cliente').fill('Aceito receber ofertas pelo WhatsApp na demonstração.');
  await section.getByLabel('Versão do termo').fill('demo-v1');
  await save.click();
  await expect(section.getByText('Permitido · Preferência registrada')).toBeVisible();
  await section.getByLabel('Nova decisão').selectOption('blocked');
  await save.click();
  await expect(section.getByText('Bloqueado · Preferência registrada')).toBeVisible();
  await section.getByText('Histórico de preferências (2)').click();
  const changes = section.getByRole('list', { name: 'Alterações de preferências' }).getByRole('listitem');
  await expect(changes.nth(0)).toContainText('Bloqueado');
  await expect(changes.nth(1)).toContainText('Permitido · Equipe · Consentimento · demo-v1');
});
