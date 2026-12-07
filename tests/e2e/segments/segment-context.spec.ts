import { test, expect, type Page } from "@playwright/test";

// Empresa com dois segmentos (salão + pet shop): seletor de atividade troca o menu sem misturar rotinas.
// No celular o menu fica numa gaveta: abre antes de conferir.
async function showMenu(page: Page) {
  if ((page.viewportSize()?.width ?? 1280) < 1024) await page.getByRole("button", { name: "Abrir menu completo" }).click();
}
const offline = (page: Page) => page.route("**/*", (r) => (new URL(r.request().url()).hostname === "127.0.0.1" ? r.continue() : r.abort()));

async function provisionBeautyAndPet(page: Page) {
  await page.goto("/admin/onboarding");
  await page.getByRole("textbox", { name: "Buscar segmento" }).fill("Salão de beleza");
  await page.getByRole("button", { name: /^Salão de beleza/ }).click();
  await page.getByRole("textbox", { name: "Buscar segmento" }).fill("Pet shop");
  await page.getByRole("button", { name: /^Pet shop/ }).click();
  await page.getByRole("button", { name: "Continuar", exact: true }).click();
  await page.getByRole("button", { name: "Continuar", exact: true }).click();
  await page.getByRole("button", { name: "Aplicar configuração" }).click();
  await expect(page.getByRole("heading", { name: "Tudo pronto!" })).toBeVisible();
}

test("seletor de atividade: salão esconde rotinas de pet; visão geral mostra tudo; escolha vale na sessão", async ({ page }) => {
  await offline(page);
  await provisionBeautyAndPet(page);
  await page.goto("/admin");
  await showMenu(page);
  const nav = page.getByRole("navigation", { name: "Menu principal" });
  const select = page.getByTestId("segment-context");
  await expect(select).toBeVisible();
  await expect(select.locator("option")).toHaveText(["Visão geral", "Salão de beleza", "Pet shop"]);
  await expect(nav.getByRole("link", { name: "Galeria" })).toBeVisible();
  await select.selectOption({ label: "Pet shop" });
  await expect(nav.getByRole("link", { name: "Galeria" })).toHaveCount(0);
  await expect(nav.getByRole("link", { name: /Agenda|Agendamentos/ }).first()).toBeVisible();
  await page.reload();
  await showMenu(page);
  await expect(page.getByTestId("segment-context")).toHaveValue("pet_shop");
  await page.getByTestId("segment-context").selectOption({ label: "Salão de beleza" });
  await expect(nav.getByRole("link", { name: "Galeria" })).toBeVisible();
  await page.getByTestId("segment-context").selectOption({ label: "Visão geral" });
  await expect(nav.getByRole("link", { name: "Galeria" })).toBeVisible();
});

test("empresa de um segmento não vê seletor", async ({ page }) => {
  await offline(page);
  await page.goto("/admin");
  await showMenu(page);
  await expect(page.getByRole("navigation", { name: "Menu principal" })).toBeVisible();
  await expect(page.getByTestId("segment-context")).toHaveCount(0);
});

test("serviço por atividade: empresa com dois segmentos escolhe a atividade de cada serviço", async ({ page }) => {
  await offline(page);
  await provisionBeautyAndPet(page);
  await page.goto("/admin/services");
  const select = page.getByRole("combobox", { name: "Atividade do serviço" }).first();
  await expect(select).toHaveValue("");
  await select.selectOption({ label: "Pet shop" });
  await expect(page.getByText("Atividade do serviço atualizada.")).toBeVisible();
  await expect(select).toHaveValue("pet_shop");
});

test("serviço por atividade: empresa de um segmento não vê o seletor", async ({ page }) => {
  await offline(page);
  await page.goto("/admin/services");
  await expect(page.getByRole("combobox", { name: "Atividade do serviço" })).toHaveCount(0);
});
