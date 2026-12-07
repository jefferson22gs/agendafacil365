import { test, expect, type Page } from "@playwright/test";

// Modo suporte do lado da empresa: pedido pendente com motivo; aprovar dá prazo; encerrar corta o acesso; histórico registra.
const offline = (page: Page) => page.route("**/*", (r) => (new URL(r.request().url()).hostname === "127.0.0.1" ? r.continue() : r.abort()));

test("empresa aprova o suporte com prazo e encerra; histórico mostra cada passo", async ({ page }) => {
  await offline(page);
  await page.goto("/admin/settings?aba=avisos");
  const card = page.getByTestId("support-access");
  await expect(card).toContainText("Ajudar a configurar a lista de espera");
  await expect(card).toContainText("somente leitura");
  await card.getByRole("button", { name: "Aprovar" }).click();
  await expect(card.getByText(/Suporte com acesso até/)).toBeVisible();
  await card.getByRole("button", { name: "Encerrar agora" }).click();
  await expect(card).toContainText("Nenhum pedido.");
  await card.getByText("Histórico").click();
  await expect(card.getByRole("listitem")).toHaveCount(3);
  await expect(card).toContainText("Aprovado");
  await expect(card).toContainText("Encerrado");
});

test("empresa recusa o pedido de suporte", async ({ page }) => {
  await offline(page);
  await page.goto("/admin/settings?aba=avisos");
  const card = page.getByTestId("support-access");
  await card.getByRole("button", { name: "Recusar" }).click();
  await expect(card).toContainText("Nenhum pedido.");
});

test("funções da equipe: dono define e remove a função de um profissional", async ({ page }) => {
  await offline(page);
  await page.goto("/admin/settings?aba=avisos");
  const card = page.getByTestId("staff-roles");
  const first = card.getByRole("list", { name: "Equipe" }).getByRole("listitem").first();
  await first.getByRole("combobox").selectOption({ label: "Estoquista" });
  await expect(first).toContainText("Pode: estoque e compras");
  await first.getByRole("combobox").selectOption({ label: "Sem função" });
  await expect(first).not.toContainText("Pode:");
});
