// Usage: node capture.mjs Board[:w[:h]] ...   (env MODE, V, SUFFIX). Writes out/<Board><suffix>.png and .json
// (the body's markup and the page's CSS). Before the picture and the dump it makes two things part of the markup that
// a serialised DOM would lose: what a canvas shows (a PDF page drawn by pdf.js becomes an image) and where a scroller
// stands (its content is moved up by the offset), so the picture and the static artboard are the same.
import { createRequire } from 'node:module';
const { chromium } = createRequire('/workspace/package.json')('@playwright/test');
import fs from 'node:fs';
import { createHash } from 'node:crypto';
const out = '/workspace/.claude/canvas-apps/out';
const mode = process.env.MODE ?? 'light';
const browser = await chromium.launch();
let failed = 0;
for (const arg of process.argv.slice(2)) {
  const [name, w = '1440', h = '900'] = arg.split(':');
  const page = await browser.newPage({
    viewport: { width: +w, height: +h },
    deviceScaleFactor: 1,
    locale: 'sv-SE',
    colorScheme: mode,
  });
  page.on('console', m => {
    if (m.type() === 'error') console.log('[console]', name, m.text().slice(0, 300));
  });
  page.on('pageerror', e => {
    failed = 1;
    console.log('[pageerror]', name, String(e).slice(0, 400));
  });
  await page.goto(`http://localhost:5199/?b=${name}&mode=${mode}&v=${process.env.V ?? 'a'}`);
  await page.waitForSelector('body[data-ready]', { timeout: 60000 });
  await page
    .waitForFunction(() => !document.body.dataset.wantsDoc || document.body.dataset.doc === '1', null, {
      timeout: 30000,
    })
    .catch(() => {
      failed = 1;
      console.log('[doc] the document never became ready', name);
    });
  await page.waitForTimeout(900);
  const pinned = await page.evaluate(() => {
    let canvases = 0,
      scrolled = 0;
    // Only the page the reader drew: pdf.js keeps a hidden canvas of its own for measuring text, which stays as it is.
    for (const c of document.querySelectorAll('.clew-pdf-page canvas')) {
      const img = document.createElement('img');
      img.src = c.toDataURL('image/jpeg', 0.92);
      img.alt = '';
      img.dataset.docImg = String(canvases);
      img.style.cssText = `display:block;width:${c.style.width || c.width + 'px'};height:${c.style.height || c.height + 'px'}`;
      c.replaceWith(img);
      canvases++;
    }
    for (const layer of document.querySelectorAll('.clew-pdf-text')) layer.replaceChildren();
    for (const el of document.querySelectorAll('*')) {
      const top = el.scrollTop;
      const first = el.firstElementChild;
      if (top > 0 && first instanceof HTMLElement && el instanceof HTMLElement) {
        el.style.overflow = 'hidden';
        el.scrollTop = 0;
        first.style.marginTop = `-${top}px`;
        scrolled++;
      }
    }
    return { canvases, scrolled };
  });
  await page.waitForTimeout(300);
  const suffix = process.env.SUFFIX ?? '';
  const file = `${out}/${name}${suffix}`;
  await page.screenshot({ path: `${file}.png`, fullPage: process.env.FULL === '1' });
  // A picture is a file of the canvas, never a data address in its markup: the dump names each by a token, which the
  // build replaces with the address the picture got when it was uploaded.
  const pictures = await page.evaluate(() =>
    [...document.querySelectorAll('img[data-doc-img]')].map(img => {
      const data = img.src;
      img.src = `@@IMG:${img.dataset.docImg}@@`;
      return { data, w: img.naturalWidth, h: img.naturalHeight };
    }),
  );
  const names = pictures.map((p, i) => {
    const bytes = Buffer.from(p.data.split(',')[1], 'base64');
    const sha = createHash('sha256').update(bytes).digest('hex').slice(0, 16);
    fs.writeFileSync(`${out}/img-${sha}.jpg`, bytes);
    return sha;
  });
  const dump = await page.evaluate(() => {
    let css = '';
    for (const sheet of document.styleSheets) {
      try {
        for (const r of sheet.cssRules) css += r.cssText + '\n';
      } catch {}
    }
    const html = document.documentElement;
    return {
      css,
      body: document.body.innerHTML,
      htmlAttrs: [...html.attributes].map(a => [a.name, a.value]),
      bodyAttrs: [...document.body.attributes].map(a => [a.name, a.value]),
      scrollH: document.documentElement.scrollHeight,
    };
  });
  dump.body = dump.body.replace(/@@IMG:(\d+)@@/g, (_, i) => `@@IMG:${names[+i]}@@`);
  fs.writeFileSync(`${file}.json`, JSON.stringify(dump));
  console.log(
    name + suffix,
    'ok',
    'scrollHeight',
    dump.scrollH,
    'css',
    dump.css.length,
    'body',
    dump.body.length,
    JSON.stringify(pinned),
    pictures.map((p, i) => `${names[i]}:${p.w}x${p.h}`).join(' '),
  );
  await page.close();
}
await browser.close();
process.exit(failed);
