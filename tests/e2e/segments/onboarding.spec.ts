import { test, expect } from '@playwright/test';
import { SEGMENTS } from '../../../src/features/segments/catalog';

// Uma jornada de configuração por segmento; não substitui a homologação de cada profissão.
for (const segment of SEGMENTS) {
  test(`${segment.label}: selecionar, retomar e aplicar o modelo`, async ({ page }) => {
    await page.route('**/*', route => {
      const url = new URL(route.request().url());
      return url.hostname === '127.0.0.1' ? route.continue() : route.abort();
    });
    await page.goto('/admin/onboarding');
    await page.getByRole('textbox', { name: 'Buscar segmento' }).fill(segment.label);
    await page.getByRole('button', { name: new RegExp(`^${segment.label}`) }).click();
    await page.getByRole('button', { name: 'Continuar', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Como você trabalha?' })).toBeVisible();
    await page.reload();
    await expect(page.getByRole('heading', { name: 'Como você trabalha?' })).toBeVisible();
    await page.getByRole('button', { name: 'Continuar', exact: true }).click();
    await expect(page.getByText(segment.label, { exact: false }).filter({ hasText: 'Principal:' }).last()).toBeVisible();
    await page.getByRole('button', { name: 'Aplicar configuração' }).click();
    await expect(page.getByRole('heading', { name: 'Tudo pronto!' })).toBeVisible();
  });
}
