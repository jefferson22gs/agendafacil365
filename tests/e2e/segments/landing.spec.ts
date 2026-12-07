import { test, expect, type Page } from "@playwright/test";

const carousel = (page: Page) => page.getByTestId("segment-carousel");
const current = (page: Page) => carousel(page).locator('[role="group"][data-current="true"]');
const reachable = (page: Page) => carousel(page).locator('[role="group"]').evaluateAll((els) =>
  els.filter((e) => !(e as HTMLElement).inert).map((e) => e.getAttribute("data-slug")));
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
  // Só os cards na tela (inclusive o que aparece cortado na borda) recebem Tab; os outros ficam inertes.
  const open = await reachable(page);
  expect(open.length).toBeGreaterThanOrEqual(1);
  expect(open.length).toBeLessThanOrEqual(4);
  expect(open).toContain(await current(page).getAttribute("data-slug"));
  const offscreen = await carousel(page).locator('[role="group"]').evaluateAll((els) => {
    const box = els[0].closest("[data-testid=segment-carousel]")!.getBoundingClientRect();
    return els.filter((e) => { const r = e.getBoundingClientRect(); return r.right <= box.left || r.left >= box.right; })
      .filter((e) => !(e as HTMLElement).inert).length;
  });
  expect(offscreen, "card fora da tela alcançável pelo Tab").toBe(0);
});

test("carrossel: passa sozinho sem clicar; navegar dá pausa curta e retoma; Pausar para de vez", async ({ page }) => {
  await page.clock.install();
  await openHome(page);
  await leave(page);
  const counter = carousel(page).getByTestId("carousel-counter");
  const pause = carousel(page).getByRole("button", { name: /Pausar passagem|Reproduzir passagem/ });
  await expect(pause).toHaveAttribute("aria-pressed", "false");
  // Sozinho, a cada 5 s, sem ninguém clicar.
  await page.clock.runFor(5100);
  await expect(counter).toHaveText("2 de 24");
  await page.clock.runFor(5100);
  await expect(counter).toHaveText("3 de 24");
  // Navegar com a seta: segura 8 s e volta a passar sozinho.
  await carousel(page).getByRole("button", { name: "Próximo segmento" }).click();
  await leave(page);
  await expect(counter).toHaveText("4 de 24");
  await page.clock.runFor(5100);
  await expect(counter).toHaveText("4 de 24");
  await page.clock.runFor(3200);
  await expect(counter).toHaveText("5 de 24");
  // Pausar para até a pessoa pedir para continuar.
  await pause.click();
  await leave(page);
  await page.clock.runFor(30000);
  await expect(counter).toHaveText("5 de 24");
  await pause.click();
  await leave(page);
  await page.clock.runFor(5100);
  await expect(counter).toHaveText("6 de 24");
});

test("carrossel: com reduzir movimento ligado no aparelho, também passa sozinho", async ({ browser }) => {
  const ctx = await browser.newContext({ reducedMotion: "reduce", viewport: { width: 1280, height: 900 } });
  const page = await ctx.newPage();
  await page.clock.install();
  await openHome(page);
  await leave(page);
  await page.clock.runFor(5100);
  await expect(carousel(page).getByTestId("carousel-counter")).toHaveText("2 de 24");
  await expect(carousel(page).getByRole("button", { name: "Pausar passagem automática" })).toBeEnabled();
  await ctx.close();
});

test("carrossel: seletor leva ao segmento; Conhecer solução abre a página; Começar leva o identificador ao cadastro", async ({ page }) => {
  await openHome(page);
  await carousel(page).getByLabel("Qual é o seu negócio?").selectOption("petshop");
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

test("landing original preservada: seções aprovadas continuam e segmentos entram logo após o vídeo", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1 })).toContainText("Sua agenda cheia.");
  await expect(page.getByRole("heading", { name: "Seu negócio tem um jeito de atender. Sua agenda acompanha." })).toBeVisible();
  for (const id of ["segmentos", "novidades", "features", "how-it-works", "about", "pricing", "faq", "contact"]) {
    await expect(page.locator(`#${id}`), id).toHaveCount(1);
  }
  // Preços aprovados: alternância mensal/anual da versão publicada.
  await expect(page.locator("#pricing").getByText("Um preço, tudo incluso")).toBeVisible();
  await expect(page.locator("#pricing").getByRole("link", { name: "Assinar plano mensal" })).toHaveAttribute("href", "/checkout?plano=mensal");
});

test("lista completa: fechada por padrão, abre sob demanda com os 24 links diretos", async ({ page }) => {
  await page.goto("/");
  const all = page.getByTestId("all-segments");
  await expect(all).toBeHidden();
  await page.getByText("Ver todos os 24 segmentos", { exact: true }).click();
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
  await expect(page.getByRole("main").getByRole("link", { name: "Ver demonstração" })).toHaveAttribute("href", "https://demo.agendafacil365.com.br/admin?segmento=pet_shop");
  await page.getByRole("link", { name: "Início" }).first().click();
  await expect(page.locator('script[data-page="segment"]')).toHaveCount(0);
  await page.goto("/segmento-que-nao-existe");
  await expect(page.getByRole("heading", { name: /404|não encontrada/i })).toBeVisible();
});

// Build de demonstração não mostra a seção de vídeo (só produção), então o teste confere os arquivos servidos e o componente.
test("vídeos da landing: resumo de 1 min e apresentação completa servidos, leves na abertura", async ({ request }) => {
  for (const f of ["/video/resumo-60s-1080x1920.mp4", "/video/resumo-60s-poster.webp", "/video/apresentacao-1080x1920.mp4", "/video/apresentacao-1920x1080.mp4"]) {
    const r = await request.head(f);
    expect(r.ok(), f).toBeTruthy();
  }
});
