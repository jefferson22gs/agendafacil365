import { test, expect, type Page } from "@playwright/test";

// Seletor de segmento da demonstração: troca menu, nomes e módulos do estabelecimento fictício, sem rede e sem dado real.
const offline = (page: Page) => page.route("**/*", (r) => (new URL(r.request().url()).hostname === "127.0.0.1" ? r.continue() : r.abort()));
async function showMenu(page: Page) {
  if ((page.viewportSize()?.width ?? 1280) < 1024) await page.getByRole("button", { name: "Abrir menu completo" }).click();
}

test("demo: escolher Oficina mostra ordens de serviço e esconde a galeria; Pet shop troca Clientes por Tutores", async ({ page }) => {
  await offline(page);
  await page.goto("/admin");
  const picker = page.getByTestId("demo-segment");
  await expect(picker).toBeVisible();
  await expect(picker.locator("option:not([disabled])")).toHaveCount(25);
  await picker.selectOption({ label: "Oficina mecânica" });
  await expect(page.getByText("Demonstração como Oficina mecânica.")).toBeVisible();
  await showMenu(page);
  const nav = page.getByRole("navigation", { name: "Menu principal" });
  await expect(nav.getByRole("link", { name: "Ordens de serviço" })).toBeVisible();
  await expect(nav.getByRole("link", { name: "Galeria" })).toHaveCount(0);
  // Segunda troca: recarrega para começar com o menu fechado também no celular (a escolha fica salva na aba).
  await page.reload();
  await page.getByTestId("demo-segment").selectOption({ label: "Pet shop" });
  await expect(page.getByText("Demonstração como Pet shop.")).toBeVisible();
  await showMenu(page);
  await expect(nav.getByRole("link", { name: "Tutores" })).toBeVisible();
  await expect(page.getByTestId("demo-segment")).toHaveValue("pet_shop");
});

test("demo: ?segmento= vindo da landing já abre no segmento e some da URL", async ({ page }) => {
  await offline(page);
  await page.goto("/admin?segmento=barbearia");
  await expect(page.getByTestId("demo-segment")).toHaveValue("barbearia");
  await expect(page).toHaveURL(/\/admin$/);
  await showMenu(page);
  await expect(page.getByRole("navigation", { name: "Menu principal" }).getByRole("link", { name: "Barbeiros" })).toBeVisible();
});

test("demo: segmento de saúde não libera módulo clínico restrito", async ({ page }) => {
  await offline(page);
  await page.goto("/admin?segmento=odontologia");
  await expect(page.getByTestId("demo-segment")).toHaveValue("odontologia");
  await showMenu(page);
  const nav = page.getByRole("navigation", { name: "Menu principal" });
  await expect(nav.getByRole("link", { name: "Pacientes" })).toBeVisible();
  await expect(nav.getByRole("link", { name: /Prontuário|Odontograma|Convênios/ })).toHaveCount(0);
});
