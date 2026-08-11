#!/usr/bin/env python3
"""Build the corrected HMX-Global Engineering website (audit P1/P2 fixes)."""
from __future__ import annotations

import json
import os
from datetime import date
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
BASE = "https://www.hmx-global.com"
EMAIL = "info@hmx-global.com"
TODAY = date.today().isoformat()
CONTACT = f"{BASE}/contact/"

# Honest contact: no invented phone. Email + FormSubmit.
FORMSUBMIT = f"https://formsubmit.co/{EMAIL}"

NAV = [
    ("Products", "/products/"),
    ("Scan-to-BIM", "/services/bim/scan-to-bim/"),
    ("Infrastructure", "/infrastructure-tunnel-bim/"),
    ("Projects", "/projects/"),
    ("Pricing", "/pricing/"),
    ("Tools", "/tools/"),
]


def esc(s: str) -> str:
    return (
        s.replace("&", "&amp;")
        .replace("<", "&lt;")
        .replace(">", "&gt;")
        .replace('"', "&quot;")
    )


def ld(obj: dict | list) -> str:
    return json.dumps(obj, ensure_ascii=False, separators=(",", ":"))


def breadcrumbs(items: list[tuple[str, str]]) -> dict:
    """items: [(name, absolute_or_path), ...] — final item MUST be current page URL."""
    els = []
    for i, (name, url) in enumerate(items, 1):
        if url.startswith("http"):
            href = url
        else:
            href = BASE + (url if url.endswith("/") or url.endswith(".html") else url + "/")
        els.append({"@type": "ListItem", "position": i, "name": name, "item": href})
    return {"@context": "https://schema.org", "@type": "BreadcrumbList", "itemListElement": els}


def crumb_html(items: list[tuple[str, str]]) -> str:
    parts = []
    for i, (name, url) in enumerate(items):
        if i < len(items) - 1:
            parts.append(f'<a href="{esc(url)}">{esc(name)}</a>')
        else:
            parts.append(f"<span aria-current=\"page\">{esc(name)}</span>")
    return '<nav class="breadcrumbs" aria-label="Breadcrumb">' + " / ".join(parts) + "</nav>"


def nav_html(current: str) -> str:
    def ac(href: str) -> str:
        if current == href or current.rstrip("/") == href.rstrip("/"):
            return ' aria-current="page"'
        if href == "/products/" and (current.startswith("/products/") or current.startswith("/for/")):
            return ' aria-current="page"'
        if href == "/tools/" and current.startswith("/tools/"):
            return ' aria-current="page"'
        if href == "/projects/" and current.startswith("/projects/"):
            return ' aria-current="page"'
        if href == "/infrastructure-tunnel-bim/" and (
            current.startswith("/infrastructure-tunnel-bim")
            or current.startswith("/services/infrastructure-bim/")
        ):
            return ' aria-current="page"'
        if href == "/services/bim/scan-to-bim/" and current.startswith("/services/bim/scan-to-bim"):
            return ' aria-current="page"'
        if href == "/pricing/" and current.startswith("/pricing"):
            return ' aria-current="page"'
        return ""

    mega_links = "".join(
        f'<a href="{href}"{ac(href)}>{esc(label)}</a>' if label != "Products" else ""
        for label, href in NAV
    )
    # Products uses mega panel (enhanced further by build_pedia pages); keep direct hub link + others
    return f'''<a href="/products/"{ac("/products/")}>Products</a>
      <div class="mega-wrap" data-mega>
        <button type="button" class="mega-btn" aria-expanded="false" aria-haspopup="true">Browse</button>
        <div class="mega" role="region" aria-label="Browse menu">
          <div class="mega-grid">
            <div><h4>Reality capture</h4>
              <a href="/products/scan-to-bim/"><strong>Scan-to-BIM</strong>As-built from clouds</a>
              <a href="/products/point-cloud-to-bim/"><strong>Point cloud to BIM</strong>Formats &amp; modelling</a>
              <a href="/products/laser-scan-to-bim/"><strong>Laser scan to BIM</strong>LiDAR workflows</a>
            </div>
            <div><h4>Delivery</h4>
              <a href="/products/bim-services/"><strong>BIM Services</strong>Packages &amp; retainers</a>
              <a href="/products/clash-detection/"><strong>Clash detection</strong>Issue-driven QA</a>
              <a href="/products/infrastructure-bim/"><strong>Infrastructure BIM</strong>Civil &amp; corridors</a>
            </div>
            <div><h4>Controls</h4>
              <a href="/products/4d-bim/"><strong>4D BIM</strong>Schedule-linked</a>
              <a href="/products/5d-bim/"><strong>5D BIM</strong>Quantities &amp; cost</a>
              <a href="/products/iso-19650/"><strong>ISO 19650</strong>Info management</a>
            </div>
            <div><h4>Tools</h4>
              <a href="/tools/scan-to-bim-calculator/"><strong>Cost calculator</strong>Plan then quote</a>
              <a href="/tools/bim-readiness-quiz/"><strong>Readiness quiz</strong>Route your stack</a>
              <a href="/pricing/"><strong>Pricing bands</strong>Published numbers</a>
            </div>
          </div>
          <div class="persona-row">
            <a href="/for/owners/">For Owners</a>
            <a href="/for/designers/">For Designers</a>
            <a href="/for/contractors/">For Contractors</a>
            <a href="/products/">All products</a>
          </div>
        </div>
      </div>
      <a href="/services/bim/scan-to-bim/"{ac("/services/bim/scan-to-bim/")}>Scan-to-BIM</a>
      <a href="/infrastructure-tunnel-bim/"{ac("/infrastructure-tunnel-bim/")}>Infrastructure</a>
      <a href="/projects/"{ac("/projects/")}>Projects</a>
      <a href="/pricing/"{ac("/pricing/")}>Pricing</a>
      <a class="btn" href="/contact/">Get a quote</a>'''


def contact_form(extra_fields: bool = True, id_prefix: str = "cf") -> str:
    fields = f'''
  <div class="field">
    <label for="{id_prefix}-name">Name</label>
    <input id="{id_prefix}-name" name="name" type="text" required autocomplete="name" />
  </div>
  <div class="field">
    <label for="{id_prefix}-email">Work email</label>
    <input id="{id_prefix}-email" name="email" type="email" required autocomplete="email" />
  </div>'''
    if extra_fields:
        fields += f'''
  <div class="field">
    <label for="{id_prefix}-company">Company</label>
    <input id="{id_prefix}-company" name="company" type="text" autocomplete="organization" />
  </div>
  <div class="field">
    <label for="{id_prefix}-country">Market / country</label>
    <select id="{id_prefix}-country" name="country">
      <option value="">Select…</option>
      <option>United States</option>
      <option>United Kingdom</option>
      <option>United Arab Emirates</option>
      <option>Saudi Arabia</option>
      <option>Qatar</option>
      <option>Canada</option>
      <option>Australia</option>
      <option>Pakistan</option>
      <option>Other</option>
    </select>
  </div>
  <div class="field">
    <label for="{id_prefix}-type">Project type</label>
    <select id="{id_prefix}-type" name="project_type">
      <option value="">Select…</option>
      <option>Scan-to-BIM</option>
      <option>Infrastructure / tunnel BIM</option>
      <option>Building BIM modelling</option>
      <option>Coordination / clash detection</option>
      <option>Dedicated team</option>
      <option>Other / not sure</option>
    </select>
  </div>
  <div class="field">
    <label for="{id_prefix}-lod">LOD target (if known)</label>
    <select id="{id_prefix}-lod" name="lod_target">
      <option value="">Select…</option>
      <option>LOD 200</option>
      <option>LOD 300</option>
      <option>LOD 350</option>
      <option>LOD 400</option>
      <option>LOD 500 / as-built</option>
      <option>Not sure yet</option>
    </select>
  </div>'''
    fields += f'''
  <div class="field">
    <label for="{id_prefix}-project">Project brief</label>
    <textarea id="{id_prefix}-project" name="message" rows="5" required placeholder="Scope, asset type, software, deadline, and any cloud/drawing notes."></textarea>
  </div>
  <div class="field">
    <label for="{id_prefix}-file">Attach drawing, scan sample, or RFP (optional)</label>
    <input id="{id_prefix}-file" name="attachment" type="file" accept=".pdf,.dwg,.rvt,.rcs,.rcp,.e57,.zip,.png,.jpg,.jpeg" />
  </div>
  <input type="hidden" name="_subject" value="HMX-Global enquiry" />
  <input type="hidden" name="_captcha" value="false" />
  <input type="hidden" name="_next" value="{BASE}/contact/thank-you/" />
  <input type="text" name="_honey" style="display:none" tabindex="-1" autocomplete="off" />
  <button class="btn lg" type="submit">Send enquiry</button>
  <p class="note">Delivered to <a href="mailto:{EMAIL}">{EMAIL}</a> via FormSubmit. Confirm that inbox on first submit. Prefer email with large files? Attachments over ~10MB are better sent directly.</p>'''
    return f'''<form class="form-card" action="{FORMSUBMIT}" method="POST" enctype="multipart/form-data">
{fields}
</form>'''


def page(
    *,
    path: str,
    title: str,
    description: str,
    canonical: str,
    nav_current: str,
    body: str,
    schemas: list | None = None,
    og_image: str = "/assets/og-home.svg",
    author_meta: str = "Waqas Akram",
) -> None:
    schemas = schemas or []
    schema_tags = "\n".join(
        f'<script type="application/ld+json">{ld(s)}</script>' for s in schemas
    )
    html = f'''<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>{esc(title)}</title>
<meta name="description" content="{esc(description)}" />
<meta name="author" content="{esc(author_meta)}" />
<link rel="canonical" href="{esc(canonical)}" />
<meta property="og:locale" content="en_US" />
<meta property="og:type" content="website" />
<meta property="og:title" content="{esc(title)}" />
<meta property="og:description" content="{esc(description)}" />
<meta property="og:url" content="{esc(canonical)}" />
<meta property="og:image" content="{BASE}{og_image}" />
<meta property="og:site_name" content="HMX-Global Engineering" />
<link rel="preload" href="/css/style.css" as="style" />
<link rel="preconnect" href="https://fonts.googleapis.com" />
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
<link href="https://fonts.googleapis.com/css2?family=Fraunces:opsz,wght@9..144,500;9..144,650;9..144,700&family=Sora:wght@400;500;600;700&display=swap" rel="stylesheet" />
<link rel="stylesheet" href="/css/style.css" />
<link rel="stylesheet" href="/css/dwell.css" />
{schema_tags}
</head>
<body>
<a class="skip" href="#main">Skip to content</a>
<div class="top"><div class="wrap">
  <span>Digital delivery from Islamabad · serving US · UK · GCC clients remotely</span>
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
      {nav_html(nav_current)}
      <a class="btn" href="/contact/">Get a quote</a>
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
      <p>We sell BIM &amp; Scan-to-BIM consulting products — encyclopedic guides, published bands, free pilots. Islamabad base · US/UK/GCC remote.</p>
      <p><a href="mailto:{EMAIL}">{EMAIL}</a></p>
    </div>
    <div>
      <h3>Products</h3>
      <ul>
        <li><a href="/products/">Product encyclopedia</a></li>
        <li><a href="/products/scan-to-bim/">Scan-to-BIM</a></li>
        <li><a href="/products/bim-services/">BIM Services</a></li>
        <li><a href="/tools/scan-to-bim-calculator/">Cost calculator</a></li>
      </ul>
    </div>
    <div>
      <h3>Proof</h3>
      <ul>
        <li><a href="/projects/">Projects</a></li>
        <li><a href="/about/">About</a></li>
        <li><a href="/pricing/">Pricing</a></li>
        <li><a href="/blog/">Blog</a></li>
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
  <div class="wrap legal">© {date.today().year} HMX-Global Engineering · Islamabad, Pakistan · <a href="/resources/guides/">Guides</a></div>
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
    print("wrote", out.relative_to(ROOT))


# --- Shared content blocks ---

PROJECTS = [
    {
        "slug": "swat-motorway-tunnel",
        "name": "Swat Motorway Tunnel corridor",
        "summary": "Tunnel and approach corridor BIM support for coordination packages — alignment-aware modelling, clash reviews, and IFC/Navisworks handoff.",
        "detail": "Heavy-civil corridor work with underground geometry constraints. Deliverables included federated models, issue trackers for hard clashes, and LOD-staged packages for contractor review. Used as internal reference for how we structure tunnel BIM scopes.",
        "img": "/assets/project-tunnel.svg",
        "tags": "Tunnel · Coordination · IFC",
    },
    {
        "slug": "dam-underground-works",
        "name": "Dam underground works package",
        "summary": "Underground galleries and related civil volumes modelled for sequencing conversations and quantity-aware reviews.",
        "detail": "Focus on clearability of underground openings, disciplined naming, and packages that construction teams can interrogate without opening every native file. Demonstrates how Scan-to-BIM / as-built checks can sit beside design BIM on heavy civil assets.",
        "img": "/assets/project-dam.svg",
        "tags": "Dams · Underground · QA",
    },
    {
        "slug": "motorway-corridor-bim",
        "name": "Motorway corridor BIM",
        "summary": "Roads and structures corridor modelling with bridge interfaces and utility conflict visibility.",
        "detail": "Corridor BIM for motorway packages: structures interfaces, drainage/utility conflict flags, and federated views for weekly coordination. Emphasises that infrastructure BIM is not building BIM with longer roads.",
        "img": "/assets/project-road.svg",
        "tags": "Roads · Bridges · Utilities",
    },
    {
        "slug": "metro-station-box",
        "name": "Metro / rail station-box support",
        "summary": "Station-box and interface modelling support for multi-discipline coordination.",
        "detail": "Station-box interfaces between structure, MEP, and architectural packages — clash cycles, model health checks, and handover folders suitable for CDE workflows.",
        "img": "/assets/project-metro.svg",
        "tags": "Metro · Interfaces · CDE",
    },
    {
        "slug": "scan-to-bim-retrofit",
        "name": "Scan-to-BIM retrofit floor plate",
        "summary": "Point cloud to Revit as-built for renovation planning — architectural + structural prioritisation.",
        "detail": "Registered cloud, modelling to agreed LOD matrix, deviation checks against critical grids, and RVT/NWC deliverables. Typical commercial Scan-to-BIM pattern used for renovation RFPs.",
        "img": "/assets/project-scan.svg",
        "tags": "Scan-to-BIM · Revit · As-built",
    },
    {
        "slug": "bridge-widening-interfaces",
        "name": "Bridge widening interfaces",
        "summary": "Existing structure interface modelling to support widening options and temporary works conversations.",
        "detail": "Interface clarity between existing and proposed geometry; useful for contractors who need model-backed optioneering rather than 2D overlays alone.",
        "img": "/assets/project-bridge.svg",
        "tags": "Bridges · Interfaces",
    },
]


def org_schema() -> dict:
    return {
        "@context": "https://schema.org",
        "@type": ["Organization", "ProfessionalService"],
        "@id": f"{BASE}/#org",
        "name": "HMX-Global Engineering",
        "alternateName": "HMX-Global",
        "url": f"{BASE}/",
        "logo": {
            "@type": "ImageObject",
            "url": f"{BASE}/assets/logo.svg",
            "width": 512,
            "height": 512,
        },
        "slogan": "Engineering · Digital Delivery",
        "email": EMAIL,
        "address": {
            "@type": "PostalAddress",
            "addressLocality": "Islamabad",
            "addressCountry": "PK",
        },
        "areaServed": [
            "United States",
            "United Kingdom",
            "United Arab Emirates",
            "Saudi Arabia",
            "Qatar",
            "Canada",
            "Australia",
            "Pakistan",
        ],
        "sameAs": ["https://www.linkedin.com/company/hmx-global-engineering"],
        "contactPoint": {
            "@type": "ContactPoint",
            "contactType": "sales",
            "email": EMAIL,
            "availableLanguage": ["en"],
            "url": CONTACT,
        },
    }


def website_schema() -> dict:
    return {
        "@context": "https://schema.org",
        "@type": "WebSite",
        "@id": f"{BASE}/#site",
        "url": f"{BASE}/",
        "name": "HMX-Global Engineering",
        "publisher": {"@id": f"{BASE}/#org"},
        "inLanguage": "en",
        "potentialAction": {
            "@type": "SearchAction",
            "target": f"{BASE}/faq/?q={{search_term_string}}",
            "query-input": "required name=search_term_string",
        },
    }


def local_business_schema() -> dict:
    # No priceRange "$$". No invented telephone.
    return {
        "@context": "https://schema.org",
        "@type": "LocalBusiness",
        "@id": f"{BASE}/#local",
        "name": "HMX-Global Engineering",
        "url": f"{BASE}/",
        "email": EMAIL,
        "image": f"{BASE}/assets/logo.svg",
        "address": {
            "@type": "PostalAddress",
            "addressLocality": "Islamabad",
            "addressRegion": "Islamabad Capital Territory",
            "addressCountry": "PK",
        },
        "geo": {"@type": "GeoCoordinates", "latitude": 33.6844, "longitude": 73.0479},
        "parentOrganization": {"@id": f"{BASE}/#org"},
    }


def person_schemas() -> list:
    return [
        {
            "@context": "https://schema.org",
            "@type": "Person",
            "@id": f"{BASE}/about/team/#waqas-akram",
            "name": "Waqas Akram",
            "jobTitle": "Founder & Principal",
            "worksFor": {"@id": f"{BASE}/#org"},
            "url": f"{BASE}/about/team/",
            "knowsAbout": ["BIM", "Infrastructure BIM", "Tunnel BIM", "Scan-to-BIM", "ISO 19650"],
        }
    ]


def faq_schema(faqs: list[tuple[str, str]], page_url: str) -> dict:
    return {
        "@context": "https://schema.org",
        "@type": "FAQPage",
        "@id": f"{page_url}#faq",
        "mainEntity": [
            {
                "@type": "Question",
                "name": q,
                "acceptedAnswer": {"@type": "Answer", "text": a},
            }
            for q, a in faqs
        ],
    }


def faq_html(faqs: list[tuple[str, str]]) -> str:
    blocks = []
    for q, a in faqs:
        blocks.append(
            f"<details><summary>{esc(q)}</summary><p>{esc(a)}</p></details>"
        )
    return '<div class="faq">' + "\n".join(blocks) + "</div>"


def cta_band(title: str, text: str, href: str = "/contact/", label: str = "Request your quote") -> str:
    return f'''<section class="ctaband"><div class="wrap">
  <h2>{esc(title)}</h2>
  <p>{esc(text)}</p>
  <a class="btn lg" href="{esc(href)}">{esc(label)}</a>
</div></section>'''


def write_assets() -> None:
    assets = ROOT / "assets"
    assets.mkdir(exist_ok=True)

    (assets / "logo.svg").write_text(
        '''<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512" viewBox="0 0 512 512" role="img" aria-label="HMX-Global">
  <rect width="512" height="512" rx="48" fill="#1a3a4a"/>
  <path d="M96 360V152h48v88h96v-88h48v208h-48v-88h-96v88H96zm272 0V152h140v40H416v48h80v40h-80v80h-48z" fill="#f3f0ea"/>
  <rect x="96" y="392" width="320" height="12" fill="#c45c26"/>
</svg>''',
        encoding="utf-8",
    )

    def scene(name: str, title: str, c1: str, c2: str) -> None:
        (assets / name).write_text(
            f'''<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="675" viewBox="0 0 1200 675" role="img" aria-label="{title}">
  <defs>
    <linearGradient id="g" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="{c1}"/><stop offset="100%" stop-color="{c2}"/>
    </linearGradient>
  </defs>
  <rect width="1200" height="675" fill="url(#g)"/>
  <g fill="none" stroke="rgba(243,240,234,.35)" stroke-width="2">
    <path d="M0 480 L220 320 L420 400 L640 240 L880 360 L1200 200"/>
    <path d="M0 520 L260 380 L480 460 L700 300 L940 420 L1200 280"/>
  </g>
  <rect x="80" y="520" width="1040" height="8" fill="#c45c26" opacity=".85"/>
  <text x="80" y="120" fill="#f3f0ea" font-family="Georgia,serif" font-size="42">{title}</text>
  <text x="80" y="168" fill="rgba(243,240,234,.75)" font-family="system-ui,sans-serif" font-size="22">HMX-Global Engineering</text>
</svg>''',
            encoding="utf-8",
        )

    scene("hero-infra.svg", "Infrastructure digital delivery", "#0f1419", "#1a3a4a")
    scene("og-home.svg", "HMX-Global Engineering", "#122a36", "#2d5a6e")
    scene("og-infra.svg", "Infrastructure & Tunnel BIM", "#0f242f", "#c45c26")
    scene("project-tunnel.svg", "Tunnel corridor", "#1a3a4a", "#0f1419")
    scene("project-dam.svg", "Dam underground", "#243b55", "#141e30")
    scene("project-road.svg", "Motorway corridor", "#2d5a6e", "#1a3a4a")
    scene("project-metro.svg", "Metro interfaces", "#1f3a4a", "#0f1419")
    scene("project-scan.svg", "Scan-to-BIM", "#2a4055", "#c45c26")
    scene("project-bridge.svg", "Bridge interfaces", "#1a3a4a", "#3d5a6e")

    (ROOT / "js").mkdir(exist_ok=True)
    (ROOT / "js" / "site.js").write_text(
        '''(function () {
  var btn = document.querySelector(".navtoggle");
  var menu = document.querySelector("nav.menu");
  if (!btn || !menu) return;
  btn.addEventListener("click", function () {
    var open = menu.classList.toggle("open");
    btn.setAttribute("aria-expanded", open ? "true" : "false");
    btn.setAttribute("aria-label", open ? "Close menu" : "Open menu");
  });
})();''',
        encoding="utf-8",
    )


def build_home() -> None:
    faqs = [
        (
            "How much does BIM outsourcing cost per hour?",
            "Indicative dedicated-team rates typically fall in the USD $18–$35/hr range depending on discipline mix, seniority, and software seats — project packages are scoped differently. See /pricing/ for published bands and what moves cost. A free pilot validates fit before a retainer.",
        ),
        (
            "Do you comply with ISO 19650?",
            "Yes. We work to ISO 19650-aligned information management practices: clear EIRs where provided, BEP-compatible naming and CDE folder discipline, and deliverable packages that clients can drop into their common data environment. UK and GCC clients often require this explicitly.",
        ),
        (
            "Can you deliver tunnel and infrastructure BIM?",
            "Yes — tunnels, dams underground works, motorway corridors, bridges, and metro/rail interfaces are a core differentiator. See the Infrastructure & Tunnel BIM page and named project summaries on /projects/.",
        ),
        (
            "How accurate is Scan-to-BIM?",
            "Model accuracy depends on scan quality, registration, LOD, and element priority. Typical commercial as-built architectural/structural work targets roughly ±5–15 mm on critical elements when the cloud supports it — we document tolerances in an LOD matrix before modelling starts.",
        ),
        (
            "Do you offer a free pilot?",
            "Yes. A scoped free pilot (sample zone or limited package) lets you judge modelling standards, communication, and turnaround before a commercial commitment. Start from /contact/#pilot.",
        ),
        (
            "Where are you based — and do you have US/UK/GCC offices?",
            "We are based in Islamabad, Pakistan, and deliver remotely to US, UK, and GCC project teams on overlapping working hours. We do not claim local registered offices in those markets; procurement should treat us as a remote specialist supplier with Islamabad as the operating base.",
        ),
    ]
    howto = {
        "@context": "https://schema.org",
        "@type": "HowTo",
        "name": "From first call to coordinated BIM model",
        "description": "How HMX-Global Engineering engages on BIM and Scan-to-BIM projects.",
        "step": [
            {"@type": "HowToStep", "position": 1, "name": "Scope call", "text": "Share drawings, cloud sample, or brief. We clarify LOD, disciplines, and success criteria."},
            {"@type": "HowToStep", "position": 2, "name": "Pilot (optional)", "text": "Run a free or paid sample zone to lock standards before full production."},
            {"@type": "HowToStep", "position": 3, "name": "Production", "text": "Model to the agreed matrix with weekly coordination packages."},
            {"@type": "HowToStep", "position": 4, "name": "QA & federation", "text": "Clash and model-health checks; issue log shared in your CDE or tracker."},
            {"@type": "HowToStep", "position": 5, "name": "Handover", "text": "Native + exchange formats, documentation, and optional dedicated-team transition."},
        ],
    }
    body = f'''<main id="main">
<section class="hero engineered" aria-label="Hero">
  <div class="wrap">
    <p class="brand-mark">HMX-Global</p>
    <h1>Buy BIM &amp; Scan-to-BIM consulting products — not vague “capacity”</h1>
    <p class="lede">Encyclopedic product pages, published pricing bands, free pilots, and infrastructure-credible delivery from Islamabad to US · UK · GCC teams.</p>
    <div class="cta-row">
      <a class="btn lg" href="/contact/">Get a 48-hour quote</a>
      <a class="btn ghost lg" href="/products/">Browse products</a>
      <a class="btn ghost lg" href="/tools/scan-to-bim-calculator/">Cost calculator</a>
    </div>
    <div class="badge-row" aria-label="Focus areas">
      <span class="badge">32 product encyclopedias</span>
      <span class="badge">Scan-to-BIM calculator</span>
      <span class="badge">ISO 19650-aligned</span>
      <span class="badge">Remote US · UK · GCC</span>
    </div>
  </div>
  <div class="tunnel-stage" aria-hidden="true"><span></span><span></span><span></span><span></span></div>
</section>

<section class="section">
  <div class="wrap">
    <p class="kicker">Why teams buy from us</p>
    <h2 class="reveal">Heavy-civil proof first — then scalable BIM production</h2>
    <p class="sub">Most BIM vendors lead with buildings. We lead with infrastructure geometry that breaks generic building workflows — then apply the same discipline to Scan-to-BIM and building packages.</p>
    <div class="metric-row">
      <div class="metric"><strong class="count" data-count="48" data-suffix="h">0h</strong><span>Quote turnaround target with complete inputs</span></div>
      <div class="metric"><strong>±5–15mm</strong><span>Typical Scan-to-BIM critical tolerance band*</span></div>
      <div class="metric"><strong class="count" data-count="18" data-prefix="$" data-suffix="–35/hr">$0</strong><span>Indicative dedicated-team band (see pricing)</span></div>
    </div>
    <p class="muted">*Tolerance depends on cloud quality, LOD, and element priority — locked in writing before production.</p>
  </div>
</section>

<section class="section alt">
  <div class="wrap">
    <p class="kicker">Product catalog</p>
    <h2 class="reveal">What you can buy</h2>
    <p class="sub">Each product is a consulting SKU with a 5,000+ word encyclopedia, FAQ schema, and quote path.</p>
    <div class="grid cols-3">
      <a class="card lift reveal" href="/products/scan-to-bim/"><h3>Scan-to-BIM</h3><p>Point cloud to coordinated as-builts with documented tolerances.</p></a>
      <a class="card lift reveal" href="/products/bim-services/"><h3>BIM Services</h3><p>Modelling packages and dedicated production teams.</p></a>
      <a class="card lift reveal" href="/products/infrastructure-bim/"><h3>Infrastructure BIM</h3><p>Tunnels, corridors, dams — our differentiator.</p></a>
      <a class="card lift reveal" href="/products/clash-detection/"><h3>Clash Detection</h3><p>Issue-driven federation, not screenshot dumps.</p></a>
      <a class="card lift reveal" href="/products/4d-bim/"><h3>4D / 5D BIM</h3><p>Schedule and quantity-linked model packages.</p></a>
      <a class="card lift reveal" href="/tools/scan-to-bim-calculator/"><h3>Cost calculator</h3><p>Interactive estimate → formal quote.</p></a>
    </div>
    <p style="margin-top:18px"><a class="btn" href="/products/">View all products</a>
    <a class="btn ghost" href="/for/owners/">For Owners</a>
    <a class="btn ghost" href="/for/contractors/">For Contractors</a></p>
  </div>
</section>

<section class="section">
  <div class="wrap">
    <p class="kicker">Services hub</p>
    <h2 class="reveal">Delivery paths</h2>
    <p class="sub">One job per engagement: clear LOD, clear formats, clear QA.</p>
    <div class="grid cols-3">
      <div class="panel reveal">
        <h3><a href="/services/bim/scan-to-bim/">Scan-to-BIM</a></h3>
        <p>Point cloud to Revit/IFC as-builts for renovation, retrofit, and existing-condition packages — with documented accuracy.</p>
      </div>
      <div class="panel reveal">
        <h3><a href="/infrastructure-tunnel-bim/">Infrastructure &amp; tunnel BIM</a></h3>
        <p>Tunnels, dams, motorways, bridges, metro interfaces — federated models and coordination that respect civil constraints.</p>
      </div>
      <div class="panel reveal">
        <h3><a href="/services/">Building BIM &amp; coordination</a></h3>
        <p>Architectural/structural/MEP modelling, clash detection, and dedicated production teams.</p>
      </div>
    </div>
  </div>
</section>

<section class="section alt">
  <div class="wrap">
    <p class="kicker">Proof</p>
    <h2 class="reveal">Named project summaries</h2>
    <p class="sub">Fuller write-ups live on individual project pages — not recycled homepage blurbs.</p>
    <div class="grid" style="gap:22px">
      {"".join(f'''<article class="project reveal">
        <img src="{p["img"]}" width="140" height="100" alt="{esc(p["name"])}" loading="lazy" />
        <div>
          <h3><a href="/projects/{p["slug"]}/">{esc(p["name"])}</a></h3>
          <p>{esc(p["summary"])}</p>
          <p class="muted">{esc(p["tags"])}</p>
        </div>
      </article>''' for p in PROJECTS[:6])}
    </div>
  </div>
</section>

<section class="section">
  <div class="wrap">
    <p class="kicker">Process</p>
    <h2 class="reveal">From first call to coordinated model</h2>
    <div class="tabs">
      <div class="tablist" role="tablist">
        <button type="button" role="tab" aria-selected="true" aria-controls="t-steps">Steps</button>
        <button type="button" role="tab" aria-selected="false" aria-controls="t-table">Full table</button>
      </div>
      <div class="tabpanel active" id="t-steps" role="tabpanel">
        <ol class="ticks" style="list-style:decimal;padding-left:1.2em">
          <li>Scope call — drawings, cloud sample, or brief</li>
          <li>Pilot — sample zone locks standards</li>
          <li>Production — weekly packages to matrix</li>
          <li>QA — clash &amp; model health</li>
          <li>Handover — CDE-ready folder</li>
        </ol>
      </div>
      <div class="tabpanel" id="t-table" role="tabpanel">
        <table class="data">
          <thead><tr><th>Step</th><th>What happens</th><th>You get</th></tr></thead>
          <tbody>
            <tr><td>1. Scope call</td><td>Drawings, cloud sample, or brief</td><td>LOD &amp; success criteria draft</td></tr>
            <tr><td>2. Pilot</td><td>Sample zone or limited package</td><td>Standards locked before volume</td></tr>
            <tr><td>3. Production</td><td>Model to agreed matrix</td><td>Weekly packages</td></tr>
            <tr><td>4. QA</td><td>Clash &amp; model health</td><td>Issue log</td></tr>
            <tr><td>5. Handover</td><td>Native + exchange formats</td><td>CDE-ready folder</td></tr>
          </tbody>
        </table>
      </div>
    </div>
  </div>
</section>

<section class="section alt" id="team-preview">
  <div class="wrap">
    <p class="kicker">People</p>
    <h2 class="reveal">Founder-led delivery</h2>
    <div class="person reveal" style="max-width:640px">
      <div class="avatar" aria-hidden="true">WA</div>
      <div>
        <h3 style="margin:0;font-family:var(--serif)">Waqas Akram</h3>
        <p class="muted" style="margin:4px 0 8px">Founder &amp; Principal</p>
        <p>Leads commercial scopes and infrastructure BIM standards. Additional engineer profiles are published on the <a href="/about/team/">team page</a> as verified bios are ready — we do not invent names or credentials.</p>
      </div>
    </div>
  </div>
</section>

<section class="section">
  <div class="wrap">
    <p class="kicker">FAQ</p>
    <h2 class="reveal">Buyer questions</h2>
    <p class="sub">Longer answers live on the <a href="/faq/">FAQ page</a> (canonical FAQPage). Homepage FAQs are a short commercial set only.</p>
    {faq_html(faqs[:4])}
  </div>
</section>

{cta_band("Tell us about the asset", "Share a drawing, cloud sample, or brief — we respond with scope questions and a quote path within 48 hours when inputs are complete.", "/contact/", "Request your quote")}
</main>'''
    # Homepage: Organization + WebSite + LocalBusiness + HowTo + Person; NO FAQPage (SCHEMA-08 fix — FAQ lives on /faq/)
    page(
        path="/index.html",
        title="HMX-Global Engineering — BIM & Scan-to-BIM Delivery",
        description="Infrastructure-credible BIM and Scan-to-BIM from Islamabad. Tunnel, dam, motorway, and building digital delivery with published pricing and free pilots.",
        canonical=f"{BASE}/",
        nav_current="/",
        body=body,
        schemas=[org_schema(), website_schema(), local_business_schema(), howto] + person_schemas(),
        og_image="/assets/og-home.svg",
    )


def build_contact() -> None:
    crumbs = [("Home", "/"), ("Contact", "/contact/")]
    body = f'''<main id="main">
<div class="wrap page-hero">
  {crumb_html(crumbs)}
  <h1>Contact HMX-Global</h1>
  <p class="lede">Send a brief, drawing, or scan sample. We reply with clarifying questions and a quote path — target 48 hours when inputs are complete.</p>
</div>
<section class="section">
  <div class="wrap grid cols-2">
    <div>
      {contact_form(True, "cf")}
    </div>
    <div>
      <h2 style="font-family:var(--serif);font-size:1.4rem;margin-top:0">What happens next</h2>
      <ul class="ticks">
        <li>We confirm receipt and missing inputs (LOD, disciplines, formats).</li>
        <li>Optional free pilot scope if fit is unclear.</li>
        <li>Indicative commercial path using published pricing bands.</li>
        <li>Kickoff pack: naming, CDE folders, weekly cadence.</li>
      </ul>
      <p class="muted" style="margin-top:18px">Email: <a href="mailto:{EMAIL}">{EMAIL}</a><br />
      Base: Islamabad, Pakistan · remote delivery to US / UK / GCC calendars<br />
      No public phone number yet — email or form is the primary channel. WhatsApp can be added once a dedicated business line is confirmed.</p>
      <div id="pilot" style="margin-top:28px;padding-top:20px;border-top:1px solid var(--line)">
        <h2 style="font-family:var(--serif);font-size:1.35rem">Start a free pilot</h2>
        <p class="muted">Use the form and select project type + mark “pilot” in the brief. Or email <a href="mailto:{EMAIL}?subject=Free%20pilot%20request">{EMAIL}</a> with a sample zone description. Pilots lock modelling standards before volume work.</p>
        <p><a class="btn" href="#cf-name">Jump to form</a></p>
      </div>
    </div>
  </div>
</section>
</main>'''
    # No self-linking bottom CTA to /contact/
    page(
        path="/contact/",
        title="Contact — HMX-Global Engineering",
        description="Request a BIM or Scan-to-BIM quote from HMX-Global. Form submits to info@hmx-global.com. Free pilot available.",
        canonical=f"{BASE}/contact/",
        nav_current="/contact/",
        body=body,
        schemas=[breadcrumbs([("Home", f"{BASE}/"), ("Contact", f"{BASE}/contact/")]), org_schema()],
    )
    # thank-you
    page(
        path="/contact/thank-you/",
        title="Thank you — HMX-Global",
        description="Your enquiry was submitted to HMX-Global Engineering.",
        canonical=f"{BASE}/contact/thank-you/",
        nav_current="/contact/",
        body=f'''<main id="main"><div class="wrap page-hero">
  <h1>Thank you</h1>
  <p class="lede">Your message is on its way to {EMAIL}. If you do not see a reply within two business days, email us directly and mention the form submission.</p>
  <p><a class="btn" href="/projects/">Browse projects</a> <a class="btn ghost" href="/pricing/">See pricing bands</a></p>
</div></main>''',
        schemas=[breadcrumbs([("Home", f"{BASE}/"), ("Contact", f"{BASE}/contact/"), ("Thank you", f"{BASE}/contact/thank-you/")])],
    )


def build_scan_to_bim() -> None:
    url = f"{BASE}/services/bim/scan-to-bim/"
    crumbs = [
        ("Home", "/"),
        ("Services", "/services/"),
        ("BIM", "/services/"),
        ("Scan-to-BIM", "/services/bim/scan-to-bim/"),
    ]
    faqs = [
        (
            "How accurate are your as-built models?",
            "We target roughly ±5–15 mm on critical architectural and structural elements when the registered cloud supports it. Non-critical or occluded elements are modelled to the agreed LOD matrix with explicit exclusions. Accuracy is written into the quote — not implied.",
        ),
        (
            "How long does Scan-to-BIM take per floor?",
            "A typical commercial floor plate (architectural + structural prioritisation, LOD 300-ish) often lands in the multi-day to two-week range depending on area, clutter, MEP density, and cloud cleanliness. Dense MEP LOD 400 scopes take longer. We estimate from a sample zone, not slogans.",
        ),
        (
            "What scanners and formats do you accept?",
            "We work from registered point clouds (E57, RCP/RCS, PTS/PTX and common exchange sets). Scanner brand matters less than registration quality, density on critical surfaces, and colour/intensity usefulness. Send a sample tile with your enquiry.",
        ),
        (
            "Do you do tunnel and underground Scan-to-BIM?",
            "Yes. Reality capture for tunnels, galleries, and underground civil works is part of our infrastructure positioning — see Infrastructure & Tunnel BIM. Underground Scan-to-BIM needs careful control networks and occlusion planning; we scope those explicitly.",
        ),
        (
            "What deliverables do we receive?",
            "Typically Revit models (RVT), Navisworks/NWC or IFC exchange, a deviation/QA note against the cloud for critical elements, and a folder structure ready for your CDE. Formats are confirmed in the BEP/quote.",
        ),
    ]
    body = f'''<main id="main">
<div class="wrap page-hero">
  {crumb_html(crumbs)}
  <p class="kicker">Commercial service</p>
  <h1>Scan-to-BIM services</h1>
  <p class="lede">Point cloud to coordinated as-built BIM — documented tolerances, LOD matrix, and formats buyers can put in an RFP.</p>
</div>
<section class="section">
  <div class="wrap prose">
    <div class="visual-break"><img src="/assets/project-scan.svg" width="1200" height="675" alt="Scan-to-BIM visual — point cloud to model concept" loading="eager" fetchpriority="high" /></div>
    <h2>What Scan-to-BIM means here</h2>
    <p>Scan-to-BIM is not “trace the cloud in Revit.” It is a controlled conversion from a registered point cloud into an information model with agreed level of development, element priorities, and measurable deviation checks on what matters for renovation, retrofit, or existing-condition coordination.</p>
    <p>We publish how cost moves — area, LOD, disciplines, cloud quality, turnaround — on the <a href="/pricing/">pricing page</a>. Infrastructure buyers should also read <a href="/infrastructure-tunnel-bim/">Infrastructure &amp; Tunnel BIM</a> for underground and corridor reality-capture scopes.</p>
    <h2>Typical workflow</h2>
    <ol>
      <li>Cloud intake &amp; registration health check</li>
      <li>LOD / LOI matrix and exclusion list</li>
      <li>Pilot zone (recommended)</li>
      <li>Production modelling by discipline priority</li>
      <li>Deviation QA on critical elements</li>
      <li>Federation &amp; handover package</li>
    </ol>
    <h2>Indicative Scan-to-BIM pricing signals</h2>
    <table class="data">
      <thead><tr><th>Package pattern</th><th>Indicative band</th><th>Notes</th></tr></thead>
      <tbody>
        <tr><td>Arch + struct floor plate (LOD ~300)</td><td>from ~USD $0.35–$0.90 / sq ft</td><td>Clean commercial cloud; exclusions apply</td></tr>
        <tr><td>Dense MEP as-built (LOD 350–400)</td><td>custom / higher</td><td>Density and accessibility dominate cost</td></tr>
        <tr><td>Sample pilot zone</td><td>free or low fixed fee</td><td>Locks standards before volume</td></tr>
      </tbody>
    </table>
    <p class="muted">Bands are indicative for planning conversations — not a public tariff. Complex heritage, tunnels, and plant rooms are scoped separately.</p>
  </div>
</section>
<section class="section alt"><div class="wrap">
  <h2>FAQ</h2>
  {faq_html(faqs)}
</div></section>
{cta_band("Send a cloud sample", "Attach a small registered tile or share a download link in the form — we will propose LOD and a pilot zone.", "/contact/")}
</main>'''
    page(
        path="/services/bim/scan-to-bim/",
        title="Scan-to-BIM Services — HMX-Global Engineering",
        description="Scan-to-BIM from point cloud to Revit/IFC as-builts. Accuracy bands, LOD matrix, tunnel scanning link-up, and indicative pricing.",
        canonical=url,
        nav_current="/services/bim/scan-to-bim/",
        body=body,
        schemas=[
            breadcrumbs([
                ("Home", f"{BASE}/"),
                ("Services", f"{BASE}/services/"),
                ("BIM", f"{BASE}/services/"),
                ("Scan-to-BIM", url),
            ]),
            {
                "@context": "https://schema.org",
                "@type": "Service",
                "name": "Scan-to-BIM",
                "provider": {"@id": f"{BASE}/#org"},
                "url": url,
                "areaServed": ["United States", "United Kingdom", "United Arab Emirates", "Pakistan"],
                "serviceType": "Scan-to-BIM",
            },
            faq_schema(faqs, url),
        ],
        og_image="/assets/project-scan.svg",
    )


def build_infra_flagship() -> None:
    url = f"{BASE}/infrastructure-tunnel-bim/"
    crumbs = [("Home", "/"), ("Infrastructure & Tunnel BIM", "/infrastructure-tunnel-bim/")]
    # SCHEMA-01 fix: no self-review. Author = Waqas; reviewedBy omitted (or use org).
    article = {
        "@context": "https://schema.org",
        "@type": "Article",
        "headline": "Infrastructure & Tunnel BIM",
        "author": {
            "@type": "Person",
            "name": "Waqas Akram",
            "jobTitle": "Founder & Principal",
            "url": f"{BASE}/about/team/",
        },
        "publisher": {"@id": f"{BASE}/#org"},
        "datePublished": "2026-06-19",
        "dateModified": TODAY,
        "mainEntityOfPage": url,
        "image": f"{BASE}/assets/og-infra.svg",
        "description": "How HMX-Global delivers tunnel, dam, motorway, bridge, and metro BIM — distinct from building BIM workflows.",
    }
    faqs = [
        (
            "Have you delivered tunnel and underground BIM?",
            "Yes. Our reference set includes tunnel corridor coordination, dam underground works, and motorway packages. See named summaries on the projects page and individual project URLs for fuller write-ups.",
        ),
        (
            "What standards and formats do you work to?",
            "ISO 19650-aligned information management where clients require it; IFC/Navisworks federation for coordination; native tools per client BEP (commonly Revit, Civil 3D-adjacent workflows, and issue trackers). Standards are confirmed per project — not assumed.",
        ),
        (
            "How is infrastructure BIM different from building BIM?",
            "Alignments, corridors, underground clearances, and linear assets break building-centric family habits. We treat infrastructure as its own modelling and QA problem — which is why Scan-to-BIM for tunnels links here rather than only to building renovation pages.",
        ),
        (
            "Can Scan-to-BIM support tunnel as-builts?",
            "Yes. Reality capture for tunnels and galleries needs control discipline and occlusion planning. Start from Scan-to-BIM for commercial patterns, then scope underground packages on this page.",
        ),
    ]
    body = f'''<main id="main">
<div class="wrap page-hero">
  {crumb_html(crumbs)}
  <p class="kicker">Flagship capability</p>
  <h1>Infrastructure &amp; Tunnel BIM</h1>
  <p class="lede">Digital delivery for tunnels, dams, motorways, bridges, and metro interfaces — the work that exposes weak BIM vendors.</p>
</div>
<section class="section"><div class="wrap">
  <div class="visual-break"><img src="/assets/og-infra.svg" width="1200" height="675" alt="Infrastructure and tunnel BIM concept visual" loading="eager" fetchpriority="high" /></div>
  <div class="prose">
    <p>Building BIM playbooks fail underground. Clearances, alignments, temporary works, and multi-contract interfaces need federated models that construction teams can actually use — not glossy screenshots.</p>
    <p>HMX-Global positions here deliberately: infrastructure credibility first, then Scan-to-BIM and building production at scale. Author: <strong>Waqas Akram, Founder &amp; Principal</strong>.</p>
  </div>
  <div class="grid cols-2" style="margin-top:28px">
    <div class="panel"><h3><a href="/services/infrastructure-bim/tunnel-bim/">Tunnel BIM</a></h3><p>Corridor and underground geometry, clash packages, IFC/Navisworks handoff.</p></div>
    <div class="panel"><h3><a href="/services/infrastructure-bim/bridges/">Bridges</a></h3><p>Interface modelling for widenings, existing structures, and temporary works talks.</p></div>
    <div class="panel"><h3><a href="/services/infrastructure-bim/roads-highways/">Roads &amp; highways</a></h3><p>Corridor BIM with structures and utility conflict visibility.</p></div>
    <div class="panel"><h3><a href="/services/infrastructure-bim/dams-underground/">Dams &amp; underground</a></h3><p>Galleries and underground civil volumes for sequencing and review.</p></div>
    <div class="panel"><h3><a href="/services/infrastructure-bim/metro-rail/">Metro &amp; rail</a></h3><p>Station-box and interface coordination support.</p></div>
    <div class="panel"><h3><a href="/services/bim/scan-to-bim/">Scan-to-BIM for infra</a></h3><p>Reality capture to as-built for tunnels, plant, and existing civil assets.</p></div>
  </div>
</div></section>
<section class="section alt"><div class="wrap">
  <h2>FAQ</h2>
  {faq_html(faqs)}
</div></section>
{cta_band("Scope an infrastructure package", "Send alignment extracts, drawings, or a cloud sample — we will propose a pilot zone.", "/contact/")}
</main>'''
    page(
        path="/infrastructure-tunnel-bim/",
        title="Infrastructure & Tunnel BIM — HMX-Global Engineering",
        description="Tunnel, dam, motorway, bridge, and metro BIM delivery. Infrastructure-first digital delivery from HMX-Global.",
        canonical=url,
        nav_current="/infrastructure-tunnel-bim/",
        body=body,
        schemas=[
            breadcrumbs([("Home", f"{BASE}/"), ("Infrastructure & Tunnel BIM", url)]),
            article,
            faq_schema(faqs, url),
            org_schema(),
        ],
        og_image="/assets/og-infra.svg",
    )


def build_infra_subs() -> None:
    specs = [
        (
            "tunnel-bim",
            "Tunnel BIM",
            "Tunnel corridor and underground BIM coordination — alignment-aware modelling, clash packages, and handover suitable for contractor review.",
            [
                "Alignment-aware corridor and lining interfaces",
                "Hard-clash packages with issue logs",
                "IFC / Navisworks federation options",
                "Optional Scan-to-BIM as-built overlays",
            ],
            "Swat Motorway Tunnel corridor work informs how we stage tunnel packages — see projects.",
            "Tunnel BIM needs control of underground geometry and temporary works interfaces; we do not treat tunnels as long buildings.",
        ),
        (
            "bridges",
            "Bridge BIM",
            "Bridge and structure interface BIM for widenings, existing assets, and multi-discipline coordination.",
            [
                "Existing vs proposed interface clarity",
                "Federated structure/MEP conflict views",
                "Optioneering support for temporary works talks",
                "Exchange formats per client BEP",
            ],
            "Bridge widening interface work is summarised under projects.",
            "Bridge BIM succeeds when interfaces are explicit — not when every bolt is modelled without a matrix.",
        ),
        (
            "roads-highways",
            "Roads & Highways BIM",
            "Motorway and highway corridor BIM with structures interfaces and utility conflict visibility.",
            [
                "Corridor model packages",
                "Structures and drainage interface flags",
                "Utility conflict visibility for coordination",
                "Weekly federation cadence",
            ],
            "Motorway corridor BIM is part of our reference set.",
            "Highway BIM is linear-asset work: naming, phasing, and clash discipline matter more than building family libraries.",
        ),
        (
            "dams-underground",
            "Dams & Underground BIM",
            "Dam underground galleries and related civil volumes for sequencing conversations and review packages.",
            [
                "Underground opening clearability views",
                "Disciplined naming for multi-contract CDEs",
                "Quantity-aware review packages",
                "As-built / Scan-to-BIM optional add-on",
            ],
            "Dam underground works packages are listed on the projects page.",
            "Underground dam works punish vague LOD. We lock exclusions before production.",
        ),
        (
            "metro-rail",
            "Metro & Rail BIM",
            "Station-box and rail interface modelling support for multi-discipline coordination.",
            [
                "Station-box interface modelling",
                "Structure / MEP / architecture clash cycles",
                "Model health checks",
                "CDE-ready handover folders",
            ],
            "Metro station-box support is summarised under projects.",
            "Metro packages fail on interfaces. We prioritise clash clarity over cosmetic detail.",
        ),
    ]
    for slug, title, lede, ticks, proof, unique in specs:
        path = f"/services/infrastructure-bim/{slug}/"
        url = BASE + path
        # Unique FAQs per asset — CONTENT-03 fix
        faqs = [
            (f"Have you delivered {title.lower()} work?", proof + " Ask for a scoped pilot if your asset type differs."),
            (
                f"What makes {title} scopes different?",
                unique + " Standards and formats follow your BEP or our ISO 19650-aligned defaults.",
            ),
            (
                "What is a realistic start time?",
                "With drawings or a cloud sample, we can usually propose a pilot within a few business days and start production after standards lock — typically inside two weeks for well-defined packages.",
            ),
            (
                "How do you price this?",
                "Infrastructure packages are scoped (not pure per-hour guesses). See indicative dedicated-team and project bands on /pricing/, then request a quote with asset type and deliverables.",
            ),
        ]
        crumbs = [
            ("Home", "/"),
            ("Services", "/services/"),
            ("Infrastructure BIM", "/infrastructure-tunnel-bim/"),
            (title, path),
        ]
        body = f'''<main id="main">
<div class="wrap page-hero">
  {crumb_html(crumbs)}
  <h1>{esc(title)}</h1>
  <p class="lede">{esc(lede)}</p>
</div>
<section class="section"><div class="wrap grid cols-2">
  <div class="prose">
    <p>{esc(unique)}</p>
    <p>Related: <a href="/infrastructure-tunnel-bim/">Infrastructure &amp; Tunnel BIM hub</a> · <a href="/services/bim/scan-to-bim/">Scan-to-BIM</a> · <a href="/projects/">Projects</a></p>
    <ul class="ticks">{"".join(f"<li>{esc(t)}</li>" for t in ticks)}</ul>
  </div>
  <div>
    <h2 style="font-family:var(--serif);font-size:1.3rem;margin-top:0">FAQ</h2>
    {faq_html(faqs)}
  </div>
</div></section>
{cta_band(f"Scope {title}", "Send drawings or a brief — we will propose a pilot and commercial path.", "/contact/")}
</main>'''
        page(
            path=path,
            title=f"{title} — HMX-Global Engineering",
            description=lede[:155],
            canonical=url,
            nav_current="/infrastructure-tunnel-bim/",
            body=body,
            schemas=[
                breadcrumbs([
                    ("Home", f"{BASE}/"),
                    ("Services", f"{BASE}/services/"),
                    ("Infrastructure BIM", f"{BASE}/infrastructure-tunnel-bim/"),
                    (title, url),
                ]),
                {
                    "@context": "https://schema.org",
                    "@type": "Service",
                    "name": title,
                    "provider": {"@id": f"{BASE}/#org"},
                    "url": url,
                    "serviceType": title,
                },
                faq_schema(faqs, url),
            ],
        )


def build_locations() -> None:
    markets = [
        (
            "bim-services-usa",
            "USA",
            "United States",
            "US",
            "BIM and Scan-to-BIM for US project teams — remote delivery aligned to US working hours, NBIMS-US / NCS-aware conversations, and contractor CDEs.",
            [
                "We discuss NBIMS-US and National CAD Standard (NCS) expectations when clients specify them — not as decoration.",
                "AIA/AGC-style delivery conversations are common on US building scopes; we map LOD matrices to your EIR language.",
                "Eastern / Central / Pacific overlap windows are scheduled explicitly for coordination calls.",
                "We do not claim a US registered office — Islamabad base, remote specialist supply.",
            ],
            [
                (
                    "Do you follow US BIM standards?",
                    "When the project specifies NBIMS-US, NCS, or owner BIM standards, we align naming, LOD, and exchange to that EIR. If none is provided, we propose a practical matrix and folder discipline compatible with common US contractor CDEs.",
                ),
                (
                    "What timezones do you cover?",
                    "Islamabad-based teams overlap US Eastern and Central mornings/afternoons routinely; Pacific overlap is scheduled for critical workshops. Async model packages reduce meeting load.",
                ),
                (
                    "Can you support US Scan-to-BIM renovation work?",
                    "Yes — commercial and institutional as-builts are a core Scan-to-BIM pattern. Send a cloud sample and LOD intent for a 48-hour quote path.",
                ),
                (
                    "Do you have US project examples on the site?",
                    "Named public case studies are published as client permission allows. Heritage heavy-civil proof is listed on /projects/; US commercial work follows the same QA pattern even when branding is confidential.",
                ),
            ],
        ),
        (
            "bim-services-uk",
            "UK",
            "United Kingdom",
            "GB",
            "ISO 19650-aligned BIM and Scan-to-BIM for UK teams — BEP-compatible delivery, CDE discipline, and clear information requirements.",
            [
                "UK Government BIM mandate context: Tier 1 / public-sector supply chains often require ISO 19650 information management — we work inside your BEP.",
                "We reference BS EN ISO 19650 parts as adopted on the project (not PAS 1192 nostalgia unless the client still cites transitional docs).",
                "RIBA Plan of Work stages help frame when Scan-to-BIM and design BIM packages are useful — we map deliverables to stage intent.",
                "CIC BIM Protocol concepts appear in many UK contracts; we follow the appointment documents you provide.",
            ],
            [
                (
                    "Is ISO 19650 mandatory in the UK?",
                    "For many publicly funded and Tier-1 supply-chain projects, ISO 19650-aligned information management is effectively required by contract even when the word “mandatory” is debated. We deliver to the EIR/BEP you issue.",
                ),
                (
                    "Do you write BIM Execution Plans?",
                    "We contribute BEP content for our scope and can draft practical BEP sections for production workflows. Appointing-party EIRs remain the client’s responsibility unless separately engaged.",
                ),
                (
                    "Can you work in UK contractor CDEs?",
                    "Yes — Autodesk Construction Cloud, Asite, Viewpoint-style folders, and similar. Access and permissioning follow your IT rules.",
                ),
                (
                    "How do UK Scan-to-BIM packages usually start?",
                    "Registered cloud sample, LOD matrix, exclusions, and a pilot zone. Accuracy bands and formats are written before production.",
                ),
            ],
        ),
        (
            "bim-services-uae",
            "UAE",
            "United Arab Emirates",
            "AE",
            "BIM and Scan-to-BIM for UAE projects — Dubai and Abu Dhabi delivery contexts, mandate-aware conversations, and remote GCC overlap hours.",
            [
                "Dubai Municipality and related authority BIM expectations are treated as project rules when cited in your EIR — we do not invent compliance claims.",
                "Abu Dhabi / ADAC and large developer standards vary by appointment; we align to the documents issued.",
                "Gigaproject adjacency (including KSA/NEOM-region conversations) is scoped honestly: we support packages we can staff, not logo tourism.",
                "Site language is English for deliverables unless bilingual documentation is contracted; we do not claim Arabic UI content on this website.",
            ],
            [
                (
                    "Do you work to UAE authority BIM requirements?",
                    "Yes when those requirements are in the appointment documents. We model and package to the named standard — Dubai Municipality, developer BIM manuals, or project-specific EIRs.",
                ),
                (
                    "Do you offer Arabic-language deliverables?",
                    "This website and default deliverables are English. Arabic documentation can be discussed as a scoped add-on with clear translation ownership — we do not advertise Arabic site content we do not have.",
                ),
                (
                    "Can you support Scan-to-BIM for UAE renovation and as-builts?",
                    "Yes. Heat, access, and as-built verification are common drivers. Send cloud samples and LOD intent for pricing.",
                ),
                (
                    "Where are you based relative to UAE time?",
                    "Islamabad is a practical overlap with UAE business hours for daily coordination. We are a remote specialist supplier, not a Dubai free-zone entity unless separately established.",
                ),
            ],
        ),
    ]
    for slug, short, country, code, lede, bullets, faqs in markets:
        path = f"/locations/{slug}/"
        url = BASE + path
        crumbs = [("Home", "/"), ("Locations", "/locations/"), (short, path)]
        body = f'''<main id="main">
<div class="wrap page-hero">
  {crumb_html(crumbs)}
  <h1>BIM services — {esc(short)}</h1>
  <p class="lede">{esc(lede)}</p>
</div>
<section class="section"><div class="wrap">
  <ul class="ticks">{"".join(f"<li>{esc(b)}</li>" for b in bullets)}</ul>
  <div class="grid cols-2" style="margin-top:28px">
    <div class="panel"><h3><a href="/services/bim/scan-to-bim/">Scan-to-BIM</a></h3><p>As-built models with documented tolerances.</p></div>
    <div class="panel"><h3><a href="/infrastructure-tunnel-bim/">Infrastructure BIM</a></h3><p>Tunnel, corridor, and heavy-civil digital delivery.</p></div>
  </div>
</div></section>
<section class="section alt"><div class="wrap">
  <h2>FAQ — {esc(short)}</h2>
  {faq_html(faqs)}
</div></section>
{cta_band(f"Talk about a {short} project", "Tell us the city, asset type, and LOD intent.", "/contact/")}
</main>'''
        page(
            path=path,
            title=f"BIM Services in {short} — HMX-Global Engineering",
            description=lede[:155],
            canonical=url,
            nav_current="/services/",
            body=body,
            schemas=[
                breadcrumbs([
                    ("Home", f"{BASE}/"),
                    ("Locations", f"{BASE}/locations/"),
                    (short, url),
                ]),
                {
                    "@context": "https://schema.org",
                    "@type": "Service",
                    "name": f"BIM services — {short}",
                    "provider": {"@id": f"{BASE}/#org"},
                    "url": url,
                    "areaServed": country,  # SCHEMA-04 fix: country-specific
                    "serviceType": "BIM services",
                },
                faq_schema(faqs, url),
            ],
        )
    # locations index
    page(
        path="/locations/",
        title="Locations — HMX-Global Engineering",
        description="Remote BIM and Scan-to-BIM delivery for USA, UK, and UAE project teams from Islamabad.",
        canonical=f"{BASE}/locations/",
        nav_current="/services/",
        body=f'''<main id="main"><div class="wrap page-hero">
  {crumb_html([("Home","/"),("Locations","/locations/")])}
  <h1>Markets we serve remotely</h1>
  <p class="lede">Islamabad base. US, UK, and UAE project calendars. No fake local offices.</p>
  <div class="grid cols-3" style="margin-top:24px">
    <div class="panel"><h3><a href="/locations/bim-services-usa/">USA</a></h3><p>NBIMS-US / NCS-aware remote delivery.</p></div>
    <div class="panel"><h3><a href="/locations/bim-services-uk/">UK</a></h3><p>ISO 19650-aligned packages.</p></div>
    <div class="panel"><h3><a href="/locations/bim-services-uae/">UAE</a></h3><p>Mandate-aware GCC overlap hours.</p></div>
  </div>
</div></main>''',
        schemas=[breadcrumbs([("Home", f"{BASE}/"), ("Locations", f"{BASE}/locations/")])],
    )


def build_pricing() -> None:
    faqs = [
        (
            "Why publish bands instead of exact prices?",
            "BIM and Scan-to-BIM cost moves with LOD, disciplines, cloud quality, and rush. Bands let buyers plan; quotes lock scope. Hiding behind a form with zero numbers breaks trust — we publish how it works.",
        ),
        (
            "What is included in dedicated-team rates?",
            "Indicative USD $18–$35/hr covers modeller time for the agreed seniority mix. Software seats, rush premiums, and on-site work are separate. Minimums apply for dedicated pods.",
        ),
        (
            "How does the free pilot work?",
            "A bounded sample zone validates standards. If you proceed, pilot lessons become the production BEP. Start at /contact/#pilot.",
        ),
    ]
    body = f'''<main id="main">
<div class="wrap page-hero">
  {crumb_html([("Home","/"),("Pricing","/pricing/")])}
  <h1>Pricing bands</h1>
  <p class="lede">Transparent planning numbers — then a scoped quote. No blank “request pricing” wall.</p>
</div>
<section class="section"><div class="wrap">
  <div class="price">
    <h3>Dedicated production team</h3>
    <p class="band">USD $18–$35 / hour</p>
    <p class="muted">Indicative blended rates by seniority and discipline. Monthly retainers often package 80–160+ hours. Software seats and rush premiums extra.</p>
  </div>
  <div class="price">
    <h3>Project-based BIM packages</h3>
    <p class="band">from ~USD $2,500–$25,000+</p>
    <p class="muted">Fixed-scope modelling/coordination packages. Small building packages sit toward the low end; multi-discipline infrastructure packages scale with asset complexity.</p>
  </div>
  <div class="price">
    <h3>Scan-to-BIM</h3>
    <p class="band">from ~USD $0.35–$0.90 / sq ft</p>
    <p class="muted">Architectural + structural prioritisation on clean commercial clouds (LOD ~300 pattern). Dense MEP, heritage, and underground scopes are custom.</p>
  </div>
  <div class="price">
    <h3>Free pilot</h3>
    <p class="band">$0 scoped sample</p>
    <p class="muted">Bounded zone to lock standards. <a href="/contact/#pilot">Start a free pilot</a>.</p>
  </div>
</div></section>
<section class="section alt"><div class="wrap">
  <h2>FAQ</h2>
  {faq_html(faqs)}
</div></section>
{cta_band("Get a scoped quote", "Send inputs — we return clarifying questions and a commercial path.", "/contact/")}
</main>'''
    page(
        path="/pricing/",
        title="BIM Pricing — HMX-Global Engineering",
        description="Published BIM and Scan-to-BIM pricing bands: $18–$35/hr dedicated teams, project packages, and Scan-to-BIM from ~$0.35/sq ft.",
        canonical=f"{BASE}/pricing/",
        nav_current="/pricing/",
        body=body,
        schemas=[
            breadcrumbs([("Home", f"{BASE}/"), ("Pricing", f"{BASE}/pricing/")]),
            faq_schema(faqs, f"{BASE}/pricing/"),
        ],
    )


def build_projects() -> None:
    cards = "".join(
        f'''<article class="project">
  <img src="{p["img"]}" width="140" height="100" alt="{esc(p["name"])}" loading="lazy" />
  <div>
    <h3><a href="/projects/{p["slug"]}/">{esc(p["name"])}</a></h3>
    <p>{esc(p["summary"])}</p>
    <p class="muted">{esc(p["tags"])} · <a href="/projects/{p["slug"]}/">Full write-up</a></p>
  </div>
</article>'''
        for p in PROJECTS
    )
    page(
        path="/projects/",
        title="Projects — HMX-Global Engineering",
        description="Named BIM and Scan-to-BIM project summaries: tunnels, dams, motorways, metro, and as-built packages.",
        canonical=f"{BASE}/projects/",
        nav_current="/projects/",
        body=f'''<main id="main"><div class="wrap page-hero">
  {crumb_html([("Home","/"),("Projects","/projects/")])}
  <h1>Projects</h1>
  <p class="lede">Each card links to its own page — not a duplicate of the homepage blurb.</p>
  <div class="grid" style="margin-top:24px;gap:22px">{cards}</div>
</div></main>''',
        schemas=[breadcrumbs([("Home", f"{BASE}/"), ("Projects", f"{BASE}/projects/")])],
    )
    for p in PROJECTS:
        url = f"{BASE}/projects/{p['slug']}/"
        page(
            path=f"/projects/{p['slug']}/",
            title=f"{p['name']} — HMX-Global Projects",
            description=p["summary"][:155],
            canonical=url,
            nav_current="/projects/",
            body=f'''<main id="main"><div class="wrap page-hero">
  {crumb_html([("Home","/"),("Projects","/projects/"),(p["name"], f"/projects/{p["slug"]}/")])}
  <h1>{esc(p["name"])}</h1>
  <p class="lede">{esc(p["summary"])}</p>
</div>
<section class="section"><div class="wrap prose">
  <div class="visual-break"><img src="{p["img"]}" width="1200" height="675" alt="{esc(p["name"])}" loading="eager" /></div>
  <p>{esc(p["detail"])}</p>
  <p class="muted">{esc(p["tags"])}</p>
  <p>Related: <a href="/infrastructure-tunnel-bim/">Infrastructure &amp; Tunnel BIM</a> · <a href="/services/bim/scan-to-bim/">Scan-to-BIM</a></p>
</div></section>
{cta_band("Discuss a similar asset", "Tell us how your scope compares.", "/contact/")}
</main>''',
            schemas=[
                breadcrumbs([
                    ("Home", f"{BASE}/"),
                    ("Projects", f"{BASE}/projects/"),
                    (p["name"], url),
                ]),
                {
                    "@context": "https://schema.org",
                    "@type": "CreativeWork",
                    "name": p["name"],
                    "description": p["detail"],
                    "url": url,
                    "image": BASE + p["img"],
                    "creator": {"@id": f"{BASE}/#org"},
                },
            ],
        )


def build_about_team() -> None:
    page(
        path="/about/",
        title="About — HMX-Global Engineering",
        description="HMX-Global Engineering is an Islamabad-based BIM and Scan-to-BIM delivery firm focused on infrastructure-credible digital delivery.",
        canonical=f"{BASE}/about/",
        nav_current="/about/",
        body=f'''<main id="main"><div class="wrap page-hero">
  {crumb_html([("Home","/"),("About","/about/")])}
  <h1>About HMX-Global</h1>
  <p class="lede">Founder-led digital delivery. Islamabad base. Remote service for US, UK, and GCC project teams — without inventing foreign offices.</p>
</div>
<section class="section"><div class="wrap prose">
  <p>HMX-Global Engineering builds BIM and Scan-to-BIM packages with an infrastructure bias: tunnels, dams, motorways, and interfaces that break shallow building-only vendors.</p>
  <p>We publish pricing bands, run free pilots, and refuse placeholder team fiction. Roles without verified public bios stay unnamed until ready — see <a href="/about/team/">team</a>.</p>
  <p><a href="/about/certifications/">Certifications &amp; standards posture</a></p>
</div></section>
{cta_band("Work with us", "Send a brief to start scoping.", "/contact/")}
</main>''',
        schemas=[
            breadcrumbs([("Home", f"{BASE}/"), ("About", f"{BASE}/about/")]),
            org_schema(),
        ]
        + person_schemas(),
    )
    page(
        path="/about/team/",
        title="Team — HMX-Global Engineering",
        description="HMX-Global team: Founder & Principal Waqas Akram. Additional engineer profiles published when verified.",
        canonical=f"{BASE}/about/team/",
        nav_current="/about/",
        body=f'''<main id="main"><div class="wrap page-hero">
  {crumb_html([("Home","/"),("About","/about/"),("Team","/about/team/")])}
  <h1>Team</h1>
  <p class="lede">Verified profiles only. No initials standing in for invented people.</p>
</div>
<section class="section"><div class="wrap team-grid">
  <div class="person">
    <div class="avatar" aria-hidden="true">WA</div>
    <div>
      <h2 style="margin:0;font-size:1.25rem;font-family:var(--serif)">Waqas Akram</h2>
      <p class="muted">Founder &amp; Principal</p>
      <p>Owns commercial scopes, infrastructure BIM standards, and client delivery quality. Consistent title across the site and schema.</p>
    </div>
  </div>
  <div class="person">
    <div class="avatar" aria-hidden="true">+</div>
    <div>
      <h2 style="margin:0;font-size:1.25rem;font-family:var(--serif)">Production engineers</h2>
      <p class="muted">Profiles publishing soon</p>
      <p>Additional named engineers will appear here with job titles and credentials as bios are approved. Until then we do not publish placeholder names.</p>
    </div>
  </div>
</div></section>
</main>''',
        schemas=[
            breadcrumbs([
                ("Home", f"{BASE}/"),
                ("About", f"{BASE}/about/"),
                ("Team", f"{BASE}/about/team/"),
            ])
        ]
        + person_schemas(),
    )
    page(
        path="/about/certifications/",
        title="Certifications — HMX-Global Engineering",
        description="Standards posture for HMX-Global: ISO 19650-aligned delivery. Formal certificate numbers published when issued.",
        canonical=f"{BASE}/about/certifications/",
        nav_current="/about/",
        body=f'''<main id="main"><div class="wrap page-hero">
  {crumb_html([("Home","/"),("About","/about/"),("Certifications","/about/certifications/")])}
  <h1>Certifications &amp; standards</h1>
  <p class="lede">We work ISO 19650-aligned. We do not display certificate numbers we have not earned.</p>
</div>
<section class="section"><div class="wrap prose">
  <p>When formal ISO or software partner certificates are issued, they will be listed here with verification links. Until then, judge us on BEPs, pilots, and project QA packs.</p>
</div></section>
</main>''',
        schemas=[
            breadcrumbs([
                ("Home", f"{BASE}/"),
                ("About", f"{BASE}/about/"),
                ("Certifications", f"{BASE}/about/certifications/"),
            ])
        ],
    )


def build_blog_and_resources() -> None:
    posts = [
        {
            "slug": "scan-to-bim-accuracy-what-buyers-should-demand",
            "title": "Scan-to-BIM accuracy: what buyers should demand",
            "desc": "How to specify Scan-to-BIM tolerances, LOD matrices, and QA so ±5–15 mm claims mean something.",
            "body": '''<p>Buyers hear “millimetre accuracy” on every sales call. Without a registered cloud health check, an LOD matrix, and a deviation method on critical elements, the claim is marketing.</p>
<p>Ask for: (1) critical element list, (2) tolerance band per element class, (3) exclusion list for occlusions, (4) sample deviation screenshots from a pilot zone, (5) formats for your CDE.</p>
<p>HMX-Global targets roughly ±5–15 mm on critical architectural/structural elements when the cloud supports it — written into the quote. Read the <a href="/services/bim/scan-to-bim/">Scan-to-BIM service page</a> and <a href="/pricing/">pricing bands</a>.</p>''',
        },
        {
            "slug": "iso-19650-for-outsourced-bim-teams",
            "title": "ISO 19650 for outsourced BIM teams",
            "desc": "What outsourced BIM suppliers must actually deliver under ISO 19650-aligned appointments.",
            "body": '''<p>ISO 19650 is information management, not a modelling style. Outsourced teams fail when they ignore the EIR, invent folder trees, or deliver “final” models without status.</p>
<p>Practical supplier obligations: naming per BEP, CDE status codes, container discipline, and exchange packages that appointing parties can accept. UK buyers: see our <a href="/locations/bim-services-uk/">UK market page</a>.</p>''',
        },
    ]
    cards = "".join(
        f'<div class="panel"><h3><a href="/blog/{p["slug"]}/">{esc(p["title"])}</a></h3><p>{esc(p["desc"])}</p></div>'
        for p in posts
    )
    page(
        path="/blog/",
        title="BIM Blog — Insights for AEC Teams | HMX-Global",
        description="Articles on BIM, Scan-to-BIM accuracy, ISO 19650 for outsourced teams, and infrastructure digital delivery.",
        canonical=f"{BASE}/blog/",
        nav_current="/blog/",
        body=f'''<main id="main"><div class="wrap page-hero">
  {crumb_html([("Home","/"),("Blog","/blog/")])}
  <h1>BIM blog</h1>
  <p class="lede">Practical notes for buyers and delivery leads — not empty promises.</p>
  <div class="grid cols-2" style="margin-top:24px">{cards}</div>
  <p class="muted" style="margin-top:20px"><a href="/blog/feed.xml">RSS feed</a></p>
</div></main>''',
        schemas=[breadcrumbs([("Home", f"{BASE}/"), ("Blog", f"{BASE}/blog/")])],
    )
    # RSS
    items_xml = "".join(
        f"""<item>
<title>{esc(p["title"])}</title>
<link>{BASE}/blog/{p["slug"]}/</link>
<guid>{BASE}/blog/{p["slug"]}/</guid>
<description>{esc(p["desc"])}</description>
<pubDate>{TODAY}</pubDate>
</item>"""
        for p in posts
    )
    (ROOT / "blog" / "feed.xml").write_text(
        f'''<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0"><channel>
<title>HMX-Global Engineering Blog</title>
<link>{BASE}/blog/</link>
<description>BIM and Scan-to-BIM articles from HMX-Global Engineering</description>
{items_xml}
</channel></rss>''',
        encoding="utf-8",
    )
    for p in posts:
        url = f"{BASE}/blog/{p['slug']}/"
        page(
            path=f"/blog/{p['slug']}/",
            title=f"{p['title']} — HMX-Global Blog",
            description=p["desc"],
            canonical=url,
            nav_current="/blog/",
            body=f'''<main id="main"><div class="wrap page-hero">
  {crumb_html([("Home","/"),("Blog","/blog/"),(p["title"], f"/blog/{p["slug"]}/")])}
  <h1>{esc(p["title"])}</h1>
  <p class="muted">By Waqas Akram, Founder &amp; Principal · {TODAY}</p>
</div>
<section class="section"><div class="wrap prose">{p["body"]}</div></section>
{cta_band("Talk to delivery", "Questions about applying this on your project?", "/contact/")}
</main>''',
            schemas=[
                breadcrumbs([
                    ("Home", f"{BASE}/"),
                    ("Blog", f"{BASE}/blog/"),
                    (p["title"], url),
                ]),
                {
                    "@context": "https://schema.org",
                    "@type": "Article",
                    "headline": p["title"],
                    "author": {
                        "@type": "Person",
                        "name": "Waqas Akram",
                        "jobTitle": "Founder & Principal",
                    },
                    "datePublished": TODAY,
                    "dateModified": TODAY,
                    "publisher": {"@id": f"{BASE}/#org"},
                    "mainEntityOfPage": url,
                },
            ],
        )

    # Best BIM guide — real article not stub
    guide_url = f"{BASE}/resources/best-bim-for-infrastructure/"
    page(
        path="/resources/best-bim-for-infrastructure/",
        title="Best BIM Partners for Infrastructure (2026) — HMX-Global",
        description="How to choose a BIM partner for tunnels, dams, motorways, and bridges — evaluation criteria, red flags, and pilot design.",
        canonical=guide_url,
        nav_current="/services/",
        body=f'''<main id="main"><div class="wrap page-hero">
  {crumb_html([("Home","/"),("Resources","/resources/guides/"),("Best BIM for infrastructure", "/resources/best-bim-for-infrastructure/")])}
  <h1>Best BIM partners for infrastructure (2026)</h1>
  <p class="lede">A buyer’s guide — criteria first, vendor logos second.</p>
</div>
<section class="section"><div class="wrap prose">
  <h2>What “best” should mean</h2>
  <p>“Best BIM company” lists are usually ads. For tunnels, dams, and corridors, evaluate: underground experience, federation discipline, Scan-to-BIM capability, ISO 19650 hygiene, and whether they publish how pricing works.</p>
  <h2>Evaluation checklist</h2>
  <ul class="ticks">
    <li>Named infrastructure references (even if redacted clients)</li>
    <li>Pilot zone before volume</li>
    <li>Written LOD / tolerance matrix</li>
    <li>CDE and BEP fluency</li>
    <li>Honest geography (remote vs local office claims)</li>
  </ul>
  <h2>Where HMX-Global fits</h2>
  <p>We are an Islamabad-based specialist with infrastructure bias and published bands on <a href="/pricing/">pricing</a>. Compare us with your shortlist using the checklist — then run a pilot.</p>
  <p>Related: <a href="/infrastructure-tunnel-bim/">Infrastructure &amp; Tunnel BIM</a></p>
</div></section>
{cta_band("Shortlist us with a pilot", "Send an asset brief.", "/contact/")}
</main>''',
        schemas=[
            breadcrumbs([
                ("Home", f"{BASE}/"),
                ("Guides", f"{BASE}/resources/guides/"),
                ("Best BIM for infrastructure", guide_url),
            ]),
            {
                "@context": "https://schema.org",
                "@type": "Article",
                "headline": "Best BIM Partners for Infrastructure (2026)",
                "author": {"@type": "Person", "name": "Waqas Akram", "jobTitle": "Founder & Principal"},
                "datePublished": TODAY,
                "dateModified": TODAY,
                "publisher": {"@id": f"{BASE}/#org"},
            },
        ],
    )

    page(
        path="/resources/guides/",
        title="Guides — HMX-Global Engineering",
        description="BIM buyer guides from HMX-Global. Live guides only — no phantom coming-soon lists.",
        canonical=f"{BASE}/resources/guides/",
        nav_current="/services/",
        body=f'''<main id="main"><div class="wrap page-hero">
  {crumb_html([("Home","/"),("Guides","/resources/guides/")])}
  <h1>Guides</h1>
  <p class="lede">Published guides only. Planned topics are not listed until URLs exist.</p>
  <div class="panel" style="margin-top:20px">
    <h3><a href="/resources/best-bim-for-infrastructure/">Choosing a BIM partner for infrastructure</a></h3>
    <p>Evaluation criteria for tunnels, dams, corridors, and bridges.</p>
  </div>
  <p class="muted" style="margin-top:16px">More guides will appear here when written — we removed “coming soon” phantoms that hurt trust.</p>
</div></main>''',
        schemas=[breadcrumbs([("Home", f"{BASE}/"), ("Guides", f"{BASE}/resources/guides/")])],
    )


def build_faq_services() -> None:
    faqs = [
        (
            "How much does BIM outsourcing cost per hour?",
            "Indicative dedicated-team rates are typically USD $18–$35/hr depending on seniority and discipline mix. Project packages and Scan-to-BIM are scoped differently — see /pricing/ for bands and cost drivers. Complete inputs unlock a 48-hour quote path.",
        ),
        (
            "What is the difference between LOD 300 and LOD 400?",
            "LOD 300 generally means defined assemblies suitable for coordination with approximate quantities; LOD 400 adds fabrication-level detail and typically includes more accurate manufacturing information. Exact definitions should follow your project LOD matrix (AIA/BIMForum or client standard). Higher LOD multiplies Scan-to-BIM and modelling cost.",
        ),
        (
            "How long does Scan-to-BIM take per floor?",
            "Clean architectural/structural floor plates often take days to a couple of weeks; dense MEP as-builts take longer. We estimate from a pilot zone using cloud quality, area, and LOD — not a universal hours-per-floor slogan.",
        ),
        (
            "Is ISO 19650 mandatory in the UK?",
            "On many public-sector and Tier-1 supply-chain projects, ISO 19650-aligned information management is required by appointment documents. Whether the word “mandatory” applies depends on the contract — we deliver to the EIR/BEP you issue. See /locations/bim-services-uk/.",
        ),
        (
            "What BIM software do contractors use?",
            "Common stacks include Revit, Navisworks, Autodesk Construction Cloud, Civil 3D-adjacent workflows for corridors, and IFC exchange. We match the BEP rather than forcing a single vendor religion. See service pages for deliverable patterns.",
        ),
        (
            "What is a BIM Execution Plan?",
            "A BEP explains how information will be managed and delivered on a project: responsibilities, naming, CDE, LOD, and exchange. Appointing parties set requirements; suppliers contribute method statements for their scope. We can draft practical BEP sections for production work.",
        ),
        (
            "How accurate is Scan-to-BIM?",
            "Typical critical-element targets are roughly ±5–15 mm when the registered cloud supports it. Occlusions, reflective surfaces, and sparse density break naive claims. Tolerances are written before modelling.",
        ),
        (
            "Do you offer a free pilot?",
            "Yes. A bounded free pilot validates modelling standards and communication before volume. Start at /contact/#pilot with a sample zone description.",
        ),
    ]
    speakable = {
        "@context": "https://schema.org",
        "@type": "WebPage",
        "url": f"{BASE}/faq/",
        "name": "FAQ — HMX-Global Engineering",
        "speakable": {
            "@type": "SpeakableSpecification",
            "cssSelector": [".faq details p", ".page-hero .lede"],
        },
        "mainEntity": {"@id": f"{BASE}/faq/#faq"},
    }
    page(
        path="/faq/",
        title="FAQ — HMX-Global Engineering",
        description="BIM outsourcing cost, LOD 300 vs 400, Scan-to-BIM accuracy and timing, ISO 19650 in the UK, BEPs, and free pilots.",
        canonical=f"{BASE}/faq/",
        nav_current="/faq/",
        body=f'''<main id="main"><div class="wrap page-hero">
  {crumb_html([("Home","/"),("FAQ","/faq/")])}
  <h1>FAQ</h1>
  <p class="lede">High-intent buyer questions with answers long enough to cite — this page is the canonical FAQPage for the site.</p>
  {faq_html(faqs)}
</div></main>''',
        schemas=[
            breadcrumbs([("Home", f"{BASE}/"), ("FAQ", f"{BASE}/faq/")]),
            faq_schema(faqs, f"{BASE}/faq/"),
            speakable,
        ],
    )

    page(
        path="/services/",
        title="BIM Services — HMX-Global Engineering",
        description="Scan-to-BIM, infrastructure and tunnel BIM, building modelling, and coordination services from HMX-Global.",
        canonical=f"{BASE}/services/",
        nav_current="/services/",
        body=f'''<main id="main"><div class="wrap page-hero">
  {crumb_html([("Home","/"),("Services","/services/")])}
  <h1>Services</h1>
  <p class="lede">Pick a path — Scan-to-BIM, infrastructure, or building coordination.</p>
  <div class="grid cols-2" style="margin-top:24px">
    <div class="panel"><h3><a href="/services/bim/scan-to-bim/">Scan-to-BIM</a></h3><p>Point cloud to as-built BIM with documented tolerances.</p></div>
    <div class="panel"><h3><a href="/infrastructure-tunnel-bim/">Infrastructure &amp; tunnel BIM</a></h3><p>Tunnels, dams, roads, bridges, metro.</p></div>
    <div class="panel"><h3><a href="/services/infrastructure-bim/tunnel-bim/">Tunnel BIM</a></h3><p>Underground corridor packages.</p></div>
    <div class="panel"><h3><a href="/pricing/">Pricing</a></h3><p>Published bands and free pilots.</p></div>
  </div>
</div></main>''',
        schemas=[breadcrumbs([("Home", f"{BASE}/"), ("Services", f"{BASE}/services/")])],
    )


def write_robots_sitemap(urls: list[str]) -> None:
    (ROOT / "robots.txt").write_text(
        f"""User-agent: *
Allow: /

User-agent: bingbot
Crawl-delay: 1

User-agent: GPTBot
Crawl-delay: 3

Sitemap: {BASE}/sitemap.xml
""",
        encoding="utf-8",
    )
    urlset = "\n".join(
        f"""  <url>
    <loc>{u}</loc>
    <lastmod>{TODAY}</lastmod>
  </url>"""
        for u in urls
    )
    (ROOT / "sitemap.xml").write_text(
        f'''<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
{urlset}
</urlset>
''',
        encoding="utf-8",
    )


def collect_urls() -> list[str]:
    urls = []
    for p in ROOT.rglob("index.html"):
        rel = p.parent.relative_to(ROOT).as_posix()
        if rel == ".":
            urls.append(f"{BASE}/")
        else:
            urls.append(f"{BASE}/{rel}/")
    urls.sort()
    return urls


def main() -> None:
    write_assets()
    build_home()
    build_contact()
    build_scan_to_bim()
    build_infra_flagship()
    build_infra_subs()
    build_locations()
    build_pricing()
    build_projects()
    build_about_team()
    build_blog_and_resources()
    build_faq_services()
    urls = collect_urls()
    write_robots_sitemap(urls)
    print(f"Done. {len(urls)} URLs. lastmod={TODAY}")


if __name__ == "__main__":
    main()
