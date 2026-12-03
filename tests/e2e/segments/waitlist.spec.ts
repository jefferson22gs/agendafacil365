import { test, expect } from '@playwright/test';

// Lista de espera na demo isolada (sem envio de mensagem). Relógio fixo: a demo tem cancelamentos futuros nos próximos dias.
test('lista de espera: oferece vaga cancelada, registra aceite e confirma o agendamento', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-12-09T08:00:00'));
  await page.route('**/*', (route) => (new URL(route.request().url()).hostname === '127.0.0.1' ? route.continue() : route.abort()));
  await page.goto('/admin/waitlist');
  await expect(page.getByRole('main').getByRole('heading', { name: 'Lista de espera' })).toBeVisible();
  await expect(page.getByRole('switch', { name: 'Oferecer automaticamente ao cancelar' })).not.toBeChecked();

  const slots = page.locator('[data-tour="waitlist-slots"] > li');
  await expect(slots.first()).toBeVisible();
  const before = await slots.count();
  await slots.first().getByRole('button', { name: 'Oferecer vaga' }).click();
  await expect(page.getByText(/nenhuma mensagem é enviada automaticamente/i).first()).toBeVisible();
  await expect(slots.first().getByText('Oferta aberta')).toBeVisible();

  const offer = page.locator('[data-tour="waitlist-offers"] > li').first();
  await expect(offer.getByText(/Responde até/)).toBeVisible();
  await offer.getByRole('button', { name: 'Aceitou' }).click();
  await expect(page.getByText('Agendamento confirmado.')).toBeVisible();
  await expect(page.getByText('Nenhuma oferta aberta.')).toBeVisible();
  await expect(page.locator('[data-tour="waitlist-slots"] > li')).toHaveCount(before - 1); // horário reocupado sai da lista
  await expect(page.getByText('Aceita', { exact: true })).toBeVisible();
});
