// Capture dashboard screenshots for review: node scripts/screenshots.mjs [outDir]
import { chromium } from 'playwright-core';
import fs from 'node:fs';

const out = process.argv[2] || 'screenshots';
fs.mkdirSync(out, { recursive: true });
const exe = process.env.CHROMIUM_PATH || '/opt/pw-browsers/chromium';
const browser = await chromium.launch({ executablePath: exe, args: ['--no-sandbox'] });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
const shot = (name) => page.screenshot({ path: `${out}/${name}.png` });
const base = process.env.APP_URL || 'http://localhost:4700';

// 1. Audit tab (form + past audits)
await page.goto(`${base}/#audit`, { waitUntil: 'networkidle' });
await page.waitForTimeout(800);
await shot('1-audit-tab');

// 2. Open the latest audit -> results view with score dial
const openBtn = await page.$('button:has-text("Open")');
if (openBtn) {
  await openBtn.click();
  await page.waitForTimeout(2000);
  await shot('2-audit-results');

  // 3. Filter to fails and expand the first failing check (issue + fix blocks)
  const failToggle = await page.$$('button, label, .toggle');
  const search = await page.$('input[placeholder*="earch"], #filter-q, input[type="search"]');
  const rows = await page.$$('.check-head');
  for (const r of rows) {
    const t = await r.textContent();
    if (/fail/i.test(t || '')) { await r.click(); break; }
  }
  await page.waitForTimeout(400);
  const firstFail = await page.$('.check-body');
  if (firstFail) await firstFail.scrollIntoViewIfNeeded();
  await page.waitForTimeout(300);
  await shot('3-check-issue-fix');
}

// 4. Projects tab (memory list with trend sparklines)
await page.goto(`${base}/#projects`, { waitUntil: 'networkidle' });
await page.waitForTimeout(900);
await shot('4-projects');

// 5. Project detail (memory: business, server, overrides, timeline)
const projOpen = await page.$('button:has-text("Open")');
if (projOpen) {
  await projOpen.click();
  await page.waitForTimeout(700);
  await shot('5-project-memory');
}

// 6. Fix bot tab (SSH form + consent + plan area)
await page.goto(`${base}/#fixer`, { waitUntil: 'networkidle' });
await page.waitForTimeout(900);
await shot('6-fix-bot');

// 7. Compare tab — select the before/after pair from our verified run
await page.goto(`${base}/#compare`, { waitUntil: 'networkidle' });
await page.waitForTimeout(900);
const selects = await page.$$('#view select');
if (selects.length >= 2) {
  await selects[0].selectOption({ index: (await selects[0].$$('option')).length - 2 >= 0 ? 1 : 0 }).catch(() => {});
  try {
    await selects[0].selectOption('aud_mtdw80np_55c79260');
    await selects[1].selectOption('aud_mtdw9ikq_043fca05');
  } catch {}
  await page.waitForTimeout(300);
  const cmpBtn = await page.$('#view button:has-text("Compare")');
  if (cmpBtn) await cmpBtn.click();
  await page.waitForTimeout(1500);
}
await shot('7-before-after');

// 8. Content creator — generate a piece (no-LLM fallback) and show validation
await page.goto(`${base}/#content`, { waitUntil: 'networkidle' });
await page.waitForTimeout(900);
const kw = await page.$('#view input');
await shot('8-content-creator');

await browser.close();
console.log('saved to', out, fs.readdirSync(out).join(', '));
