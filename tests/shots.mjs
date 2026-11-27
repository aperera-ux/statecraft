// Screenshot helper: node tests/shots.mjs [gameId]
// Needs Playwright: `npm i -D playwright && npx playwright install chromium`, or point PLAYWRIGHT_FROM at another
// project's package.json that already has it installed.
import { createRequire } from 'node:module';
const require = createRequire(process.env.PLAYWRIGHT_FROM ?? import.meta.url);
const { chromium } = require('playwright');

const gameId = process.argv[2];
const out = process.argv[3] ?? 'test-results';
const browser = await chromium.launch({ args: ['--use-gl=angle', '--enable-webgl', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
const errors = [];
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
page.on('pageerror', (e) => errors.push(String(e)));

await page.goto('http://localhost:5190/');
await page.waitForTimeout(3500);
await page.screenshot({ path: `${out}/start.png` });
await page.fill('.search', 'Japan');
await page.click('.country-row >> nth=0');
await page.waitForTimeout(2500);
await page.screenshot({ path: `${out}/start-selected.png` });
if (gameId) {
  await page.goto(`http://localhost:5190/?game=${gameId}`);
  await page.waitForTimeout(4000);
  await page.screenshot({ path: `${out}/game.png` });
  const det = page.locator('.result button.ghost').first();
  if (await det.count()) { await det.click(); await page.waitForTimeout(500); await page.screenshot({ path: `${out}/game-details.png` }); }
  for (const t of ['Factions', 'Relations', 'News', 'Log', 'Dossier']) {
    await page.click(`.tabs button:has-text("${t}")`);
    await page.waitForTimeout(300);
    await page.screenshot({ path: `${out}/tab-${t.toLowerCase()}.png` });
  }
}
await page.setViewportSize({ width: 390, height: 844 });
await page.waitForTimeout(800);
await page.screenshot({ path: `${out}/mobile.png`, fullPage: false });
console.log('errors:', errors.length ? errors.join('\n') : 'none');
await browser.close();
