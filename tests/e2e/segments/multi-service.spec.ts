import { test, expect } from '@playwright/test';
const DEMO_SALON_SLUG = 'studio-bella-demo'; // mesmo valor de src/config/demo.ts (usa import.meta.env, inviável no runner)

// Página pública na demo isolada: dois serviços no carrinho, grade carregada, horário escolhido e etapa de dados.
// Não valida a gravação no servidor (a demo não tem banco); isso está em tests/db/appointment-items.test.cjs.
test('página pública: vários serviços chegam à escolha de horário', async ({ page }) => {
  await page.route('**/*', (route) => (new URL(route.request().url()).hostname === '127.0.0.1' ? route.continue() : route.abort()));
  await page.goto(`/s/${DEMO_SALON_SLUG}`);
  const services = page.locator('button[aria-pressed]').filter({ hasText: /min/ });
  await expect(services.first()).toBeVisible();
  await services.nth(0).click();
  await services.nth(1).click();
  await expect(services.nth(0)).toHaveAttribute('aria-pressed', 'true');
  await expect(services.nth(1)).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('button', { name: 'Próximo' }).click();
  await page.getByRole('button', { name: /^Escolher / }).first().click();
  await page.getByRole('button', { name: 'Próximo' }).click();
  // Dia útil futuro dentro do mês exibido (células desabilitadas = passado ou fechado).
  await page.getByRole('grid').getByRole('gridcell', { disabled: false }).last().click();
  await expect(page.getByRole('button', { name: '09:00' })).toBeVisible();
  await page.getByRole('button', { name: '10:00' }).click();
  await page.getByRole('button', { name: 'Próximo' }).click();
  await expect(page.getByPlaceholder('(00) 00000-0000')).toBeVisible();
});
