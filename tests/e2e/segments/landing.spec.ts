import { test, expect } from "@playwright/test";

// Cenário 9: landing e páginas de segmento em desktop e celular (projetos do playwright.config).
test("home: seção de segmentos troca o conteúdo por segmento e leva à página própria", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1 })).toContainText("Todos os segmentos");
  const section = page.locator("#segmentos");
  await section.scrollIntoViewIfNeeded();
  await section.getByRole("button", { name: "365 Pet" }).click();
  await section.getByRole("button", { name: "Pet shop" }).click();
  await expect(section.getByRole("heading", { level: 3, name: "Pet shop" })).toBeVisible();
  await expect(section.getByText("Banho e tosa agendados por animal")).toBeVisible();
  await section.getByRole("button", { name: "365 Dental" }).click();
  await expect(section.getByRole("heading", { level: 3, name: "Odontologia" })).toBeVisible();
  await expect(section.getByText("Em validação regulatória").first()).toBeVisible();
  await section.getByRole("link", { name: "Conhecer a solução" }).click();
  await expect(page).toHaveURL(/\/odontologia$/);
});

test("página de segmento: SEO próprio, estado honesto dos recursos e FAQ", async ({ page }) => {
  await page.goto("/odontologia");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Sistema para clínica odontológica");
  await expect(page).toHaveTitle(/clínica odontológica/);
  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute("href", "https://agendafacil365.com.br/odontologia");
  await expect(page.locator('meta[name="description"]')).toHaveAttribute("content", /Prontuário e odontograma em validação/);
  await expect(page.locator('script[type="application/ld+json"][data-page="segment"]')).toHaveCount(2);
  const features = page.getByRole("region", { name: /Funcionalidades para/ });
  await expect(features.getByText("Odontograma e plano de tratamento.")).toBeVisible();
  await expect(features.getByText("Em validação regulatória").first()).toBeVisible();
  await page.getByRole("button", { name: "O prontuário já está disponível?" }).click();
  await expect(page.getByText(/validação regulatória \(CFO\/LGPD\)/)).toBeVisible();
});

test("página de segmento: título e canonical voltam ao sair; slug inexistente cai no 404", async ({ page }) => {
  await page.goto("/petshop");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Sistema para pet shop e banho e tosa");
  await page.getByRole("link", { name: "Início" }).first().click();
  await expect(page.locator('script[data-page="segment"]')).toHaveCount(0);
  await page.goto("/segmento-que-nao-existe");
  await expect(page.getByRole("heading", { name: /404|não encontrada/i })).toBeVisible();
});
