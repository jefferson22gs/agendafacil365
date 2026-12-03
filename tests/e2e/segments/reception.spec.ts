import { test, expect } from '@playwright/test';

// Recepção na demo isolada. Relógio fixo numa quarta às 08:00 (demo não gera agendamentos aos domingos e,
// antes do expediente, todos os de hoje ainda estão pendentes/confirmados).
test('recepção: check-in, atendimento, finalização e painel só com iniciais', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-12-09T08:00:00'));
  await page.route('**/*', (route) => (new URL(route.request().url()).hostname === '127.0.0.1' ? route.continue() : route.abort()));
  await page.goto('/admin/reception');
  await expect(page.getByRole('main').getByRole('heading', { name: 'Recepção' })).toBeVisible();
  const first = page.locator('[data-tour="reception-queue"] > li').first();
  await expect(first).toBeVisible();
  await first.getByRole('button', { name: 'Chegou' }).click();
  await expect(first.getByText('Chegou', { exact: true })).toBeVisible();
  await first.getByRole('button', { name: 'Iniciar atendimento' }).click();
  await expect(page.locator('[data-tour="reception-queue"] > li').first().getByText('Em atendimento', { exact: true })).toBeVisible();

  await page.getByRole('button', { name: 'Painel de chamada' }).click();
  const board = page.locator('[data-tour="reception-board"]');
  await expect(board.getByText('Pode entrar', { exact: false })).toBeVisible();
  await expect(board.locator('li p').first()).toHaveText(/^[A-ZÀ-Ú]\.( [A-ZÀ-Ú]\.)?$/);
  await board.getByRole('button', { name: 'Voltar' }).click();

  await page.locator('[data-tour="reception-queue"] > li').first().getByRole('button', { name: 'Finalizar' }).click();
  await expect(page.getByText('Finalizado', { exact: true }).first()).toBeVisible();
});
