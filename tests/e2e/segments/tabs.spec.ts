import { test, expect, type Page } from "@playwright/test";

// Comandas na demonstração: abrir, adicionar serviço e produto, fechar com desconto; estoque e financeiro refletem uma vez.
const offline = (page: Page) => page.route("**/*", (r) => (new URL(r.request().url()).hostname === "127.0.0.1" ? r.continue() : r.abort()));

test("comanda: abre, soma serviço e produto, fecha com desconto e o recebimento aparece no financeiro", async ({ page }) => {
  await offline(page);
  await page.goto("/admin/tabs");
  await expect(page.getByRole("heading", { name: "Comandas", level: 1 })).toBeVisible();
  await page.getByRole("form", { name: "Abrir comanda" }).getByLabel("Cliente").selectOption({ index: 1 });
  await page.getByRole("button", { name: "Abrir comanda" }).click();
  const tab = page.getByTestId("open-tab").first();
  const add = tab.getByRole("form", { name: /Adicionar à comanda/ });
  await add.getByLabel("Item", { exact: true }).selectOption({ index: 1 });
  await add.getByLabel("Profissional").selectOption({ index: 1 });
  await add.getByRole("button", { name: "Adicionar" }).click();
  await add.getByLabel("Tipo").selectOption("product");
  await add.getByLabel("Item", { exact: true }).selectOption({ label: "Shampoo Reconstrutor" });
  await add.getByLabel("Qtd.").fill("2");
  await add.getByRole("button", { name: "Adicionar" }).click();
  await expect(tab.getByRole("list", { name: /Itens da comanda/ }).getByRole("listitem")).toHaveCount(2);
  const close = tab.getByRole("form", { name: /Fechar comanda/ });
  await close.getByLabel("Desconto (R$)").fill("10");
  await close.getByRole("button", { name: /Fechar e receber/ }).click();
  await expect(page.getByText(/Comanda fechada: R\$/)).toBeVisible();
  await expect(page.getByTestId("open-tab")).toHaveCount(0);
  await page.getByRole("tab", { name: "Fechadas" }).click();
  await expect(page.getByRole("list", { name: "Comandas fechadas" })).toContainText("Pix");
  await page.goto("/admin/finance");
  await page.getByLabel("Mostrar").first().selectOption("paid");
  await expect(page.getByRole("list", { name: "Contas a receber" })).toContainText("Comanda nº 1");
});

test("comanda: produto sem saldo suficiente não fecha", async ({ page }) => {
  await offline(page);
  await page.goto("/admin/tabs");
  await page.getByRole("form", { name: "Abrir comanda" }).getByLabel("Cliente").selectOption({ index: 2 });
  await page.getByRole("button", { name: "Abrir comanda" }).click();
  const tab = page.getByTestId("open-tab").first();
  const add = tab.getByRole("form", { name: /Adicionar à comanda/ });
  await add.getByLabel("Tipo").selectOption("product");
  await add.getByLabel("Item", { exact: true }).selectOption({ label: "Máscara Hidratante" });
  await add.getByLabel("Qtd.").fill("99");
  await add.getByRole("button", { name: "Adicionar" }).click();
  await tab.getByRole("form", { name: /Fechar comanda/ }).getByRole("button", { name: /Fechar e receber/ }).click();
  await expect(page.getByText("Algum produto não tem saldo suficiente.")).toBeVisible();
  await expect(page.getByTestId("open-tab")).toHaveCount(1);
});
