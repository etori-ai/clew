// Prints doc/utskick.html to app/public/utskick.pdf (and a PNG to look at) in the Playwright container, and
// doc/avtal.html (the contract a person uploads to "Granska avtal") to app/public/avtal.pdf.
import { createRequire } from 'node:module';
const { chromium } = createRequire('/workspace/package.json')('@playwright/test');
const here = '/workspace/.claude/canvas-apps';
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 794, height: 1123 } });
for (const v of ['', '-ai']) {
  await page.goto(`file://${here}/doc/utskick.html${v ? '?ai' : ''}`);
  await page.waitForTimeout(600);
  await page.pdf({
    path: `${here}/app/public/utskick${v}.pdf`,
    format: 'A4',
    printBackground: true,
    preferCSSPageSize: true,
  });
  await page.screenshot({ path: `${here}/out/utskick-doc${v}.png` });
}
const pages = await page.evaluate(() => document.documentElement.scrollHeight);
console.log('pdf ok, document height', pages);
await page.goto(`file://${here}/doc/avtal.html`);
await page.waitForTimeout(400);
await page.pdf({ path: `${here}/app/public/avtal.pdf`, format: 'A4', printBackground: true, preferCSSPageSize: true });
console.log('contract ok, pages', await page.evaluate(() => document.querySelectorAll('.page').length));
await browser.close();
