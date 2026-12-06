import { test, expect, type Page } from "@playwright/test";

// Financeiro 2.0 na demonstração: contas com parcelas, baixa parcial, estorno, caixa e comissões. Sem cobrança real.
const offline = (page: Page) => page.route("**/*", (r) => (new URL(r.request().url()).hostname === "127.0.0.1" ? r.continue() : r.abort()));

test("contas a receber: parcelas, baixa parcial e estorno com motivo", async ({ page }) => {
  await offline(page);
  await page.goto("/admin/finance");
  await expect(page.getByRole("heading", { name: "Contas e caixa", level: 1 })).toBeVisible();
  await page.getByRole("button", { name: "Nova conta a receber" }).click();
  const form = page.getByRole("form", { name: "Nova conta a receber" });
  await form.getByLabel("Descrição").fill("Tratamento capilar");
  await form.getByLabel("Valor total (R$)").fill("300,00");
  await form.getByLabel("Parcelas").fill("3");
  await expect(form.getByText(/3 parcelas mensais de cerca de R\$\s?100,00/)).toBeVisible();
  await form.getByRole("button", { name: "Lançar" }).click();
  const list = page.getByRole("list", { name: "Contas a receber" });
  await expect(list.getByRole("button", { name: /Tratamento capilar \(1\/3\)/ })).toBeVisible();
  await list.getByRole("button", { name: /Tratamento capilar \(1\/3\)/ }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("button", { name: "Dar baixa na parcela 1" }).click();
  await dialog.getByLabel("Valor (R$)").fill("40");
  await dialog.getByRole("button", { name: "Confirmar baixa" }).click();
  await expect(dialog.getByText("Pago em parte")).toBeVisible();
  await dialog.getByRole("button", { name: "Estornar" }).click();
  await expect(dialog.getByRole("button", { name: "Confirmar estorno" })).toBeDisabled();
  await dialog.getByLabel("Motivo do estorno").fill("Pix devolvido");
  await dialog.getByRole("button", { name: "Confirmar estorno" }).click();
  await expect(dialog.getByText("Estornada")).toBeVisible();
  await expect(dialog.getByRole("list", { name: "Baixas" })).toContainText("estorno");
});

test("caixa: dinheiro exige caixa aberto; fechamento com diferença exige observação", async ({ page }) => {
  await offline(page);
  await page.goto("/admin/finance");
  const list = page.getByRole("list", { name: "Contas a receber" });
  await list.getByRole("button", { name: /Pacote 4 sessões \(1\/2\)/ }).click();
  let dialog = page.getByRole("dialog");
  await dialog.getByRole("button", { name: "Dar baixa na parcela 1" }).click();
  await dialog.getByLabel("Forma").selectOption("cash");
  await dialog.getByRole("button", { name: "Confirmar baixa" }).click();
  await expect(page.getByText("Abra o caixa para lançar em dinheiro.")).toBeVisible();
  await dialog.getByRole("button", { name: "Fechar" }).last().click();

  await page.getByRole("tab", { name: "Caixa" }).click();
  await page.getByLabel("Valor inicial (R$)").fill("100");
  await page.getByRole("button", { name: "Abrir caixa" }).click();
  await expect(page.getByTestId("cash-expected")).toHaveText(/100,00/);
  await page.getByRole("tab", { name: "A receber" }).click();
  await list.getByRole("button", { name: /Pacote 4 sessões \(1\/2\)/ }).click();
  dialog = page.getByRole("dialog");
  await dialog.getByRole("button", { name: "Dar baixa na parcela 1" }).click();
  await dialog.getByLabel("Forma").selectOption("cash");
  await dialog.getByRole("button", { name: "Confirmar baixa" }).click();
  await expect(dialog.getByText("Baixas e estornos")).toBeVisible();
  await dialog.getByRole("button", { name: "Fechar" }).last().click();

  await page.getByRole("tab", { name: "Caixa" }).click();
  await expect(page.getByTestId("cash-expected")).toHaveText(/340,00/);
  const close = page.getByRole("form", { name: "Fechar caixa" });
  await close.getByLabel(/Valor contado/).fill("330");
  await expect(close.getByRole("status")).toContainText("Diferença");
  await expect(close.getByRole("button", { name: "Fechar caixa" })).toBeDisabled();
  await close.getByLabel(/Observação/).fill("Troco dado a mais");
  await close.getByRole("button", { name: "Fechar caixa" }).click();
  await expect(page.getByRole("list", { name: "Fechamentos" })).toContainText("Troco dado a mais");
  await expect(page.getByRole("button", { name: "Abrir caixa" })).toBeVisible();
});

test("comissão: conta com profissional gera comissão ao receber e fechamento vira conta a pagar", async ({ page }) => {
  await offline(page);
  await page.goto("/admin/finance");
  await page.getByRole("button", { name: "Nova conta a receber" }).click();
  const form = page.getByRole("form", { name: "Nova conta a receber" });
  await form.getByLabel("Descrição").fill("Mechas");
  await form.getByLabel("Valor total (R$)").fill("200");
  await form.getByLabel("Profissional (comissão)").selectOption({ index: 1 });
  await form.getByRole("button", { name: "Lançar" }).click();
  await page.getByRole("list", { name: "Contas a receber" }).getByRole("button", { name: /Mechas/ }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("button", { name: "Dar baixa na parcela 1" }).click();
  await dialog.getByRole("button", { name: "Confirmar baixa" }).click();
  await expect(dialog.getByText(/· Pago/)).toBeVisible();
  await dialog.getByRole("button", { name: "Fechar" }).last().click();
  await page.getByRole("tab", { name: "Comissões" }).click();
  const comm = page.getByRole("list", { name: "Comissões" }).getByRole("listitem").first();
  await comm.getByRole("button", { name: "Fechar e lançar a pagar" }).click();
  await expect(comm.getByRole("button", { name: "Fechar e lançar a pagar" })).toBeDisabled();
  await page.getByRole("tab", { name: "A pagar" }).click();
  await expect(page.getByRole("list", { name: "Contas a pagar" })).toContainText("Comissões —");
});
