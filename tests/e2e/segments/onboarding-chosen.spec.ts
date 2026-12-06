import { test, expect } from "@playwright/test";

// Cenário 8: segmento escolhido na landing chega pré-selecionado no assistente; o dono confirma e aplica.
test("segmento escolhido na landing vem pré-selecionado no onboarding", async ({ page }) => {
  await page.route("**/*", (route) => (new URL(route.request().url()).hostname === "127.0.0.1" ? route.continue() : route.abort()));
  await page.goto("/");
  await page.evaluate(() => localStorage.setItem("agendafacil365.chosenSegment", "pet_shop"));
  await page.goto("/admin/onboarding");
  await expect(page.getByRole("button", { name: /^Pet shop/ })).toHaveAttribute("aria-pressed", "true");
  await page.getByRole("button", { name: "Continuar", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Como você trabalha?" })).toBeVisible();
});

test("valor inválido guardado não pré-seleciona nada", async ({ page }) => {
  await page.route("**/*", (route) => (new URL(route.request().url()).hostname === "127.0.0.1" ? route.continue() : route.abort()));
  await page.goto("/");
  await page.evaluate(() => localStorage.setItem("agendafacil365.chosenSegment", "<script>"));
  await page.goto("/admin/onboarding");
  await expect(page.locator('[aria-pressed="true"]')).toHaveCount(0);
});
