import { test, expect, type Page } from "@playwright/test";

// Matrículas na demonstração: chamada com crédito único, reposição, novo plano, matrícula e mensalidades sem duplicar.
const offline = (page: Page) => page.route("**/*", (r) => (new URL(r.request().url()).hostname === "127.0.0.1" ? r.continue() : r.abort()));

test("chamada: presença usa 1 crédito do pacote e não marca duas vezes; falta avisada gera reposição", async ({ page }) => {
  await offline(page);
  await page.goto("/admin/memberships");
  await expect(page.getByRole("heading", { name: "Matrículas", level: 1 })).toBeVisible();
  const call = page.getByRole("list", { name: "Chamada 07:00" });
  const rows = call.getByRole("listitem");
  await expect(rows).toHaveCount(2);
  const pacote = rows.filter({ hasText: "5 crédito(s)" });
  await pacote.getByRole("button", { name: "Presente" }).click();
  await expect(page.getByText("Presença marcada (1 crédito usado).")).toBeVisible();
  await expect(rows.filter({ hasText: "4 crédito(s)" }).getByText("Presente", { exact: true })).toBeVisible();
  const mensal = rows.filter({ hasNotText: "crédito" });
  await mensal.getByRole("button", { name: "Faltou (avisou)" }).click();
  await expect(page.getByText("Falta registrada com direito a reposição.")).toBeVisible();
});

test("plano novo, matrícula e mensalidades: segunda geração não duplica", async ({ page }) => {
  await offline(page);
  await page.goto("/admin/memberships");
  await page.getByRole("tab", { name: "Planos" }).click();
  await page.getByRole("button", { name: "Novo plano" }).click();
  const form = page.getByRole("form", { name: "Novo plano" });
  await form.getByLabel("Nome").fill("Funcional 3x");
  await form.getByLabel(/Mensalidade/).fill("189,90");
  await form.getByLabel(/Aulas por semana/).fill("3");
  await form.getByRole("button", { name: "Salvar plano" }).click();
  await expect(page.getByRole("list", { name: "Planos" })).toContainText("Funcional 3x");
  await page.getByRole("tab", { name: "Alunos" }).click();
  const enroll = page.getByRole("form", { name: "Nova matrícula" });
  await enroll.getByLabel("Aluno").selectOption({ index: 3 });
  await enroll.getByLabel("Plano").selectOption({ label: "Funcional 3x" });
  await enroll.getByRole("button", { name: "Matricular" }).click();
  await expect(page.getByRole("list", { name: "Matrículas" })).toContainText("Funcional 3x");
  await page.getByRole("tab", { name: "Mensalidades" }).click();
  await page.getByRole("button", { name: "Gerar mensalidades" }).click();
  await expect(page.getByText(/2 mensalidade\(s\) gerada\(s\)/)).toBeVisible();
  await page.getByRole("button", { name: "Gerar mensalidades" }).click();
  await expect(page.getByText("Nenhuma mensalidade nova: já estavam geradas.")).toBeVisible();
  await page.goto("/admin/finance");
  await expect(page.getByRole("list", { name: "Contas a receber" })).toContainText("Mensalidade");
});
