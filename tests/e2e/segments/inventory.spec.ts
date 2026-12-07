import { test, expect, type Page } from "@playwright/test";

// Estoque na demonstração: item de insumo, pedido com vários itens, recebimento parcial com lote, ajuste com motivo e ficha técnica.
const offline = (page: Page) => page.route("**/*", (r) => (new URL(r.request().url()).hostname === "127.0.0.1" ? r.continue() : r.abort()));

test("estoque: alertas de reposição e vencimento; novo insumo com saldo zero", async ({ page }) => {
  await offline(page);
  await page.goto("/admin/inventory");
  await expect(page.getByRole("heading", { name: "Estoque", level: 1 })).toBeVisible();
  const alerts = page.getByRole("status", { name: "Alertas de estoque" });
  await expect(alerts).toContainText("Repor Tintura 7.0");
  await expect(alerts).toContainText("lote TN-2412");
  await page.getByRole("button", { name: "Novo item" }).click();
  const form = page.getByRole("form", { name: "Novo item" });
  await form.getByLabel("Nome", { exact: true }).fill("Resina composta A2");
  await form.getByLabel("Unidade", { exact: true }).selectOption("g");
  await form.getByLabel("Estoque mínimo").fill("10");
  await form.getByRole("button", { name: "Salvar item" }).click();
  await expect(page.getByTestId("stock-Resina composta A2")).toHaveText("0 g");
});

test("compras: pedido com dois itens, recebimento parcial com lote, depois o restante; saldo soma uma vez", async ({ page }) => {
  await offline(page);
  await page.goto("/admin/inventory");
  await expect(page.getByTestId("stock-Tintura 7.0")).toHaveText("4 un");
  await page.getByRole("tab", { name: "Compras" }).click();
  await page.getByRole("button", { name: "Novo pedido de compra" }).click();
  const form = page.getByRole("form", { name: "Novo pedido de compra" });
  const lines = form.getByTestId("po-line");
  await lines.nth(0).getByLabel("Item", { exact: true }).selectOption({ label: "Tintura 7.0 (un)" });
  await lines.nth(0).getByLabel("Qtd.", { exact: true }).fill("10");
  await lines.nth(0).getByLabel("Custo unit. (R$)").fill("18,90");
  await form.getByRole("button", { name: "Adicionar item" }).click();
  await lines.nth(1).getByLabel("Item", { exact: true }).selectOption({ label: "Luva nitrílica (par)" });
  await lines.nth(1).getByLabel("Qtd.", { exact: true }).fill("50");
  await lines.nth(1).getByLabel("Custo unit. (R$)").fill("0,90");
  await expect(form.getByText(/Total do pedido: R\$\s?234,00/)).toBeVisible();
  await form.getByRole("button", { name: "Criar pedido" }).click();
  const order = page.getByRole("list", { name: "Pedidos de compra" }).getByRole("button", { name: /Pedido nº 1/ });
  await expect(order).toContainText("Aguardando entrega");
  await order.click();
  const dialog = page.getByRole("dialog");
  const recv = dialog.getByRole("form", { name: "Receber mercadoria" });
  await recv.getByLabel("Recebido", { exact: true }).first().fill("6");
  await recv.getByLabel("Lote", { exact: true }).first().fill("TN-2501");
  await recv.getByLabel("Validade", { exact: true }).first().fill("2099-12-31");
  await recv.getByLabel("Recebido", { exact: true }).nth(1).fill("0");
  await recv.getByRole("button", { name: "Confirmar recebimento" }).click();
  await expect(order).toContainText("Recebido em parte");
  await order.click();
  await page.getByRole("dialog").getByRole("button", { name: "Confirmar recebimento" }).click();
  await expect(order).toContainText("Recebido");
  await order.click();
  await page.getByRole("dialog").getByRole("button", { name: /Lançar em contas a pagar/ }).click();
  await page.getByRole("tab", { name: "Itens" }).click();
  await expect(page.getByTestId("stock-Tintura 7.0")).toHaveText("14 un");
  await expect(page.getByTestId("stock-Luva nitrílica")).toHaveText("90 par");
  await page.goto("/admin/finance");
  await page.getByRole("tab", { name: "A pagar" }).click();
  await expect(page.getByRole("list", { name: "Contas a pagar" })).toContainText("Compra nº 1");
});

test("ajuste exige motivo; saldo insuficiente é recusado; movimentação aparece no histórico", async ({ page }) => {
  await offline(page);
  await page.goto("/admin/inventory");
  const row = page.getByRole("list", { name: "Itens de estoque" }).getByRole("listitem").filter({ hasText: "Luva nitrílica" });
  await row.getByRole("button", { name: "Movimentar" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel(/Quantidade/).fill("100");
  await expect(dialog.getByRole("button", { name: "Confirmar" })).toBeDisabled();
  await dialog.getByLabel("Motivo").fill("Caixa rasgada");
  await dialog.getByRole("button", { name: "Confirmar" }).click();
  await expect(page.getByText("Saldo insuficiente.")).toBeVisible();
  await dialog.getByLabel(/Quantidade/).fill("5");
  await dialog.getByRole("button", { name: "Confirmar" }).click();
  await expect(page.getByTestId("stock-Luva nitrílica")).toHaveText("35 par");
  await page.getByRole("tab", { name: "Movimentações" }).click();
  await expect(page.getByRole("list", { name: "Movimentações" })).toContainText("Caixa rasgada");
});

test("ficha técnica: salvar materiais de um serviço", async ({ page }) => {
  await offline(page);
  await page.goto("/admin/inventory");
  await page.getByRole("tab", { name: "Ficha técnica" }).click();
  const first = page.getByRole("list", { name: "Fichas técnicas" }).getByRole("listitem").first();
  await first.getByRole("button", { name: "Editar ficha" }).click();
  await first.getByLabel("Material 1", { exact: true }).selectOption({ label: "Tintura 7.0 (un)" });
  await first.getByLabel("Quantidade do material 1").fill("2");
  await first.getByRole("button", { name: "Salvar ficha" }).click();
  await expect(first).toContainText("Tintura 7.0: 2 un");
});
