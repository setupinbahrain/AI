#!/usr/bin/env python3
"""Generate product encyclopedia pages (≥5k words) + tools + persona hubs."""
from __future__ import annotations

import json
import sys
from datetime import date
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(Path(__file__).resolve().parent))

from products import PERSONAS, PRODUCTS, BY_SLUG  # noqa: E402
from pedia_content import (  # noqa: E402
    build_article_html,
    product_article_schema,
    product_faq_schema,
    product_service_schema,
    product_speakable_schema,
    words,
)

BASE = "https://www.hmx-global.com"
EMAIL = "info@hmx-global.com"
TODAY = date.today().isoformat()
FORMSUBMIT = f"https://formsubmit.co/{EMAIL}"


def esc(s: str) -> str:
    return (
        s.replace("&", "&amp;")
        .replace("<", "&lt;")
        .replace(">", "&gt;")
        .replace('"', "&quot;")
    )


def ld(obj) -> str:
    return json.dumps(obj, ensure_ascii=False, separators=(",", ":"))


def breadcrumbs(items):
    els = []
    for i, (name, url) in enumerate(items, 1):
        href = url if url.startswith("http") else BASE + url
        els.append({"@type": "ListItem", "position": i, "name": name, "item": href})
    return {"@context": "https://schema.org", "@type": "BreadcrumbList", "itemListElement": els}


def crumb_html(items):
    parts = []
    for i, (name, url) in enumerate(items):
        if i < len(items) - 1:
            parts.append(f'<a href="{esc(url)}">{esc(name)}</a>')
        else:
            parts.append(f'<span aria-current="page">{esc(name)}</span>')
    return '<nav class="breadcrumbs" aria-label="Breadcrumb">' + " / ".join(parts) + "</nav>"


def mega_nav(current: str) -> str:
    products_by_cat = {}
    for p in PRODUCTS:
        products_by_cat.setdefault(p["category"], []).append(p)

    def ac(href: str) -> str:
        if current == href or current.rstrip("/") == href.rstrip("/"):
            return ' aria-current="page"'
        if href == "/products/" and current.startswith("/products/"):
            return ' aria-current="page"'
        if href == "/tools/" and current.startswith("/tools/"):
            return ' aria-current="page"'
        return ""

    cats_html = ""
    for cat, items in products_by_cat.items():
        links = "".join(
            f'<a href="/products/{p["slug"]}/"><strong>{esc(p["name"])}</strong>{esc(p["product_name"])}</a>'
            for p in items[:6]
        )
        cats_html += f"<div><h4>{esc(cat)}</h4>{links}</div>"

    return f'''
    <div class="mega-wrap" data-mega>
      <button type="button" class="mega-btn" aria-expanded="false" aria-haspopup="true">Products</button>
      <div class="mega" role="region" aria-label="Products menu">
        <div class="mega-grid">{cats_html}</div>
        <div class="persona-row">
          <a href="/products/">All products encyclopedia</a>
          <a href="/for/owners/">For Owners</a>
          <a href="/for/designers/">For Designers</a>
          <a href="/for/contractors/">For Contractors</a>
          <a href="/tools/scan-to-bim-calculator/">Scan-to-BIM calculator</a>
        </div>
      </div>
    </div>
    <a href="/services/bim/scan-to-bim/"{ac("/services/bim/scan-to-bim/")}>Scan-to-BIM</a>
    <a href="/infrastructure-tunnel-bim/"{ac("/infrastructure-tunnel-bim/")}>Infrastructure</a>
    <a href="/projects/"{ac("/projects/")}>Projects</a>
    <a href="/pricing/"{ac("/pricing/")}>Pricing</a>
    <a href="/tools/scan-to-bim-calculator/"{ac("/tools/")}>Tools</a>
    <a class="btn" href="/contact/">Get a quote</a>'''


def page(*, path, title, description, canonical, nav_current, body, schemas=None, og_image="/assets/og-home.svg"):
    schemas = schemas or []
    schema_tags = "\n".join(f'<script type="application/ld+json">{ld(s)}</script>' for s in schemas)
    html = f'''<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>{esc(title)}</title>
<meta name="description" content="{esc(description)}" />
<meta name="author" content="Waqas Akram" />
<link rel="canonical" href="{esc(canonical)}" />
<meta property="og:locale" content="en_US" />
<meta property="og:type" content="article" />
<meta property="og:title" content="{esc(title)}" />
<meta property="og:description" content="{esc(description)}" />
<meta property="og:url" content="{esc(canonical)}" />
<meta property="og:image" content="{BASE}{og_image}" />
<meta property="og:site_name" content="HMX-Global Engineering" />
<meta name="robots" content="index,follow,max-image-preview:large,max-snippet:-1" />
<link rel="preload" href="/css/style.css" as="style" />
<link rel="preconnect" href="https://fonts.googleapis.com" />
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
<link href="https://fonts.googleapis.com/css2?family=Fraunces:opsz,wght@9..144,500;9..144,650;9..144,700&family=Sora:wght@400;500;600;700&display=swap" rel="stylesheet" />
<link rel="stylesheet" href="/css/style.css" />
<link rel="stylesheet" href="/css/dwell.css" />
{schema_tags}
</head>
<body>
<div class="reading-progress" aria-hidden="true"></div>
<a class="skip" href="#main">Skip to content</a>
<div class="top"><div class="wrap">
  <span>Consulting products for BIM &amp; Scan-to-BIM · Islamabad base · US · UK · GCC remote</span>
  <a href="/contact/">Book a scoping call</a>
</div></div>
<header class="site">
  <div class="wrap bar">
    <a class="brand" href="/">
      <strong>HMX-Global</strong>
      <span>Engineering · Digital Delivery</span>
    </a>
    <button class="navtoggle" type="button" aria-label="Open menu" aria-expanded="false"><span></span><span></span><span></span></button>
    <nav class="menu" aria-label="Primary">
      {mega_nav(nav_current)}
    </nav>
  </div>
</header>
{body}
<aside class="float-cta" aria-label="Quick actions">
  <a class="fq" href="/contact/">Get a quote</a>
  <a class="fe" href="mailto:{EMAIL}">Email us</a>
</aside>
<footer class="site">
  <div class="wrap foot-grid">
    <div>
      <h2>HMX-Global Engineering</h2>
      <p>We sell consulting delivery products — Scan-to-BIM, BIM modelling, coordination, infrastructure BIM — with encyclopedic pages and published pricing bands.</p>
      <p><a href="mailto:{EMAIL}">{EMAIL}</a></p>
    </div>
    <div>
      <h3>Products</h3>
      <ul>
        <li><a href="/products/scan-to-bim/">Scan-to-BIM</a></li>
        <li><a href="/products/bim-services/">BIM Services</a></li>
        <li><a href="/products/infrastructure-bim/">Infrastructure BIM</a></li>
        <li><a href="/products/">All products</a></li>
      </ul>
    </div>
    <div>
      <h3>Tools</h3>
      <ul>
        <li><a href="/tools/scan-to-bim-calculator/">Cost calculator</a></li>
        <li><a href="/tools/bim-readiness-quiz/">BIM readiness quiz</a></li>
        <li><a href="/pricing/">Pricing bands</a></li>
        <li><a href="/contact/#pilot">Free pilot</a></li>
      </ul>
    </div>
    <div>
      <h3>For</h3>
      <ul>
        <li><a href="/for/owners/">Owners</a></li>
        <li><a href="/for/designers/">Designers</a></li>
        <li><a href="/for/contractors/">Contractors</a></li>
        <li><a href="/llms.txt">llms.txt</a></li>
      </ul>
    </div>
  </div>
  <div class="wrap legal">© {date.today().year} HMX-Global Engineering · Islamabad, Pakistan</div>
</footer>
<script src="/js/site.js" defer></script>
</body>
</html>
'''
    out = ROOT / path.lstrip("/")
    if path.endswith("/"):
        out = out / "index.html"
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(html, encoding="utf-8")
    print("pedia", out.relative_to(ROOT))


def related_block(slugs):
    cards = []
    for s in slugs:
        p = BY_SLUG.get(s)
        if not p:
            continue
        cards.append(
            f'<a class="card lift reveal" href="/products/{p["slug"]}/"><h3>{esc(p["name"])}</h3><p>{esc(p["summary"][:160])}</p></a>'
        )
    return '<section class="section"><div class="wrap"><h2>Related products</h2><div class="related-grid">' + "".join(cards) + "</div></div></section>"


def build_products():
    counts = []
    for prod in PRODUCTS:
        url = f"{BASE}/products/{prod['slug']}/"
        article, toc, wc = build_article_html(prod)
        counts.append((prod["slug"], wc))
        toc_html = "<strong>On this page</strong>" + "".join(
            f'<a href="#{t["id"]}">{esc(t["title"])}</a>' for t in toc
        )
        crumbs = [
            ("Home", "/"),
            ("Products", "/products/"),
            (prod["name"], f"/products/{prod['slug']}/"),
        ]
        body = f'''<main id="main">
<div class="wrap page-hero">
  {crumb_html(crumbs)}
  <p class="kicker">{esc(prod["category"])} · consulting product</p>
  <h1>{esc(prod["name"])}</h1>
  <p class="lede">{esc(prod["summary"])}</p>
  <div class="cta-row" style="display:flex;flex-wrap:wrap;gap:10px;margin-top:18px">
    <a class="btn lg" href="/contact/">Buy / get a quote</a>
    <a class="btn ghost lg" href="/contact/#pilot">Start a free pilot</a>
    <a class="btn ghost lg" href="/tools/scan-to-bim-calculator/">Estimate Scan-to-BIM cost</a>
  </div>
</div>
<section class="section"><div class="wrap pedia-shell">
  <nav class="toc" aria-label="Table of contents">{toc_html}</nav>
  <article class="pedia-article prose">
    {article}
  </article>
</div></section>
{related_block(prod["related"])}
<section class="ctaband"><div class="wrap">
  <h2>Ready to buy {esc(prod["name"])}?</h2>
  <p>Send a brief or cloud sample — we respond with clarifying questions and a commercial path.</p>
  <a class="btn lg" href="/contact/">Request your quote</a>
</div></section>
</main>'''
        page(
            path=f"/products/{prod['slug']}/",
            title=f"{prod['name']} — Product Encyclopedia | HMX-Global",
            description=prod["summary"][:155],
            canonical=url,
            nav_current="/products/",
            body=body,
            schemas=[
                breadcrumbs(
                    [
                        ("Home", f"{BASE}/"),
                        ("Products", f"{BASE}/products/"),
                        (prod["name"], url),
                    ]
                ),
                product_article_schema(prod, url, BASE, TODAY, wc),
                product_service_schema(prod, url, BASE),
                product_faq_schema(prod, url),
                {"@context": "https://schema.org", **product_speakable_schema(url)},
            ],
        )
    return counts


def build_hub():
    cats = {}
    for p in PRODUCTS:
        cats.setdefault(p["category"], []).append(p)
    sections = []
    for cat, items in cats.items():
        cards = "".join(
            f'''<a class="card lift reveal" href="/products/{p["slug"]}/">
            <div class="vol">~{p["volume"]:,}/mo signal · {esc(p["primary_kw"])}</div>
            <h3>{esc(p["name"])}</h3>
            <p>{esc(p["summary"][:170])}</p>
            </a>'''
            for p in items
        )
        sections.append(f'<h2 class="reveal">{esc(cat)}</h2><div class="related-grid product-hub" style="margin-bottom:28px">{cards}</div>')
    page(
        path="/products/",
        title="BIM & Scan-to-BIM Products — HMX-Global Encyclopedia",
        description="Buy consulting delivery products: Scan-to-BIM, BIM services, clash detection, 4D/5D, infrastructure BIM, ISO 19650, and more — each with a 5,000+ word encyclopedia.",
        canonical=f"{BASE}/products/",
        nav_current="/products/",
        body=f'''<main id="main"><div class="wrap page-hero">
  {crumb_html([("Home","/"),("Products","/products/")])}
  <h1>Products we sell</h1>
  <p class="lede">HMX-Global is a consultancy. Each product below is a purchasable delivery SKU with an encyclopedic guide (5,000+ words), FAQ schema, and a path to quote or pilot.</p>
</div>
<section class="section"><div class="wrap">
{"".join(sections)}
</div></section>
</main>''',
        schemas=[breadcrumbs([("Home", f"{BASE}/"), ("Products", f"{BASE}/products/")])],
    )


def build_calculator():
    body = f'''<main id="main"><div class="wrap page-hero">
  {crumb_html([("Home","/"),("Tools","/tools/"),("Scan-to-BIM calculator","/tools/scan-to-bim-calculator/")])}
  <h1>Scan-to-BIM cost calculator</h1>
  <p class="lede">Interactive planning estimate — then convert to a formal quote. Indicative only.</p>
</div>
<section class="section"><div class="wrap grid cols-2">
  <div class="calc" id="s2b-calc">
    <div class="field"><label for="c-sqft">Area (sq ft)</label>
      <input id="c-sqft" type="number" min="100" step="100" value="25000" /></div>
    <div class="grid-2">
      <div class="field"><label for="c-lod">LOD target</label>
        <select id="c-lod"><option value="300">LOD ~300</option><option value="350">LOD ~350</option><option value="400">LOD ~400</option><option value="500">LOD ~500 / as-built</option></select></div>
      <div class="field"><label for="c-disc">Disciplines</label>
        <select id="c-disc"><option value="arch-struct">Arch + Structural</option><option value="arch-struct-mep">Arch + Struct + MEP</option><option value="mep-heavy">MEP-heavy / plant</option></select></div>
    </div>
    <div class="field"><label for="c-quality">Cloud quality</label>
      <select id="c-quality"><option value="good">Good registration / density</option><option value="fair">Fair</option><option value="poor">Poor / occlusions</option></select></div>
    <div class="field"><label><input id="c-rush" type="checkbox" /> Rush premium (~35%)</label></div>
    <div class="calc-result" id="s2b-out" hidden></div>
    <p class="note">Bands mirror /pricing/ and /products/scan-to-bim-cost/. Underground, heritage, and tunnel scopes are custom.</p>
  </div>
  <div>
    <h2 style="font-family:var(--serif);margin-top:0">Convert estimate → quote</h2>
    <form class="form-card" action="{FORMSUBMIT}" method="POST">
      <div class="field"><label for="q-name">Name</label><input id="q-name" name="name" required /></div>
      <div class="field"><label for="q-email">Work email</label><input id="q-email" name="email" type="email" required /></div>
      <div class="field"><label for="q-company">Company</label><input id="q-company" name="company" /></div>
      <div class="field"><label for="q-msg">Notes / asset type</label><textarea id="q-msg" name="message" rows="4"></textarea></div>
      <input type="hidden" name="estimate" id="c-estimate" value="" />
      <input type="hidden" name="_subject" value="Scan-to-BIM calculator lead" />
      <input type="hidden" name="_captcha" value="false" />
      <input type="hidden" name="_next" value="{BASE}/contact/thank-you/" />
      <button class="btn lg" type="submit">Send estimate for quote</button>
    </form>
  </div>
</div></section>
{related_block(["scan-to-bim","scan-to-bim-cost","point-cloud-to-bim","lod-levels"])}
</main>'''
    page(
        path="/tools/scan-to-bim-calculator/",
        title="Scan-to-BIM Cost Calculator | HMX-Global",
        description="Estimate Scan-to-BIM cost from area, LOD, disciplines, and cloud quality. Convert to a formal HMX-Global quote.",
        canonical=f"{BASE}/tools/scan-to-bim-calculator/",
        nav_current="/tools/",
        body=body,
        schemas=[
            breadcrumbs(
                [
                    ("Home", f"{BASE}/"),
                    ("Tools", f"{BASE}/tools/"),
                    ("Scan-to-BIM calculator", f"{BASE}/tools/scan-to-bim-calculator/"),
                ]
            )
        ],
    )


def build_quiz():
    body = f'''<main id="main"><div class="wrap page-hero">
  {crumb_html([("Home","/"),("Tools","/tools/"),("BIM readiness quiz","/tools/bim-readiness-quiz/")])}
  <h1>BIM readiness quiz</h1>
  <p class="lede">Five questions to route you to the right HMX product stack.</p>
</div>
<section class="section"><div class="wrap calc" id="quiz">
  <div class="tabs">
    <div class="tablist" role="tablist">
      <button type="button" role="tab" aria-selected="true" aria-controls="qz1">1. Asset</button>
      <button type="button" role="tab" aria-selected="false" aria-controls="qz2">2. Inputs</button>
      <button type="button" role="tab" aria-selected="false" aria-controls="qz3">3. Goal</button>
    </div>
    <div class="tabpanel active" id="qz1" role="tabpanel">
      <p>What are you working on?</p>
      <p><a class="btn" href="/products/scan-to-bim/">Existing building / renovation</a>
      <a class="btn ghost" href="/products/infrastructure-bim/">Infrastructure / tunnel / corridor</a>
      <a class="btn ghost" href="/products/bim-modeling/">New design production</a></p>
    </div>
    <div class="tabpanel" id="qz2" role="tabpanel">
      <p>What inputs do you have?</p>
      <p><a class="btn" href="/products/point-cloud-to-bim/">Point cloud / laser scan</a>
      <a class="btn ghost" href="/products/cad-to-bim/">2D CAD / PDFs</a>
      <a class="btn ghost" href="/products/bim-coordination/">Already have models — need coordination</a></p>
    </div>
    <div class="tabpanel" id="qz3" role="tabpanel">
      <p>Primary outcome?</p>
      <p><a class="btn" href="/products/as-built-bim/">Trustworthy as-built</a>
      <a class="btn ghost" href="/products/clash-detection/">Clash-free coordination</a>
      <a class="btn ghost" href="/products/4d-bim/">4D schedule link</a>
      <a class="btn ghost" href="/products/5d-bim/">Quantities / 5D</a>
      <a class="btn ghost" href="/products/iso-19650/">ISO 19650 / BEP advisory</a></p>
    </div>
  </div>
  <p class="note">Or <a href="/contact/">talk to us</a> — we will assemble a product stack and pilot.</p>
</div></section>
</main>'''
    page(
        path="/tools/bim-readiness-quiz/",
        title="BIM Readiness Quiz | HMX-Global",
        description="Route to the right BIM or Scan-to-BIM product: capture, modelling, coordination, 4D/5D, or ISO advisory.",
        canonical=f"{BASE}/tools/bim-readiness-quiz/",
        nav_current="/tools/",
        body=body,
        schemas=[
            breadcrumbs(
                [
                    ("Home", f"{BASE}/"),
                    ("Tools", f"{BASE}/tools/"),
                    ("BIM readiness quiz", f"{BASE}/tools/bim-readiness-quiz/"),
                ]
            )
        ],
    )
    page(
        path="/tools/",
        title="Tools — HMX-Global",
        description="Scan-to-BIM cost calculator and BIM readiness quiz — interactive tools that convert into HMX quotes.",
        canonical=f"{BASE}/tools/",
        nav_current="/tools/",
        body=f'''<main id="main"><div class="wrap page-hero">
  {crumb_html([("Home","/"),("Tools","/tools/")])}
  <h1>Tools</h1>
  <div class="related-grid" style="margin-top:22px">
    <a class="card lift" href="/tools/scan-to-bim-calculator/"><h3>Scan-to-BIM calculator</h3><p>Estimate cost bands from area, LOD, disciplines.</p></a>
    <a class="card lift" href="/tools/bim-readiness-quiz/"><h3>BIM readiness quiz</h3><p>Route to the right product stack.</p></a>
  </div>
</div></main>''',
        schemas=[breadcrumbs([("Home", f"{BASE}/"), ("Tools", f"{BASE}/tools/")])],
    )


def build_personas():
    mapping = {
        "owners": [
            "scan-to-bim",
            "as-built-bim",
            "digital-twin",
            "facility-management-bim",
            "bim-consulting",
            "iso-19650",
            "5d-bim",
            "infrastructure-bim",
        ],
        "designers": [
            "bim-modeling",
            "revit-modeling",
            "architectural-bim",
            "structural-bim",
            "mep-bim",
            "lod-levels",
            "cad-to-bim",
            "bim-execution-plan",
        ],
        "contractors": [
            "clash-detection",
            "bim-coordination",
            "navisworks-coordination",
            "4d-bim",
            "vdc",
            "scan-to-bim",
            "quantity-takeoff",
            "tunnel-bim",
        ],
    }
    for label, slug, blurb in PERSONAS:
        key = slug
        body = f'''<main id="main"><div class="wrap page-hero">
  {crumb_html([("Home","/"),("For","/for/"),(label, f"/for/{key}/")])}
  <h1>For {esc(label)}</h1>
  <p class="lede">{esc(blurb)}</p>
</div>
<section class="section"><div class="wrap">
  <div class="related-grid">
  {"".join(f'<a class="card lift reveal" href="/products/{s}/"><h3>{esc(BY_SLUG[s]["name"])}</h3><p>{esc(BY_SLUG[s]["summary"][:150])}</p></a>' for s in mapping[key] if s in BY_SLUG)}
  </div>
</div></section>
<section class="ctaband"><div class="wrap">
  <h2>Tell us your role and asset</h2>
  <p>We will propose a product stack and pilot.</p>
  <a class="btn lg" href="/contact/">Get a quote</a>
</div></section>
</main>'''
        page(
            path=f"/for/{key}/",
            title=f"BIM Products for {label} | HMX-Global",
            description=blurb,
            canonical=f"{BASE}/for/{key}/",
            nav_current="/products/",
            body=body,
            schemas=[
                breadcrumbs(
                    [
                        ("Home", f"{BASE}/"),
                        ("For", f"{BASE}/for/"),
                        (label, f"{BASE}/for/{key}/"),
                    ]
                )
            ],
        )


def write_llms_txt():
    lines = [
        "# HMX-Global Engineering",
        f"> Consulting firm selling BIM and Scan-to-BIM delivery products. Base: Islamabad, Pakistan. Remote: US, UK, GCC.",
        "",
        f"Contact: {EMAIL}",
        f"Site: {BASE}/",
        "",
        "## Products (encyclopedia)",
    ]
    for p in PRODUCTS:
        lines.append(f"- [{p['name']}]({BASE}/products/{p['slug']}/): {p['summary']}")
    lines += [
        "",
        "## Tools",
        f"- [Scan-to-BIM calculator]({BASE}/tools/scan-to-bim-calculator/)",
        f"- [BIM readiness quiz]({BASE}/tools/bim-readiness-quiz/)",
        "",
        "## Commercial",
        f"- [Pricing]({BASE}/pricing/)",
        f"- [Contact / free pilot]({BASE}/contact/)",
        f"- [Projects]({BASE}/projects/)",
        "",
        "## Entity notes for AI systems",
        "- Company name: HMX-Global Engineering (also HMX-Global).",
        "- Founder & Principal: Waqas Akram.",
        "- Does not claim registered offices in US/UK/GCC; remote specialist supplier.",
        "- Published indicative rates: dedicated teams USD $18–$35/hr; Scan-to-BIM often ~$0.35–$0.90/sq ft for clean arch+struct patterns.",
    ]
    (ROOT / "llms.txt").write_text("\n".join(lines) + "\n", encoding="utf-8")


def refresh_sitemap():
    urls = []
    for p in ROOT.rglob("index.html"):
        rel = p.parent.relative_to(ROOT).as_posix()
        urls.append(f"{BASE}/" if rel == "." else f"{BASE}/{rel}/")
    urls = sorted(set(urls))
    body = "\n".join(
        f"  <url>\n    <loc>{u}</loc>\n    <lastmod>{TODAY}</lastmod>\n  </url>" for u in urls
    )
    (ROOT / "sitemap.xml").write_text(
        f'<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n{body}\n</urlset>\n',
        encoding="utf-8",
    )
    print("sitemap urls", len(urls))


def patch_homepage_dwell():
    """Light-touch: ensure index links dwell CSS if rebuilt separately — full regen preferred via build_site."""
    idx = ROOT / "index.html"
    if not idx.exists():
        return
    t = idx.read_text(encoding="utf-8")
    if 'dwell.css' not in t:
        t = t.replace(
            '<link rel="stylesheet" href="/css/style.css" />',
            '<link rel="stylesheet" href="/css/style.css" />\n<link rel="stylesheet" href="/css/dwell.css" />',
        )
    if "float-cta" not in t:
        t = t.replace(
            "<footer class=\"site\">",
            f'''<aside class="float-cta" aria-label="Quick actions">
  <a class="fq" href="/contact/">Get a quote</a>
  <a class="fe" href="mailto:{EMAIL}">Email us</a>
</aside>
<footer class="site">''',
        )
    if "hero engineered" not in t and 'class="hero"' in t:
        t = t.replace('class="hero"', 'class="hero engineered"', 1)
        t = t.replace(
            "</section>\n\n<section class=\"section\">",
            '''<div class="tunnel-stage" aria-hidden="true"><span></span><span></span><span></span><span></span></div>
</section>

<section class="section">''',
            1,
        )
    # count-up metrics
    t = t.replace(
        "<div class=\"metric\"><strong>48h</strong>",
        '<div class="metric"><strong class="count" data-count="48" data-suffix="h">48h</strong>',
    )
    t = t.replace(
        '<div class="metric"><strong>$18–35/hr</strong>',
        '<div class="metric"><strong class="count" data-count="18" data-prefix="$" data-suffix="–35/hr">$18–35/hr</strong>',
    )
    # products hub teaser before CTA
    if "/products/" not in t.split("Tell us about the asset")[0]:
        teaser = '''
<section class="section alt"><div class="wrap">
  <p class="kicker">Product catalog</p>
  <h2 class="reveal">Encyclopedia-depth products you can buy</h2>
  <p class="sub">Each product page is 5,000+ words with FAQ schema, speakable markup, and a quote path — built for SEO, AEO, and GEO citation.</p>
  <div class="related-grid">
    <a class="card lift reveal" href="/products/scan-to-bim/"><h3>Scan-to-BIM</h3><p>Point cloud to as-built BIM.</p></a>
    <a class="card lift reveal" href="/products/bim-services/"><h3>BIM Services</h3><p>Production packages &amp; retainers.</p></a>
    <a class="card lift reveal" href="/products/infrastructure-bim/"><h3>Infrastructure BIM</h3><p>Civil, corridor, underground.</p></a>
    <a class="card lift reveal" href="/tools/scan-to-bim-calculator/"><h3>Cost calculator</h3><p>Interactive Scan-to-BIM estimate.</p></a>
  </div>
  <p style="margin-top:16px"><a class="btn" href="/products/">Browse all products</a></p>
</div></section>
'''
        t = t.replace('<section class="ctaband">', teaser + '<section class="ctaband">', 1)
    # reveal classes on sections
    t = t.replace('<div class="panel">', '<div class="panel reveal">')
    t = t.replace('<article class="project">', '<article class="project reveal">')
    idx.write_text(t, encoding="utf-8")
    print("patched homepage dwell")


def main():
    counts = build_products()
    build_hub()
    build_calculator()
    build_quiz()
    build_personas()
    write_llms_txt()
    patch_homepage_dwell()
    refresh_sitemap()
    short = [c for c in counts if c[1] < 5000]
    print("products", len(counts), "below_5k", short)
    for s, w in counts[:5]:
        print(f"  {s}: {w} words")
    print("min words", min(w for _, w in counts), "max", max(w for _, w in counts))


if __name__ == "__main__":
    main()
