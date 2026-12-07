import { test, expect, type Page } from "@playwright/test";

// Orçamentos e ordens de serviço na demonstração: montar, enviar, registrar aprovação parcial, gerar OS e entregar. Sem envio real.
const offline = (page: Page) => page.route("**/*", (r) => (new URL(r.request().url()).hostname === "127.0.0.1" ? r.continue() : r.abort()));

async function createQuote(page: Page, title: string) {
  await page.goto("/admin/quotes");
  await expect(page.getByRole("heading", { name: "Orçamentos", level: 1 })).toBeVisible();
  await page.getByRole("button", { name: "Novo orçamento" }).click();
  const form = page.getByRole("form", { name: "Novo orçamento" });
  await form.getByLabel("Cliente", { exact: true }).selectOption({ index: 1 });
  await form.getByLabel("Título").fill(title);
  const items = form.getByTestId("quote-item");
  await items.nth(0).getByLabel("Descrição").fill("Polimento técnico");
  await items.nth(0).getByLabel("Valor unitário (R$)").fill("300,00");
  await form.getByRole("button", { name: "Adicionar item" }).click();
  await items.nth(1).getByLabel("Descrição").fill("Vitrificação");
  await items.nth(1).getByLabel("Valor unitário (R$)").fill("500");
  await form.getByLabel("Desconto geral (R$)").fill("50");
  await expect(form.getByTestId("quote-total")).toHaveText(/750,00/);
  await form.getByRole("button", { name: "Salvar rascunho" }).click();
  const row = page.getByRole("list", { name: "Orçamentos" }).getByRole("button", { name: new RegExp(title) });
  await expect(row).toContainText("Rascunho");
  return row;
}

test("orçamento: valor inválido bloqueia salvar", async ({ page }) => {
  await offline(page);
  await page.goto("/admin/quotes");
  await page.getByRole("button", { name: "Novo orçamento" }).click();
  const form = page.getByRole("form", { name: "Novo orçamento" });
  await form.getByLabel("Cliente", { exact: true }).selectOption({ index: 1 });
  await form.getByLabel("Título").fill("Teste");
  await form.getByLabel("Descrição").fill("Item");
  await form.getByLabel("Valor unitário (R$)").fill("12,345");
  await expect(form.getByRole("button", { name: "Salvar rascunho" })).toBeDisabled();
});

test("orçamento: enviar gera link de uso único e congela; aprovação parcial gera OS só com o aprovado", async ({ page }) => {
  await offline(page);
  const row = await createQuote(page, "Estética completa");
  await row.click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("button", { name: "Enviar para aprovação" }).click();
  await expect(dialog.getByLabel("Link de aprovação")).toHaveValue(/\/orcamento\/[0-9a-f]{64}$/);
  await expect(dialog.getByText("Aguardando cliente").first()).toBeVisible();
  await dialog.getByRole("button", { name: "Registrar decisão do cliente" }).click();
  await dialog.getByRole("checkbox", { name: /Vitrificação/ }).uncheck();
  await expect(dialog.getByRole("button", { name: "Registrar", exact: true })).toBeDisabled();
  await dialog.getByLabel("Como o cliente decidiu").fill("Aprovou só o polimento por telefone");
  await dialog.getByRole("button", { name: "Registrar", exact: true }).click();
  await expect(dialog.getByText("Aprovado em parte")).toBeVisible();
  await expect(dialog.getByText(/Aprovado: R\$\s?300,00/)).toBeVisible();
  await dialog.getByRole("button", { name: "Gerar ordem de serviço" }).click();
  await dialog.getByRole("button", { name: "Fechar" }).last().click();
  await expect(row).toContainText("OS gerada");

  await page.goto("/admin/work-orders");
  const os = page.getByRole("list", { name: "Ordens de serviço" }).getByRole("button", { name: /Estética completa/ });
  await expect(os).toContainText("R$");
  await expect(os).toContainText("300,00");
});

test("ordem de serviço: etapas, entrega exige pronta e nome, depois trava", async ({ page }) => {
  await offline(page);
  await page.goto("/admin/work-orders");
  await page.getByRole("button", { name: "Nova ordem" }).click();
  const form = page.getByRole("form", { name: "Nova ordem de serviço" });
  await form.getByLabel("Cliente", { exact: true }).selectOption({ index: 2 });
  await form.getByLabel("Título").fill("Revisão de entrega");
  await form.getByRole("button", { name: "Abrir ordem" }).click();
  const os = page.getByRole("list", { name: "Ordens de serviço" }).getByRole("button", { name: /Revisão de entrega/ });
  await expect(os).toContainText("etapas 0/3");
  await os.click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("checkbox", { name: "Recepção" }).check();
  await expect(dialog.getByRole("checkbox", { name: "Recepção" })).toBeChecked();
  await dialog.getByRole("button", { name: "Em andamento" }).click();
  await dialog.getByRole("button", { name: "Pronta para entrega" }).click();
  await expect(dialog.getByRole("button", { name: "Registrar entrega" })).toBeDisabled();
  await dialog.getByLabel("Quem retirou").fill("Carlos Retirante");
  await dialog.getByRole("button", { name: "Registrar entrega" }).click();
  await expect(dialog.getByText(/Entregue a/)).toBeVisible();
  await expect(dialog.getByRole("checkbox", { name: "Execução" })).toBeDisabled();
  await expect(dialog.getByRole("button", { name: "Cancelar ordem" })).toHaveCount(0);
});

test("link público de orçamento inválido mostra orientação, sem expor dados", async ({ page }) => {
  await offline(page);
  await page.goto("/orcamento/" + "a".repeat(64));
  await expect(page.getByRole("alert")).toContainText("não é válido ou já foi usado");
});

test("entrada da OS: checklist congelado e retirada só por autorizado", async ({ page }) => {
  await offline(page);
  await page.goto("/admin/work-orders");
  await page.getByRole("button", { name: "Nova ordem" }).click();
  const form = page.getByRole("form", { name: "Nova ordem de serviço" });
  await form.getByLabel("Cliente", { exact: true }).selectOption({ index: 1 });
  await form.getByLabel("Título").fill("Higienização interna");
  await form.getByRole("button", { name: "Abrir ordem" }).click();
  await page.getByRole("list", { name: "Ordens de serviço" }).getByRole("button", { name: /Higienização interna/ }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Modelo", { exact: true }).selectOption({ label: "Entrada do veículo" });
  const intake = dialog.getByRole("form", { name: "Registrar entrada" });
  await intake.getByRole("checkbox", { name: "Riscos ou amassados" }).check();
  await intake.getByLabel("Objetos deixados no carro").fill("Guarda-chuva");
  await intake.getByLabel("Nível de combustível").fill("Meio tanque");
  await intake.getByRole("button", { name: "Registrar entrada" }).click();
  await expect(dialog.getByTestId("intake-recorded")).toContainText("Objetos deixados no carro: Guarda-chuva");
  await dialog.getByRole("button", { name: "Definir autorizados" }).click();
  await dialog.getByLabel(/Nomes completos/).fill("João Pereira");
  await dialog.getByRole("button", { name: "Salvar autorizados" }).click();
  await expect(dialog.getByTestId("pickup-people")).toContainText("Titular e João Pereira");
  await dialog.getByRole("button", { name: "Em andamento" }).click();
  await dialog.getByRole("button", { name: "Pronta para entrega" }).click();
  await dialog.getByLabel("Quem retirou").fill("Pessoa Estranha");
  await dialog.getByRole("button", { name: "Registrar entrega" }).click();
  await expect(page.getByText("Essa pessoa não está autorizada a retirar.")).toBeVisible();
  await dialog.getByLabel("Quem retirou").fill("João Pereira");
  await dialog.getByRole("button", { name: "Registrar entrega" }).click();
  await expect(dialog.getByText(/Entregue a/)).toBeVisible();
});

test("OS com veículo: cadastrado no CRM, escolhido na abertura e mostrado no detalhe", async ({ page }) => {
  await offline(page);
  await page.goto("/admin/crm");
  await page.getByRole("tab", { name: "Importar" }).click();
  await page.locator('[data-tour="crm-asset-settings"]').getByRole("switch", { name: "Veículos dos proprietários" }).click();
  await page.getByRole("tab", { name: "Histórico" }).click();
  const box = page.getByRole("tabpanel").getByRole("combobox", { name: "Cliente" }).first();
  await box.click();
  const opt = page.getByRole("listbox").getByRole("option", { name: "Mariana Alves", exact: true });
  await opt.scrollIntoViewIfNeeded();
  await opt.click();
  const assets = page.locator('[data-tour="crm-assets"]');
  await assets.getByLabel("Modelo").fill("Onix");
  await assets.getByLabel("Placa").fill("abc1d23");
  await assets.getByRole("button", { name: "Adicionar" }).last().click();
  await expect(assets.getByText("ABC1D23")).toBeVisible();

  await page.goto("/admin/work-orders");
  await page.getByRole("button", { name: "Nova ordem" }).click();
  const form = page.getByRole("form", { name: "Nova ordem de serviço" });
  await form.getByLabel("Cliente", { exact: true }).selectOption({ label: "Mariana Alves" });
  await form.getByLabel("Veículo").selectOption({ label: "Onix · ABC1D23" });
  await form.getByLabel("Título").fill("Revisão do Onix");
  await form.getByRole("button", { name: "Abrir ordem" }).click();
  await page.getByRole("list", { name: "Ordens de serviço" }).getByRole("button", { name: /Revisão do Onix/ }).click();
  await expect(page.getByRole("dialog").getByTestId("asset-label")).toHaveText("Veículo: Onix · ABC1D23");
});
