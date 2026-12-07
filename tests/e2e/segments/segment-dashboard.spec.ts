import { test, expect, type Page } from "@playwright/test";

// Painel inicial: "Rotina de hoje" com indicadores reais da demonstração, filtrados pela atividade escolhida.
const offline = (page: Page) => page.route("**/*", (r) => (new URL(r.request().url()).hostname === "127.0.0.1" ? r.continue() : r.abort()));
async function showMenu(page: Page) {
  if ((page.viewportSize()?.width ?? 1280) < 1024) await page.getByRole("button", { name: "Abrir menu completo" }).click();
}

test("legado: rotina de hoje mostra agenda e itens para repor; atalho leva ao estoque", async ({ page }) => {
  await offline(page);
  await page.goto("/admin");
  const panel = page.getByTestId("segment-dashboard");
  await expect(panel).toBeVisible();
  await expect(panel.getByText("Agendamentos hoje")).toBeVisible();
  await expect(panel.getByTestId("metric-stock_low")).toHaveText("1");
  await panel.getByRole("link", { name: /Itens para repor/ }).click();
  await expect(page).toHaveURL(/\/admin\/inventory$/);
});

test("salão + pet shop: trocar atividade no menu atualiza o título da rotina", async ({ page }) => {
  await offline(page);
  await page.goto("/admin/onboarding");
  await page.getByRole("textbox", { name: "Buscar segmento" }).fill("Salão de beleza");
  await page.getByRole("button", { name: /^Salão de beleza/ }).click();
  await page.getByRole("textbox", { name: "Buscar segmento" }).fill("Pet shop");
  await page.getByRole("button", { name: /^Pet shop/ }).click();
  await page.getByRole("button", { name: "Continuar", exact: true }).click();
  await page.getByRole("button", { name: "Continuar", exact: true }).click();
  await page.getByRole("button", { name: "Aplicar configuração" }).click();
  await expect(page.getByRole("heading", { name: "Tudo pronto!" })).toBeVisible();
  await page.goto("/admin");
  await expect(page.getByRole("heading", { name: "Rotina de hoje", exact: true })).toBeVisible();
  await showMenu(page);
  await page.getByTestId("segment-context").selectOption({ label: "Pet shop" });
  if ((page.viewportSize()?.width ?? 1280) < 1024) await page.keyboard.press("Escape");
  await expect(page.getByRole("heading", { name: "Rotina de hoje · Pet shop" })).toBeVisible();
});
