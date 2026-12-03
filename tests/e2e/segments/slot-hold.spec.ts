import { test, expect } from '@playwright/test';
const DEMO_SALON_SLUG = 'studio-bella-demo'; // mesmo valor de src/config/demo.ts

const offline = (page: import('@playwright/test').Page) =>
  page.route('**/*', (route) => (new URL(route.request().url()).hostname === '127.0.0.1' ? route.continue() : route.abort()));

// Regras reais (grade, expiração, chave, limite) em tests/db/slot-holds.test.cjs. Aqui: o que o cliente e o dono veem.
test('página pública: escolher horário mostra que ele ficou reservado por 10 minutos', async ({ page }) => {
  await offline(page);
  await page.goto(`/s/${DEMO_SALON_SLUG}`);
  const services = page.locator('button[aria-pressed]').filter({ hasText: /min/ });
  await services.nth(0).click();
  await page.getByRole('button', { name: 'Próximo' }).click();
  await page.getByRole('button', { name: /^Escolher / }).first().click();
  await page.getByRole('button', { name: 'Próximo' }).click();
  await page.getByRole('grid').getByRole('gridcell', { disabled: false }).last().click();
  await page.getByRole('button', { name: '10:00' }).click();
  await expect(page.getByText('Horário das 10:00 reservado para você por 10 minutos.')).toBeVisible();
});

test('configurações: dono liga a reserva temporária (começa desligada)', async ({ page }) => {
  await offline(page);
  await page.goto('/admin/settings?aba=agendamento');
  const toggle = page.getByRole('switch', { name: 'Segurar horário durante o agendamento' });
  await expect(toggle).not.toBeChecked();
  await toggle.click();
  await expect(page.getByText('Reserva temporária ligada.')).toBeVisible();
  await expect(toggle).toBeChecked();
});
