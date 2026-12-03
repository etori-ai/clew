// Screenshots the runtime-free copies of the artboards (out/static/<name>.html) at their own size and says
// whether each is the picture the live board gave: name:w:h ...
import { createRequire } from 'node:module';
import fs from 'node:fs';
const { chromium } = createRequire('/workspace/package.json')('@playwright/test');
const out = '/workspace/.claude/canvas-apps/out';
const browser = await chromium.launch();
for (const arg of process.argv.slice(2)) {
  const [name, w = '1440', h = '900'] = arg.split(':');
  const page = await browser.newPage({ viewport: { width: +w, height: +h }, deviceScaleFactor: 1, locale: 'sv-SE' });
  await page.goto(`file://${out}/static/${name}.html`);
  await page.waitForTimeout(1200);
  await page.screenshot({ path: `${out}/static/${name}.png` });
  const same = fs.readFileSync(`${out}/static/${name}.png`).equals(fs.readFileSync(`${out}/${name}.png`));
  console.log(name, same ? 'identical' : 'DIFFERS');
  await page.close();
}
await browser.close();
