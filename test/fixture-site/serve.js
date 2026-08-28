// Fixture site with deliberately seeded SEO defects, used to validate the auditor.
// Run: node test/fixture-site/serve.js  (port 4799)
//
// Seeded defects (expected audit failures):
//  - robots.txt: Disallow /css/, Crawl-delay, noindex line, PerplexityBot blocked, no Sitemap line for variants
//  - sitemap.xml lists a noindexed page and a redirecting page
//  - duplicate <title> on /about.html and /contact.html; missing meta description on several pages
//  - two H1s on /about.html; skipped heading level on /services/plumbing.html
//  - images without alt; generic "click here" anchors; internal link to /broken (404) and /redirect-a (chain)
//  - /redirect-a -> /redirect-b -> /final.html (2-hop chain)
//  - /old-page returns 200 with "Page not found" text (soft 404)
//  - /secret.html serves X-Robots-Tag: noindex header while HTML has no meta robots
//  - bare LocalBusiness type (not a subtype), geo with 2 decimals, phone mismatch between schema and footer
//  - FAQPage JSON-LD present; HowTo JSON-LD present (deprecated)
//  - near-duplicate location pages (manama vs riffa, >90% similar)
//  - lead form with 6 required fields + reCAPTCHA v2 widget markup
//  - hidden text block with a prompt-injection string (check 422)
//  - section-opening pronoun paragraphs; no heading ids; no key-facts block
import express from 'express';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const __dirname = dirname(fileURLToPath(import.meta.url));
const app = express();

app.get('/robots.txt', (req, res) => {
  res.type('text/plain').send(`User-agent: *
Disallow: /css/
Crawl-delay: 5
noindex: /private/

User-agent: PerplexityBot
Disallow: /

User-agent: GPTBot
Disallow: /
`);
});

app.get('/sitemap.xml', (req, res) => {
  const base = `http://localhost:${PORT}`;
  res.type('application/xml').send(`<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
  <url><loc>${base}/</loc><lastmod>2026-08-01</lastmod></url>
  <url><loc>${base}/about.html</loc><lastmod>2026-08-01</lastmod></url>
  <url><loc>${base}/contact.html</loc><lastmod>2026-08-01</lastmod></url>
  <url><loc>${base}/services/plumbing.html</loc><lastmod>2026-08-01</lastmod></url>
  <url><loc>${base}/locations/manama.html</loc><lastmod>2026-08-01</lastmod></url>
  <url><loc>${base}/locations/riffa.html</loc><lastmod>2026-08-01</lastmod></url>
  <url><loc>${base}/hidden.html</loc><lastmod>2026-08-01</lastmod></url>
  <url><loc>${base}/redirect-a</loc><lastmod>2026-08-01</lastmod></url>
</urlset>`);
});

app.get('/redirect-a', (req, res) => res.redirect(301, '/redirect-b'));
app.get('/redirect-b', (req, res) => res.redirect(301, '/final.html'));
app.get('/old-page', (req, res) => res.status(200).send('<html><head><title>Page not found</title></head><body><p>Page not found</p></body></html>'));
app.get('/secret.html', (req, res) => {
  res.set('X-Robots-Tag', 'noindex');
  res.send('<html><head><title>Secret page on Acme Plumbing</title></head><body><h1>Secret</h1><p>Internal page.</p></body></html>');
});

app.use(express.static(join(__dirname, 'public')));
app.use((req, res) => res.status(404).send('<html><head><title>404</title></head><body><p>Not here.</p></body></html>'));

const PORT = process.env.FIXTURE_PORT || 4799;
app.listen(PORT, () => console.log(`Fixture site on http://localhost:${PORT}`));
