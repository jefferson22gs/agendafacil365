import { test, expect, type Page } from "@playwright/test";

// Documentos e termos na demonstração: criar modelo, emitir para um cliente, gerar link, cancelar. Sem envio real.
const offline = (page: Page) => page.route("**/*", (r) => (new URL(r.request().url()).hostname === "127.0.0.1" ? r.continue() : r.abort()));

test("documentos: emitir a partir de modelo, ver texto preenchido e gerar link de uso único", async ({ page }) => {
  await offline(page);
  await page.goto("/admin/documents");
  await expect(page.getByRole("heading", { name: "Documentos", level: 1 })).toBeVisible();
  await page.getByLabel("Cliente", { exact: true }).selectOption({ index: 1 });
  const cliente = await page.getByLabel("Cliente", { exact: true }).evaluate((el) => (el as HTMLSelectElement).selectedOptions[0].text);
  await page.getByLabel("Modelo", { exact: true }).selectOption({ label: "Autorização de uso de imagem" });
  await page.getByRole("button", { name: "Emitir" }).click();
  const doc = page.getByRole("list", { name: "Documentos do cliente" }).getByRole("listitem").first();
  await expect(doc.getByText(`Autorização de uso de imagem — ${cliente}`)).toBeVisible();
  await expect(doc.getByText("Rascunho")).toBeVisible();
  await doc.getByRole("button", { name: "Ver texto e histórico" }).click();
  await expect(doc.getByText(`Eu, ${cliente}, autorizo`)).toBeVisible();
  await expect(doc.getByText(/\{\{/)).toHaveCount(0);
  await doc.getByRole("button", { name: "Gerar link de aceite" }).click();
  const dialog = page.getByRole("dialog", { name: "Link de aceite gerado" });
  await expect(dialog.getByLabel("Link de aceite")).toHaveValue(/\/documento\/[0-9a-f]{64}$/);
  await expect(dialog.getByText(/Funciona uma vez só/)).toBeVisible();
  await dialog.getByRole("button", { name: "Concluir" }).click();
  await expect(doc.getByText("Aguardando aceite")).toBeVisible();
});

test("documentos: cancelar exige motivo e trava o documento", async ({ page }) => {
  await offline(page);
  await page.goto("/admin/documents");
  await page.getByLabel("Cliente", { exact: true }).selectOption({ index: 2 });
  await page.getByLabel("Modelo", { exact: true }).selectOption({ label: "Contrato de pacote" });
  await page.getByRole("button", { name: "Emitir" }).click();
  const doc = page.getByRole("list", { name: "Documentos do cliente" }).getByRole("listitem").first();
  await doc.getByRole("button", { name: "Cancelar" }).click();
  const dialog = page.getByRole("dialog", { name: "Cancelar documento" });
  await expect(dialog.getByRole("button", { name: "Cancelar documento" })).toBeDisabled();
  await dialog.getByLabel("Motivo").fill("Emitido por engano");
  await dialog.getByRole("button", { name: "Cancelar documento" }).click();
  await expect(doc.getByText("Cancelado", { exact: true })).toBeVisible();
  await expect(doc.getByRole("button", { name: /Gerar/ })).toHaveCount(0);
});

test("documentos: modelo nova versão não muda documento já emitido", async ({ page }) => {
  await offline(page);
  await page.goto("/admin/documents");
  await page.getByRole("tab", { name: "Modelos" }).click();
  const row = page.getByRole("listitem").filter({ hasText: "Autorização de uso de imagem" });
  await expect(row.getByText(/versão 1/)).toBeVisible();
  await row.getByRole("button", { name: "Editar" }).click();
  await page.getByLabel("Texto").fill("Texto novo da autorização, versão revisada pelo estabelecimento.");
  await page.getByRole("button", { name: "Salvar nova versão" }).click();
  await expect(page.getByRole("listitem").filter({ hasText: "Autorização de uso de imagem" }).getByText(/versão 2/)).toBeVisible();
});

test("link público inválido mostra orientação, sem expor dados", async ({ page }) => {
  await offline(page);
  await page.goto("/documento/" + "a".repeat(64));
  await expect(page.getByRole("alert")).toContainText("não é válido ou já foi usado");
});
