// src/crawler/render.js
// Optional Chromium rendering via playwright-core. Everything degrades
// gracefully when Chromium is not installed — no function here ever throws.

import fs from 'node:fs';
import path from 'node:path';

const COMMON_SUBPATHS = [
  ['chrome-linux', 'chrome'],
  ['chrome-linux', 'headless_shell'],
  ['chrome-linux', 'chrome-wrapper'],
  ['chrome'],
  ['headless_shell'],
  ['chrome-win', 'chrome.exe'],
  ['chrome-mac', 'Chromium.app', 'Contents', 'MacOS', 'Chromium'],
];

function isFile(p) {
  try {
    return fs.existsSync(p) && fs.statSync(p).isFile();
  } catch {
    return false;
  }
}

function isDir(p) {
  try {
    return fs.existsSync(p) && fs.statSync(p).isDirectory();
  } catch {
    return false;
  }
}

export function findChromiumExecutable() {
  try {
    const base = process.env.CHROMIUM_PATH || '/opt/pw-browsers/chromium';
    if (isFile(base)) return base;
    for (const sub of COMMON_SUBPATHS) {
      const p = path.join(base, ...sub);
      if (isFile(p)) return p;
    }
    // Probe one level deeper (e.g. /opt/pw-browsers/chromium/chromium-1148/chrome-linux/chrome)
    if (isDir(base)) {
      let entries = [];
      try {
        entries = fs.readdirSync(base);
      } catch {
        entries = [];
      }
      for (const entry of entries) {
        const dir = path.join(base, entry);
        if (!isDir(dir)) continue;
        for (const sub of COMMON_SUBPATHS) {
          const p = path.join(dir, ...sub);
          if (isFile(p)) return p;
        }
      }
    }
  } catch {
    /* ignore — treated as unavailable */
  }
  return null;
}

export async function isRenderAvailable() {
  try {
    return findChromiumExecutable() !== null;
  } catch {
    return false;
  }
}

export async function renderPage(url) {
  const consoleErrors = [];
  const executablePath = findChromiumExecutable();
  if (!executablePath) {
    return {
      html: null,
      consoleErrors,
      error: 'Chromium executable not found (set CHROMIUM_PATH or install to /opt/pw-browsers/chromium)',
    };
  }

  let browser = null;
  try {
    const { chromium } = await import('playwright-core');
    browser = await chromium.launch({
      executablePath,
      headless: true,
      args: ['--no-sandbox', '--disable-dev-shm-usage'],
    });
    const context = await browser.newContext({
      viewport: { width: 1366, height: 900 },
      ignoreHTTPSErrors: true,
    });
    const page = await context.newPage();

    // Block heavy resources for speed — we only need the DOM.
    await page.route('**/*', (route) => {
      try {
        const type = route.request().resourceType();
        if (type === 'image' || type === 'font' || type === 'media') {
          route.abort().catch(() => {});
        } else {
          route.continue().catch(() => {});
        }
      } catch {
        try {
          route.continue().catch(() => {});
        } catch {
          /* ignore */
        }
      }
    });

    page.on('console', (msg) => {
      try {
        if (msg.type() === 'error') consoleErrors.push(msg.text());
      } catch {
        /* ignore */
      }
    });
    page.on('pageerror', (err) => {
      consoleErrors.push(String(err && err.message ? err.message : err));
    });

    await page.goto(url, { waitUntil: 'load', timeout: 25000 });
    try {
      await page.waitForLoadState('networkidle', { timeout: 4000 });
    } catch {
      /* best-effort settle only */
    }
    const html = await page.content();
    return { html, consoleErrors, error: null };
  } catch (err) {
    return {
      html: null,
      consoleErrors,
      error: String(err && err.message ? err.message : err),
    };
  } finally {
    if (browser) {
      try {
        await browser.close();
      } catch {
        /* ignore */
      }
    }
  }
}
