import { test, expect } from '@playwright/test';

// Tela de recursos na demo isolada: cadastrar, vincular a um serviço, editar e remover (banco em memória da demo).
test('salas e equipamentos: cadastrar, vincular, editar e remover', async ({ page }) => {
  await page.route('**/*', (route) => (new URL(route.request().url()).hostname === '127.0.0.1' ? route.continue() : route.abort()));
  await page.goto('/admin/resources');
  await expect(page.getByRole('main').getByRole('heading', { name: 'Salas e equipamentos' })).toBeVisible();
  await page.getByRole('button', { name: /Novo recurso|Cadastrar o primeiro/ }).first().click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Nome').fill('Sala de laser');
  await dialog.getByLabel('Higienização (min)').fill('15');
  await dialog.getByRole('checkbox').first().check();
  await dialog.getByRole('button', { name: 'Salvar' }).click();
  await expect(page.getByText('Sala de laser')).toBeVisible();
  await expect(page.getByText('15 min de higienização')).toBeVisible();
  await expect(page.getByText('1 serviço(s) usam este recurso')).toBeVisible();
  await page.getByRole('button', { name: 'Editar' }).first().click();
  await page.getByRole('dialog').getByLabel('Nome').fill('Sala 1');
  await page.getByRole('dialog').getByRole('button', { name: 'Salvar' }).click();
  await expect(page.getByText('Sala 1', { exact: true })).toBeVisible();
  page.once('dialog', (d) => d.accept());
  await page.getByRole('button', { name: 'Remover' }).first().click();
  await expect(page.getByText('Nenhum recurso cadastrado')).toBeVisible();
});
