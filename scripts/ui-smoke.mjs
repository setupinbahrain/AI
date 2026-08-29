// UI smoke test: load each tab, collect console errors, verify key elements.
import { chromium } from 'playwright-core';
import fs from 'node:fs';

const exeCandidates = ['/opt/pw-browsers/chromium', '/opt/pw-browsers/chromium/chrome'];
let exe = process.env.CHROMIUM_PATH || null;
if (!exe) {
  for (const c of exeCandidates) {
    try {
      const st = fs.statSync(c);
      if (st.isFile()) { exe = c; break; }
      if (st.isDirectory()) {
        for (const sub of ['chrome', 'chrome-linux/chrome', 'chrome-linux/headless_shell']) {
          if (fs.existsSync(`${c}/${sub}`)) { exe = `${c}/${sub}`; break; }
        }
        if (exe) break;
      }
    } catch {}
  }
}
console.log('chromium:', exe);
const browser = await chromium.launch({ executablePath: exe, args: ['--no-sandbox'] });
const page = await browser.newPage();
const errors = [];
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text().slice(0, 200)); });
page.on('pageerror', (e) => errors.push('PAGEERROR: ' + String(e).slice(0, 300)));

for (const tab of ['audit', 'projects', 'fixer', 'compare', 'content', 'settings']) {
  await page.goto(`http://localhost:4700/#${tab}`, { waitUntil: 'networkidle' });
  await page.waitForTimeout(700);
  const text = (await page.textContent('#view').catch(() => '')) || '';
  console.log(`tab=${tab} len=${text.length} sample="${text.replace(/\s+/g, ' ').slice(0, 90)}"`);
}
// Open latest audit and expand a check row
await page.goto('http://localhost:4700/#audit', { waitUntil: 'networkidle' });
await page.waitForTimeout(700);
const openBtns = await page.$$('button:has-text("Open")');
if (openBtns.length) {
  await openBtns[0].click();
  await page.waitForTimeout(1500);
  const rows = await page.$$('.check-head');
  console.log('check rows rendered:', rows.length);
  if (rows.length) {
    await rows[0].click();
    await page.waitForTimeout(300);
    const bodyText = (await page.textContent('.check-body').catch(() => '')) || '';
    console.log('expanded row has issue/fix blocks:', bodyText.includes('What is the issue') && bodyText.includes('How to fix it'));
    console.log('has memory buttons:', bodyText.includes('not applicable') || bodyText.includes('remembered'));
  }
}
// Projects tab detail
await page.goto('http://localhost:4700/#projects', { waitUntil: 'networkidle' });
await page.waitForTimeout(800);
const projText = (await page.textContent('#view').catch(() => '')) || '';
console.log('projects tab mentions localhost:', projText.includes('localhost'));
console.log('CONSOLE ERRORS:', errors.length ? errors : 'none');
await browser.close();
