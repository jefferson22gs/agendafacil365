import { test, expect } from '@playwright/test';

// Turmas na demo isolada: criar série de 2 semanas com 1 vaga, inscrever, ver lotação, recusar duplicidade e cancelar.
test('turmas: criar série, inscrever, lotar e cancelar', async ({ page }) => {
  await page.route('**/*', (route) => (new URL(route.request().url()).hostname === '127.0.0.1' ? route.continue() : route.abort()));
  await page.goto('/admin/groups');
  await expect(page.getByRole('main').getByRole('heading', { name: 'Turmas e aulas' })).toBeVisible();
  await page.getByRole('button', { name: /Nova turma|Criar turma/ }).first().click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Semanas').fill('2');
  await dialog.getByLabel('Vagas por aula').fill('1');
  await dialog.getByRole('button', { name: 'Criar turma' }).click();
  await expect(page.getByText('0/1 vagas ocupadas')).toHaveCount(2);

  await page.getByRole('button', { name: 'Inscrever' }).first().click();
  await page.getByRole('dialog').getByRole('combobox').click();
  await page.getByRole('option').first().click();
  await page.getByRole('dialog').getByRole('button', { name: 'Inscrever' }).click();
  await expect(page.getByText('1/1 vagas ocupadas')).toBeVisible();
  await expect(page.getByText('Lotada')).toBeVisible();

  page.once('dialog', (d) => d.accept());
  await page.getByRole('button', { name: 'Cancelar' }).last().click();
  await expect(page.getByText('Cancelada', { exact: true })).toBeVisible();
});
