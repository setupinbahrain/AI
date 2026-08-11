#!/usr/bin/env python3
"""Shared commercial chrome for Scan to BIM Studios (nav, footer, fonts, float CTA)."""
from __future__ import annotations

import html
import json
from typing import Optional

BRAND = "Scan to BIM Studios"
DOMAIN = "https://scantobimstudios.com"
CONTACT_EMAIL = "info@scantobimstudios.com"
WHATSAPP_NUMBER = "923204438146"  # +92 320 4438146
WHATSAPP_DISPLAY = "+92 320 4438146"
LINKEDIN = "https://www.linkedin.com/company/scan-to-bim-studios"

LOCATIONS = [
    {"city": "New York", "region": "NY", "country": "US", "label": "New York, USA"},
    {"city": "Manama", "region": "", "country": "BH", "label": "Manama, Bahrain"},
    {"city": "Muscat", "region": "", "country": "OM", "label": "Muscat, Oman"},
    {"city": "Islamabad", "region": "", "country": "PK", "label": "Islamabad, Pakistan"},
]

def _addr(loc: dict) -> dict:
    a = {
        "@type": "PostalAddress",
        "addressLocality": loc["city"],
        "addressCountry": loc["country"],
    }
    if loc.get("region"):
        a["addressRegion"] = loc["region"]
    return a


ORG_SCHEMA = {
    "@context": "https://schema.org",
    "@type": ["Organization", "ProfessionalService"],
    "name": BRAND,
    "url": DOMAIN,
    "email": CONTACT_EMAIL,
    "telephone": "+923204438146",
    "description": (
        "Scan to BIM Studios delivers Scan-to-BIM, BIM modelling, and coordination "
        "with encyclopedic technical publishing. Offices in New York, Manama, Muscat, "
        "and Islamabad. Heritage heavy-civil BIM includes work executed under "
        "HMX-Global Engineering."
    ),
    "areaServed": [
        "United States",
        "Bahrain",
        "Oman",
        "Pakistan",
        "United Kingdom",
        "United Arab Emirates",
        "Saudi Arabia",
        "Qatar",
        "Australia",
        "Canada",
    ],
    "address": [_addr(loc) for loc in LOCATIONS],
    "location": [
        {
            "@type": "Place",
            "name": f"{BRAND} — {loc['label']}",
            "address": _addr(loc),
        }
        for loc in LOCATIONS
    ],
    "knowsAbout": [
        "Scan-to-BIM",
        "Point cloud to Revit",
        "BIM coordination",
        "ISO 19650",
        "4D BIM",
        "5D BIM",
        "Infrastructure BIM",
    ],
    "sameAs": [LINKEDIN],
    "contactPoint": [
        {
            "@type": "ContactPoint",
            "contactType": "sales",
            "email": CONTACT_EMAIL,
            "telephone": "+923204438146",
            "availableLanguage": ["English"],
            "areaServed": "Worldwide",
        }
    ],
}


def esc(s: str) -> str:
    return html.escape(s, quote=True)


def whatsapp_href() -> str:
    return f"https://wa.me/{WHATSAPP_NUMBER}"


def locations_line() -> str:
    return " · ".join(loc["label"] for loc in LOCATIONS)


def nav_html(active: str = "") -> str:
    def ac(key: str) -> str:
        return ' aria-current="page"' if active == key else ""

    return f"""
  <button class="navtoggle" type="button" aria-label="Open menu" aria-expanded="false"><span></span><span></span><span></span></button>
  <nav class="nav" aria-label="Primary">
    <div class="has-dropdown">
      <a href="/studio/services.html"{ac("services")}>Services <span class="chev" aria-hidden="true"></span></a>
      <ul class="dropdown" role="list">
        <li><a href="/studio/services.html">All services</a></li>
        <li><a href="/pedia/scan-to-bim.html">Scan-to-BIM</a></li>
        <li><a href="/pedia/point-cloud-to-bim.html">Point cloud to BIM</a></li>
        <li><a href="/pedia/bim-services.html">BIM modelling</a></li>
        <li><a href="/pedia/infrastructure-bim.html">Infrastructure BIM</a></li>
        <li><a href="/pedia/4d-bim.html">4D / 5D controls</a></li>
        <li><a href="/pedia/iso-19650.html">ISO 19650</a></li>
      </ul>
    </div>
    <a href="/studio/proof.html"{ac("proof")}>Projects</a>
    <div class="has-dropdown">
      <a href="/#industries">Industries <span class="chev" aria-hidden="true"></span></a>
      <ul class="dropdown" role="list">
        <li><a href="/#industries">Tunnels &amp; underground</a></li>
        <li><a href="/#industries">Healthcare &amp; labs</a></li>
        <li><a href="/#industries">Data centres</a></li>
        <li><a href="/#industries">Commercial renovation</a></li>
        <li><a href="/pedia/infrastructure-bim.html">Infrastructure</a></li>
      </ul>
    </div>
    <a href="/studio/pricing.html"{ac("pricing")}>Pricing</a>
    <div class="has-dropdown">
      <a href="/pedia/index.html"{ac("resources")}>Resources <span class="chev" aria-hidden="true"></span></a>
      <ul class="dropdown" role="list">
        <li><a href="/pedia/index.html">Encyclopedia</a></li>
        <li><a href="/pedia/scan-to-bim.html">Scan-to-BIM guide</a></li>
        <li><a href="/studio/lod-matrix.html">LOD matrix</a></li>
        <li><a href="/pedia/scan-to-bim-cost.html">Cost guide</a></li>
      </ul>
    </div>
    <a href="/studio/about.html"{ac("about")}>About</a>
    <a class="btn nav-cta" href="/studio/contact.html"{ac("contact")}>Get a quote</a>
  </nav>"""


def footer_html() -> str:
    return f"""
<footer class="site-foot">
  <div class="wrap foot-grid">
    <div>
      <h2>{esc(BRAND)}</h2>
      <p>Scan-to-BIM and BIM delivery studio with encyclopedic technical publishing. Heritage heavy-civil BIM includes work under HMX-Global Engineering.</p>
      <p class="foot-contact">
        <a href="mailto:{esc(CONTACT_EMAIL)}">{esc(CONTACT_EMAIL)}</a><br />
        <a href="{esc(whatsapp_href())}">WhatsApp {esc(WHATSAPP_DISPLAY)}</a> ·
        <a href="tel:+923204438146">{esc(WHATSAPP_DISPLAY)}</a><br />
        <a href="{esc(LINKEDIN)}">LinkedIn</a>
      </p>
      <p class="tiny"><strong>Offices:</strong> New York · Manama · Muscat · Islamabad</p>
    </div>
    <div>
      <h3>Services</h3>
      <ul>
        <li><a href="/studio/services.html">All services</a></li>
        <li><a href="/pedia/scan-to-bim.html">Scan-to-BIM</a></li>
        <li><a href="/studio/pricing.html">Pricing</a></li>
        <li><a href="/studio/contact.html#pilot">Free pilot</a></li>
      </ul>
    </div>
    <div>
      <h3>Proof &amp; company</h3>
      <ul>
        <li><a href="/studio/proof.html">Projects / heritage</a></li>
        <li><a href="/studio/about.html">About</a></li>
        <li><a href="/studio/team.html">Team</a></li>
        <li><a href="/studio/deploy-checklist.html">Deploy checklist</a></li>
      </ul>
    </div>
    <div>
      <h3>Resources</h3>
      <ul>
        <li><a href="/pedia/index.html">Encyclopedia</a></li>
        <li><a href="/studio/lod-matrix.html">LOD matrix</a></li>
        <li><a href="/studio/privacy.html">Privacy</a></li>
        <li><a href="/studio/terms.html">Terms</a></li>
        <li><a href="/llms.txt">llms.txt</a></li>
      </ul>
    </div>
  </div>
  <div class="wrap foot-legal">
    <span>© {esc(BRAND)}</span>
    <span>Confirm FormSubmit inbox ({esc(CONTACT_EMAIL)}) before paid ads.</span>
  </div>
</footer>
<aside class="float-cta" aria-label="Quick actions">
  <a class="fq" href="/studio/contact.html">Get a quote</a>
  <a class="fe" href="mailto:{esc(CONTACT_EMAIL)}">Email</a>
  <a class="fw" href="{esc(whatsapp_href())}" target="_blank" rel="noopener" aria-label="WhatsApp {esc(WHATSAPP_DISPLAY)}">WA</a>
</aside>
"""


def shell(
    title: str,
    description: str,
    canonical: str,
    body: str,
    *,
    schema: str = "",
    og_image: str = "",
    active: str = "",
    full_bleed: bool = False,
    cta_label: Optional[str] = None,
) -> str:
    desc = description[:155].rstrip() + ("…" if len(description) > 155 else "")
    og_img = (
        f'<meta property="og:image" content="{esc(og_image)}" />'
        if og_image
        else f'<meta property="og:image" content="{DOMAIN}/assets/img/og-home.svg" />'
    )
    org = f'<script type="application/ld+json">{json.dumps(ORG_SCHEMA, separators=(",", ":"))}</script>'
    main_class = "main-bleed" if full_bleed else "wrap"
    # Optional page-intent CTA hint in float (kept generic; pages override body CTAs)
    _ = cta_label
    return f"""<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>{esc(title)}</title>
<meta name="description" content="{esc(desc)}" />
<link rel="canonical" href="{esc(canonical)}" />
<meta property="og:locale" content="en_US" />
<meta property="og:title" content="{esc(title)}" />
<meta property="og:description" content="{esc(desc)}" />
<meta property="og:type" content="website" />
<meta property="og:url" content="{esc(canonical)}" />
<meta property="og:site_name" content="{esc(BRAND)}" />
{og_img}
<link rel="icon" href="/assets/favicon.svg" type="image/svg+xml" />
<link rel="preload" href="/assets/css/pedia.css" as="style" />
<link rel="preload" as="image" href="/assets/img/hero-scan-bim.svg" />
<link rel="preconnect" href="https://fonts.googleapis.com" />
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
<link href="https://fonts.googleapis.com/css2?family=Fraunces:opsz,wght@9..144,600;9..144,700&family=Hanken+Grotesk:wght@400;500;600;700;800&display=swap" rel="stylesheet" />
<link rel="stylesheet" href="/assets/css/pedia.css" />
{org}
{schema}
<!-- Install GA4 after go-live: replace G-XXXXXXXX
<script async src="https://www.googletagmanager.com/gtag/js?id=G-XXXXXXXX"></script>
-->
</head>
<body>
<div class="reading-progress" aria-hidden="true"></div>
<a class="skip" href="#main">Skip to content</a>
<header class="top"><div class="wrap bar">
  <a class="logo" href="/">Scan <span>to BIM</span> Studios</a>
  {nav_html(active)}
</div></header>
<main id="main" class="{main_class}">
{body}
</main>
{footer_html()}
<script src="/assets/js/pedia.js" defer></script>
</body>
</html>
"""
