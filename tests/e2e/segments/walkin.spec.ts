import { test, expect, type Page } from "@playwright/test";

// Fila de chegada (encaixe) na demo isolada. Quarta às 19h30: o expediente da demo já terminou, então nenhum agendamento ocupa os profissionais.
const offline = (page: Page) => page.route("**/*", (r) => (new URL(r.request().url()).hostname === "127.0.0.1" ? r.continue() : r.abort()));

async function openQueue(page: Page) {
  await page.clock.setFixedTime(new Date("2026-12-09T19:30:00"));
  await offline(page);
  await page.goto("/admin/reception");
  await page.getByRole("tab", { name: "Fila de chegada" }).click();
}
async function addWalkin(page: Page, name: string, pro?: string) {
  const form = page.getByRole("form", { name: "Pôr na fila" });
  await form.getByLabel("Nome").fill(name);
  await form.getByLabel("Serviço").selectOption({ index: 1 });
  if (pro) await form.getByLabel("Profissional").selectOption({ label: pro });
  await form.getByRole("button", { name: "Pôr na fila" }).click();
  await expect(page.getByRole("list", { name: "Fila de chegada" })).toContainText(name);
}

test("fila de chegada: senhas em ordem, atender cria o atendimento e ele aparece em Agendados", async ({ page }) => {
  await openQueue(page);
  await addWalkin(page, "Rafael Teste");
  await addWalkin(page, "Bruno Teste");
  const items = page.getByTestId("walkin-waiting");
  await expect(items).toHaveCount(2);
  await expect(items.first()).toContainText("#1");
  await expect(items.first()).toContainText("Próximo");
  await expect(items.nth(1)).toContainText("1 na frente");
  await items.first().getByRole("button", { name: "Atender agora" }).click();
  await expect(page.getByText("Senha 1 em atendimento.")).toBeVisible();
  await expect(items).toHaveCount(1);
  await expect(page.getByRole("region", { name: "Já atendidos ou saíram" })).toContainText("Rafael Teste");
  await page.getByRole("tab", { name: "Agendados" }).click();
  const row = page.locator('[data-tour="reception-queue"] > li', { hasText: "Rafael Teste" });
  await expect(row.getByText("Em atendimento", { exact: true })).toBeVisible();
});

test("fila de chegada: passar na frente exige motivo; desistência sai da fila", async ({ page }) => {
  await openQueue(page);
  await addWalkin(page, "Primeiro Cliente");
  await addWalkin(page, "Segundo Cliente");
  const second = page.getByTestId("walkin-waiting").nth(1);
  await second.getByRole("button", { name: "Atender agora" }).click();
  await expect(page.getByText(/Informe o motivo para passar na frente/).first()).toBeVisible();
  await second.getByLabel("Motivo para passar na frente").fill("Primeiro foi ao caixa");
  await second.getByRole("button", { name: "Atender agora" }).click();
  await expect(page.getByText("Senha 2 em atendimento.")).toBeVisible();
  await page.getByTestId("walkin-waiting").first().getByRole("button", { name: "Saiu" }).click();
  await expect(page.getByText("Ninguém esperando")).toBeVisible();
  await expect(page.getByRole("region", { name: "Já atendidos ou saíram" })).toContainText("Desistiu");
});
