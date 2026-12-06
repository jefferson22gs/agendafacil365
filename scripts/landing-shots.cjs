// Capturas da landing em várias larguras (inspeção visual antes/depois). Uso:
//   node scripts/landing-shots.cjs <baseURL> <pasta-de-saída> [seletor]
// Grava PNG por largura e relata overflow horizontal e erros de console. Não envia dados a lugar nenhum.
const { chromium } = require('@playwright/test');
const fs = require('node:fs'), path = require('node:path');

(async () => {
  const [base, out, selector = '#segmentos'] = process.argv.slice(2);
  fs.mkdirSync(out, { recursive: true });
  const browser = await chromium.launch();
  const report = [];
  for (const [w, h] of [[360, 780], [390, 844], [768, 1024], [1280, 900], [1440, 900]]) {
    const page = await browser.newPage({ viewport: { width: w, height: h }, reducedMotion: 'reduce' });
    const errors = [];
    page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text().slice(0, 160)); });
    page.on('pageerror', (e) => errors.push(String(e).slice(0, 160)));
    await page.goto(base, { waitUntil: 'load', timeout: 60000 });
    await page.waitForTimeout(800);
    await page.screenshot({ path: path.join(out, `top-${w}.png`) });
    const el = page.locator(selector).first();
    if (await el.count()) { await el.scrollIntoViewIfNeeded(); await page.waitForTimeout(400); await el.screenshot({ path: path.join(out, `section-${w}.png`) }); }
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    report.push({ width: w, overflowPx: overflow, consoleErrors: errors });
    await page.close();
  }
  await browser.close();
  fs.writeFileSync(path.join(out, 'report.json'), JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report));
})().catch((e) => { console.error(e); process.exit(1); });
