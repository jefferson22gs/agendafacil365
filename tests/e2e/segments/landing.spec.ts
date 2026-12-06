import { test, expect, type Page } from "@playwright/test";

const carousel = (page: Page) => page.getByTestId("segment-carousel");
const current = (page: Page) => carousel(page).locator('[role="group"][aria-hidden="false"]');
const counter = async (page: Page) => (await carousel(page).getByTestId("carousel-counter").textContent())?.trim();

/** Tira mouse e foco do carrossel sem rolar a página (clicar no body rola até o topo e o tira de vista). */
async function leave(page: Page) {
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await page.mouse.move(1, 1);
}

async function openHome(page: Page) {
  await page.goto("/");
  await carousel(page).scrollIntoViewIfNeeded();
  await expect(current(page)).toHaveCount(1);
}

// Cenário 9: landing e páginas de segmento em desktop e celular (projetos do playwright.config).
test("carrossel: 24 segmentos, cada um uma vez, navegação manual percorre todos e volta ao início", async ({ page }) => {
  await openHome(page);
  const total = 24;
  await expect(carousel(page).getByTestId("carousel-counter")).toHaveText(`1 de ${total}`);
  const seen: string[] = [];
  for (let i = 0; i < total; i++) {
    seen.push((await current(page).getAttribute("data-slug"))!);
    await carousel(page).getByRole("button", { name: "Próximo segmento" }).click();
  }
  expect(new Set(seen).size).toBe(total);
  expect(await counter(page)).toBe(`1 de ${total}`);
  expect(await current(page).getAttribute("data-slug")).toBe(seen[0]);
});

test("carrossel: ordem estável na sessão (recarregar mantém), slides ocultos fora do Tab", async ({ page }) => {
  await openHome(page);
  const order = await carousel(page).locator('[role="group"]').evaluateAll((els) => els.map((e) => e.getAttribute("data-slug")));
  await page.reload();
  await carousel(page).scrollIntoViewIfNeeded();
  expect(await carousel(page).locator('[role="group"]').evaluateAll((els) => els.map((e) => e.getAttribute("data-slug")))).toEqual(order);
  // Só os 2 links do slide visível são alcançáveis; os demais estão inertes.
  const reachable = await carousel(page).locator('[role="group"]').evaluateAll((els) =>
    els.filter((e) => !(e as HTMLElement).inert).flatMap((e) => [...e.querySelectorAll("a")]).length);
  expect(reachable).toBe(2);
});

test("carrossel: passa sozinho, pausa no clique e continua pausado até Reproduzir", async ({ page }) => {
  await page.clock.install();
  await openHome(page);
  await leave(page);
  const pause = carousel(page).getByRole("button", { name: /Pausar passagem|Reproduzir passagem/ });
  await expect(pause).toHaveAttribute("aria-pressed", "false");
  await page.clock.runFor(7100);
  await expect(carousel(page).getByTestId("carousel-counter")).toHaveText("2 de 24");
  await pause.click();
  await expect(pause).toHaveAttribute("aria-pressed", "true");
  await leave(page);
  await page.clock.runFor(30000);
  await expect(carousel(page).getByTestId("carousel-counter")).toHaveText("2 de 24");
  // Navegação manual também mantém a pausa.
  await carousel(page).getByRole("button", { name: "Próximo segmento" }).click();
  await leave(page);
  await page.clock.runFor(30000);
  await expect(carousel(page).getByTestId("carousel-counter")).toHaveText("3 de 24");
  await pause.click();
  await leave(page);
  await page.clock.runFor(7100);
  await expect(carousel(page).getByTestId("carousel-counter")).toHaveText("4 de 24");
});

test("carrossel: movimento reduzido desliga a passagem automática", async ({ browser }) => {
  const ctx = await browser.newContext({ reducedMotion: "reduce", viewport: { width: 1280, height: 900 } });
  const page = await ctx.newPage();
  await page.clock.install();
  await openHome(page);
  await leave(page);
  await page.clock.runFor(30000);
  await expect(carousel(page).getByTestId("carousel-counter")).toHaveText("1 de 24");
  await expect(carousel(page).getByRole("button", { name: "Reproduzir passagem automática" })).toBeDisabled();
  await ctx.close();
});

test("carrossel: seletor leva ao segmento; Conhecer solução abre a página; Começar leva o identificador ao cadastro", async ({ page }) => {
  await openHome(page);
  await carousel(page).getByLabel("Ir para").selectOption("petshop");
  await expect(current(page)).toHaveAttribute("data-slug", "petshop");
  await expect(current(page).getByRole("link", { name: /Começar neste segmento/ })).toHaveAttribute("href", "/register?segmento=pet_shop");
  await expect(current(page).getByText("Prontuário")).toHaveCount(0);
  await current(page).getByRole("link", { name: /Conhecer solução/ }).click();
  await expect(page).toHaveURL(/\/petshop$/);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Sistema para pet shop e banho e tosa");
});

test("carrossel: imagem que falha mostra o fundo da marca, sem quebrar o slide", async ({ page }) => {
  await page.route("**/segments/*", (r) => r.abort());
  await openHome(page);
  await expect(current(page).getByTestId("slide-fallback")).toBeVisible();
  await expect(current(page).getByRole("link", { name: /Conhecer solução/ })).toBeVisible();
});

test("carrossel: foto do slide carrega em WebP; se a foto falhar entra a ilustração", async ({ page }) => {
  await openHome(page);
  const img = current(page).locator("img");
  await expect(img).toHaveAttribute("src", /\/segments\/[a-z-]+-1200\.webp$/);
  await expect.poll(() => img.evaluate((el) => (el as HTMLImageElement).naturalWidth)).toBeGreaterThan(0);
  await page.route("**/segments/*.webp", (r) => r.abort());
  await page.reload();
  await carousel(page).scrollIntoViewIfNeeded();
  await expect(current(page).locator("img")).toHaveAttribute("src", /\/segments\/[a-z-]+\.svg$/);
});

test("lista completa: todos os segmentos com link direto, sem esperar a rotação", async ({ page }) => {
  await page.goto("/");
  const all = page.getByTestId("all-segments");
  await expect(all.getByRole("link")).toHaveCount(24);
  await all.getByRole("link", { name: "Odontologia" }).click();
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
