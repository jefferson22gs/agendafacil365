import { test, expect } from '@playwright/test';

// Bloqueios na demo isolada: criar férias de um dia, conferir a lista e remover.
test('bloqueios e férias: criar e remover', async ({ page }) => {
  await page.route('**/*', (route) => (new URL(route.request().url()).hostname === '127.0.0.1' ? route.continue() : route.abort()));
  await page.goto('/admin/blocks');
  await expect(page.getByRole('main').getByRole('heading', { name: 'Bloqueios e férias' })).toBeVisible();
  await page.getByRole('button', { name: /Novo bloqueio|Cadastrar bloqueio/ }).first().click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Motivo (opcional, uso interno)').fill('Recesso de fim de ano');
  await dialog.getByRole('button', { name: 'Salvar' }).click();
  await expect(page.getByText('Recesso de fim de ano', { exact: false })).toBeVisible();
  await expect(page.getByText('Todo o estabelecimento')).toBeVisible();
  page.once('dialog', (d) => d.accept());
  await page.getByRole('button', { name: 'Remover' }).first().click();
  await expect(page.getByText('Nenhum bloqueio futuro')).toBeVisible();
});
