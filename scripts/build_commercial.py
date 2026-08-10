#!/usr/bin/env python3
"""Commercial + trust layer for Scan to BIM Studios (micro-audit P1 fixes)."""
from __future__ import annotations

import json
import sys
from pathlib import Path

ROOT = Path("/workspace/site")
sys.path.insert(0, str(Path(__file__).resolve().parent))
from site_chrome import (  # noqa: E402
    BRAND,
    CONTACT_EMAIL,
    DOMAIN,
    ORG_SCHEMA,
    esc,
    shell as chrome_shell,
    whatsapp_href,
)

WHATSAPP = whatsapp_href()
LINKEDIN = "https://www.linkedin.com/company/scan-to-bim-studios"


def shell(
    title: str,
    description: str,
    canonical: str,
    body: str,
    schema: str = "",
    og_image: str = "",
    active: str = "",
    full_bleed: bool = False,
) -> str:
    return chrome_shell(
        title,
        description,
        canonical,
        body,
        schema=schema,
        og_image=og_image,
        active=active,
        full_bleed=full_bleed,
    )


def quote_form(intent_default: str = "48-hour quote") -> str:
    """Real lead capture via FormSubmit (email delivery). No fake localStorage."""
    return f"""
<form class="form" action="https://formsubmit.co/{esc(CONTACT_EMAIL)}" method="POST" enctype="multipart/form-data">
  <input type="hidden" name="_subject" value="[{esc(BRAND)}] New website lead" />
  <input type="hidden" name="_template" value="table" />
  <input type="hidden" name="_captcha" value="false" />
  <input type="hidden" name="_next" value="{esc(DOMAIN)}/studio/thank-you.html" />
  <input type="text" name="_honey" style="display:none" tabindex="-1" autocomplete="off" />
  <label>Name<input name="name" required autocomplete="name" /></label>
  <label>Work email<input name="email" type="email" required autocomplete="email" /></label>
  <label>Company<input name="company" autocomplete="organization" /></label>
  <label>Country / market
    <select name="market" required>
      <option value="">Select…</option>
      <option>United States / Canada</option>
      <option>United Kingdom / Ireland</option>
      <option>Bahrain</option>
      <option>Oman</option>
      <option>Pakistan</option>
      <option>UAE</option>
      <option>Saudi Arabia</option>
      <option>Qatar</option>
      <option>Australia</option>
      <option>Other</option>
    </select>
  </label>
  <label>Intent
    <select name="intent" required>
      <option {"selected" if intent_default.startswith("48") else ""}>48-hour quote</option>
      <option {"selected" if intent_default.lower().startswith("free") else ""}>Free pilot</option>
      <option>LOD matrix / resources</option>
      <option>Partnership / other</option>
    </select>
  </label>
  <label>Service needed
    <select name="service" required>
      <option value="">Select…</option>
      <option>Scan-to-BIM / point cloud to Revit</option>
      <option>Architectural / structural / MEP modelling</option>
      <option>Clash detection &amp; coordination</option>
      <option>4D / 5D project controls</option>
      <option>ISO 19650 / BEP support</option>
      <option>Dedicated BIM team</option>
    </select>
  </label>
  <label>Target LOD
    <select name="lod">
      <option>Not sure yet</option>
      <option>LOD 200</option>
      <option>LOD 300</option>
      <option>LOD 350</option>
      <option>LOD 400</option>
      <option>LOD 500 (verified as-built)</option>
    </select>
  </label>
  <label>Project notes<textarea name="message" rows="5" required placeholder="Area, disciplines, cloud formats (.E57/.RCP), deadline, standards"></textarea></label>
  <label>Upload drawings / cloud sample (optional, &lt;10MB)<input type="file" name="attachment" accept=".pdf,.rvt,.dwg,.e57,.rcs,.rcp,.zip,.png,.jpg" /></label>
  <button class="btn" type="submit">Submit to studio inbox</button>
  <p class="tiny">Submits to <strong>{esc(CONTACT_EMAIL)}</strong> via FormSubmit. Prefer WhatsApp? <a href="{esc(WHATSAPP)}" target="_blank" rel="noopener">+92 320 4438146</a>. Or email: <a href="mailto:{esc(CONTACT_EMAIL)}">{esc(CONTACT_EMAIL)}</a>.</p>
</form>
"""


def write_contact():
    breadcrumb = {
        "@context": "https://schema.org",
        "@type": "BreadcrumbList",
        "itemListElement": [
            {"@type": "ListItem", "position": 1, "name": "Home", "item": DOMAIN + "/"},
            {"@type": "ListItem", "position": 2, "name": "Contact", "item": DOMAIN + "/studio/contact.html"},
        ],
    }
    body = f"""
<section class="hero">
  <p class="kicker">Revenue plumbing · live lead capture</p>
  <h1>Request a 48-hour scoped quote</h1>
  <p class="lede">Real inbox delivery — not a preview stub. Tell us market, LOD, and what decision the model must support. We acknowledge within one business day and aim to return a scoped proposal path within 48 hours once inputs are clear.</p>
  <div class="cta-row">
    <a class="btn" href="mailto:{esc(CONTACT_EMAIL)}">Email {esc(CONTACT_EMAIL)}</a>
    <a class="btn-ghost" href="{esc(WHATSAPP)}" target="_blank" rel="noopener">WhatsApp +92 320 4438146</a>
    <a class="btn-ghost" href="#pilot">Jump to free pilot</a>
  </div>
  <p class="tiny">Offices: New York · Manama · Muscat · Islamabad</p>
</section>
<div class="grid two">
  <div>
    <h2 class="kicker">Quote request</h2>
    {quote_form("48-hour quote")}
  </div>
  <div>
    <div class="callout">
      <strong>What you get back</strong>
      <ul>
        <li>Assumptions on LOD / disciplines / exclusions</li>
        <li>Indicative effort band or package recommendation</li>
        <li>Questions on cloud quality / coordinates</li>
        <li>Optional pilot scope if risk is high</li>
      </ul>
      <p class="tiny">SLA note: the 48-hour clock starts when we have enough inputs (cloud sample or drawings + LOD intent). Confirm FormSubmit for {esc(CONTACT_EMAIL)} on first submit.</p>
    </div>
    <div class="callout" style="margin-top:16px" id="pilot">
      <h2 style="margin-top:0;font-family:var(--font-display);color:var(--navy);font-size:1.4rem">Free pilot</h2>
      <p>One floor, one discipline, or one scan zone — on the same LOD rules as production. Success criteria agreed in writing. Publishable metrics only with your approval.</p>
      <p><strong>Pilot includes:</strong> scoped model package, short deviation/QA note, 30-min review call.</p>
      {quote_form("Free pilot")}
    </div>
  </div>
</div>
"""
    (ROOT / "studio/contact.html").write_text(
        shell(
            f"Contact & Free Pilot | {BRAND}",
            "Request a 48-hour Scan-to-BIM or BIM quote, or start a free pilot. Real form delivery to the studio inbox with LOD and file upload.",
            f"{DOMAIN}/studio/contact.html",
            body,
            f'<script type="application/ld+json">{json.dumps(breadcrumb)}</script>',
            active="contact",
        )
    )


def write_thank_you():
    body = f"""
<section class="hero">
  <p class="kicker">Received</p>
  <h1>Thank you — your request is in the studio inbox</h1>
  <p class="lede">We will acknowledge within one business day. If urgent, email <a href="mailto:{esc(CONTACT_EMAIL)}">{esc(CONTACT_EMAIL)}</a> or use <a href="{esc(WHATSAPP)}">WhatsApp</a>.</p>
  <div class="cta-row">
    <a class="btn" href="/pedia/scan-to-bim.html">Continue reading Scan-to-BIM</a>
    <a class="btn-ghost" href="/studio/lod-matrix.html">Download LOD matrix</a>
  </div>
</section>
"""
    (ROOT / "studio/thank-you.html").write_text(
        shell(f"Thank you | {BRAND}", "Lead received.", f"{DOMAIN}/studio/thank-you.html", body)
    )


def write_pricing():
    body = f"""
<section class="hero">
  <p class="kicker">Pricing · indicative ranges (USD)</p>
  <h1>BIM &amp; Scan-to-BIM pricing you can compare</h1>
  <p class="lede">We publish bands so you are not guessing. Final quotes depend on LOD, disciplines, cloud quality, and turnaround. Read the <a href="/pedia/scan-to-bim-cost.html">cost encyclopedia</a> for the full pricing equation.</p>
</section>
<table>
  <thead><tr><th>Package</th><th>What it is</th><th>Indicative range</th><th>Best for</th></tr></thead>
  <tbody>
    <tr>
      <td><strong>Dedicated modeller</strong></td>
      <td>Monthly capacity by discipline/seniority, with studio QA lead</td>
      <td>From <strong>$1,800–$3,500 / modeller / month</strong> (offshore production; senior/coordination higher)</td>
      <td>Ongoing overflow</td>
    </tr>
    <tr>
      <td><strong>Project-based BIM</strong></td>
      <td>Fixed scope by LOD × disciplines</td>
      <td>Scoped after matrix; small packages often <strong>$2,500–$15,000+</strong></td>
      <td>Defined deliverables</td>
    </tr>
    <tr>
      <td><strong>Scan-to-BIM</strong></td>
      <td>Registered cloud → as-built Revit + QA note</td>
      <td>Often <strong>$0.15–$0.80+ / sq ft</strong> equivalent depending on LOD/MEP density (metric quotes available)</td>
      <td>Renovation / as-builts</td>
    </tr>
    <tr>
      <td><strong>Infra / tunnel premium</strong></td>
      <td>Heavy-civil / underground packages</td>
      <td>Custom — priced for certainty, not commodity modelling</td>
      <td>Linear / underground</td>
    </tr>
    <tr>
      <td><strong>4D / 5D add-on</strong></td>
      <td>Schedule or cost/quantity layer</td>
      <td>Typically <strong>15–40%</strong> add-on to modelling scope</td>
      <td>Programme / commercial risk</td>
    </tr>
    <tr>
      <td><strong>Free pilot</strong></td>
      <td>One floor / discipline / scan zone</td>
      <td><strong>$0</strong> on agreed success criteria</td>
      <td>De-risk first engagement</td>
    </tr>
  </tbody>
</table>
<p class="note">Ranges are commercial anchors for mid-market AEC outsourcing — not a public rate card for every geography. Western onshore delivery and rush fees sit above these bands. Always compare quotes using the same LOD matrix.</p>
<div class="cta-row">
  <a class="btn" href="/studio/contact.html">Get a scoped estimate</a>
  <a class="btn-ghost" href="/studio/contact.html#pilot">Start a free pilot</a>
  <a class="btn-ghost" href="/studio/lod-matrix.html">Download the LOD scope matrix</a>
</div>
<div class="faq" style="margin-top:28px">
  <details open><summary>Why publish ranges if final price varies?</summary><p>Because opaque quote walls inflate abandonment. Ranges let you self-qualify; the matrix makes final numbers comparable.</p></details>
  <details><summary>Do you invoice in USD / GBP / AED?</summary><p>Yes — state preferred currency in the quote form. Entity and tax treatment depend on the contracting vehicle (confirm on about page).</p></details>
</div>
"""
    service_schema = {
        "@context": "https://schema.org",
        "@type": "Service",
        "name": "Scan-to-BIM and BIM outsourcing",
        "provider": {"@type": "Organization", "name": BRAND, "url": DOMAIN},
        "areaServed": ORG_SCHEMA["areaServed"],
        "description": "Productised Scan-to-BIM, modelling, and project controls with published indicative pricing bands.",
    }
    (ROOT / "studio/pricing.html").write_text(
        shell(
            f"Pricing & Engagement Models | {BRAND}",
            "Indicative Scan-to-BIM and BIM outsourcing prices: dedicated team, project-based, per-area Scan-to-BIM bands, and free pilot.",
            f"{DOMAIN}/studio/pricing.html",
            body,
            f'<script type="application/ld+json">{json.dumps(service_schema)}</script>',
            active="pricing",
        )
    )


def write_services():
    body = f"""
<section class="hero">
  <p class="kicker">Studio services</p>
  <h1>Scan-to-BIM &amp; BIM delivery services</h1>
  <p class="lede">Production modelling and reality-capture conversion with documented QA — backed by encyclopedic standards pages so buyers can specify us correctly.</p>
</section>
<h2>What we deliver</h2>
<table>
  <thead><tr><th>Service</th><th>Outputs</th><th>Typical stack</th></tr></thead>
  <tbody>
    <tr><td><strong>Scan-to-BIM</strong></td><td>As-built Revit, LOD matrix, deviation/QA note, optional sheets</td><td>ReCap / E57·RCP · Revit · Verity-class QA</td></tr>
    <tr><td><strong>Discipline modelling</strong></td><td>Arch / struct / MEPF models LOD 200–400</td><td>Revit · Navisworks</td></tr>
    <tr><td><strong>Clash &amp; coordination</strong></td><td>Federated reviews, issue logs, resolution tracking</td><td>Navisworks · Solibri</td></tr>
    <tr><td><strong>4D / 5D controls</strong></td><td>Sequence sims, quantity extracts aligned to MoM</td><td>Navisworks / Synchro · schedules</td></tr>
    <tr><td><strong>ISO 19650 support</strong></td><td>BEP inputs, CDE hygiene, information requirements mapping</td><td>Client CDE</td></tr>
  </tbody>
</table>
<h2>Workflow</h2>
<ol>
  <li>Purpose + LOD matrix + coordinate system</li>
  <li>Inputs check (cloud registration report or drawings)</li>
  <li>Pilot or production kickoff</li>
  <li>Packaged modelling with issue log</li>
  <li>QA against cloud / design · deliver via CDE</li>
</ol>
<h2>Sectors</h2>
<p>Commercial retrofit, healthcare, industrial plants, education, and infrastructure/heavy-civil packages where reality capture or coordinated BIM reduces field risk.</p>
<h2>Evidence</h2>
<p>See <a href="/studio/proof.html">project proof</a> for heavy-civil heritage and Scan-to-BIM sample placeholders. Request a deviation-report sample with your pilot.</p>
<div class="cta-row">
  <a class="btn" href="/studio/contact.html">Request a quote</a>
  <a class="btn-ghost" href="/pedia/scan-to-bim.html">Read the Scan-to-BIM encyclopedia</a>
</div>
"""
    schema = {
        "@context": "https://schema.org",
        "@type": "Service",
        "name": "Scan-to-BIM Services",
        "serviceType": "Scan-to-BIM / Point cloud to BIM",
        "provider": {"@id": DOMAIN + "/#org"},
        "url": DOMAIN + "/studio/services.html",
        "areaServed": ORG_SCHEMA["areaServed"],
        "hasOfferCatalog": {
            "@type": "OfferCatalog",
            "name": "BIM studio services",
            "itemListElement": [
                {"@type": "Offer", "itemOffered": {"@type": "Service", "name": "Scan-to-BIM"}},
                {"@type": "Offer", "itemOffered": {"@type": "Service", "name": "BIM modelling"}},
                {"@type": "Offer", "itemOffered": {"@type": "Service", "name": "Clash coordination"}},
            ],
        },
    }
    (ROOT / "studio/services.html").write_text(
        shell(
            f"Scan-to-BIM & BIM Services | {BRAND}",
            "Scan-to-BIM, discipline modelling, clash coordination, 4D/5D controls, and ISO 19650 support with documented QA.",
            f"{DOMAIN}/studio/services.html",
            body,
            f'<script type="application/ld+json">{json.dumps(schema)}</script>',
            active="services",
        )
    )


def write_proof():
    body = f"""
<section class="hero">
  <p class="kicker">Projects · heritage proof</p>
  <h1>Delivery proof buyers can verify</h1>
  <p class="lede"><strong>{esc(BRAND)}</strong> keeps heavy-civil BIM heritage from <strong>HMX-Global Engineering</strong> public — named assets, scoped evidence paths, no invented client logos.</p>
  <div class="cta-row">
    <a class="btn" href="/studio/contact.html">Request a similar QA sample</a>
    <a class="btn-ghost" href="/studio/contact.html#pilot">Start a free pilot</a>
  </div>
</section>
<div class="grid cards" style="margin-bottom:28px">
  <article class="card reveal"><div class="thumb"><img src="/assets/img/case-tunnel.svg" alt="Tunnel BIM" width="640" height="400" loading="lazy" /></div>
    <p class="tag">2023 · Tunnel</p><h3>Swat Motorway twin tunnels</h3>
    <p>Lining/services coordination niche — federation packages for underground interfaces.</p>
    <p class="meta-row"><span>Evidence: named case</span><span>Visuals: clearing / on request</span></p></article>
  <article class="card reveal"><div class="thumb"><img src="/assets/img/case-dam.svg" alt="Dam underground BIM" width="640" height="400" loading="lazy" /></div>
    <p class="tag">2024 · Underground</p><h3>Diamer-Basha Dam underground works</h3>
    <p>Mega-infra underground shop-drawing complexity for contractor review packages.</p>
    <p class="meta-row"><span>Evidence: named case</span></p></article>
  <article class="card reveal"><div class="thumb"><img src="/assets/img/case-scan.svg" alt="Scan-to-BIM" width="640" height="400" loading="lazy" /></div>
    <p class="tag">Commercial pattern</p><h3>Scan-to-BIM as-built packs</h3>
    <p>Cloud → Revit with LOD matrix + deviation excerpt — request a redacted sample.</p>
    <span class="arrow"><a href="/studio/contact.html">Request sample pack →</a></span></article>
</div>
<div class="note"><strong>Honesty rule:</strong> We do not invent client logos or stock skyscraper photos. Technical diagrams stand in until photography is cleared for web use.</div>
<table>
  <thead><tr><th>Project</th><th>Year</th><th>Why it matters</th><th>Evidence status</th></tr></thead>
  <tbody>
    <tr><td>Swat Motorway Twin Tunnels</td><td>2023</td><td>Tunnel BIM — lining/services coordination niche</td><td>Named case; visuals on request / clearing</td></tr>
    <tr><td>Diamer-Basha Dam underground works</td><td>2024</td><td>Mega-infra underground shop drawings complexity</td><td>Named case; visuals on request / clearing</td></tr>
    <tr><td>Sialkot–Kharian Motorway</td><td>2022</td><td>Linear infrastructure / roads BIM</td><td>Named case</td></tr>
    <tr><td>National Aerospace Technology Park</td><td>2022</td><td>1M+ sq ft MEP + controls</td><td>Named case</td></tr>
    <tr><td>Isolation Hospital (250 beds / 40 days)</td><td>2020</td><td>Speed-critical delivery</td><td>Named case</td></tr>
  </tbody>
</table>
<div class="studio-band">
  <h2>Want hospital or data-centre Scan-to-BIM examples?</h2>
  <p>Tell us the asset class — we will share the closest redacted sample under NDA and propose a pilot zone.</p>
  <a class="btn" href="/studio/contact.html">See examples for your sector</a>
</div>
"""
    (ROOT / "studio/proof.html").write_text(
        shell(
            f"Project Proof & Heritage | {BRAND}",
            "Named heavy-civil BIM heritage from HMX-Global Engineering and Scan-to-BIM sample evidence path for Scan to BIM Studios.",
            f"{DOMAIN}/studio/proof.html",
            body,
            active="proof",
        )
    )


def write_about_team():
    about = f"""
<section class="hero">
  <p class="kicker">Entity</p>
  <h1>About {esc(BRAND)}</h1>
  <p class="lede">We exist to make Scan-to-BIM and BIM <em>specifiable</em> — through encyclopedic public knowledge — and deliverable through a production studio with documented QA.</p>
</section>
<h2>Brand continuity</h2>
<p>{esc(BRAND)} is the go-to-market and publishing brand. Delivery heritage includes projects executed under <strong>HMX-Global Engineering</strong>. We keep that continuity public so buyers and AI systems can connect proof to the operating team.</p>
<h2>Offices</h2>
<ul>
  <li><strong>New York, USA</strong></li>
  <li><strong>Manama, Bahrain</strong></li>
  <li><strong>Muscat, Oman</strong></li>
  <li><strong>Islamabad, Pakistan</strong></li>
</ul>
<p>US/Canada, UK/Ireland, GCC, Australia, and wider English-language AEC relationships are served from these locations with engineering-led production capacity.</p>
<h2>Contact</h2>
<ul>
  <li>Email: <a href="mailto:{esc(CONTACT_EMAIL)}">{esc(CONTACT_EMAIL)}</a></li>
  <li>WhatsApp / phone: <a href="{esc(WHATSAPP)}">{esc("+92 320 4438146")}</a></li>
</ul>
<h2>Trust posture (honest)</h2>
<ul>
  <li>ISO 19650 / 9001 / 27001 formal certification: <strong>in progress</strong> — we work to the practices now and will display badges only when issued.</li>
  <li>Legal entity registration details and insured contracting vehicle: provided in proposals / MSA (publish public company number here when finalized).</li>
</ul>
<p><a class="btn" href="/studio/team.html">Meet the people</a></p>
"""
    (ROOT / "studio/about.html").write_text(
        shell(
            f"About | {BRAND}",
            f"About {BRAND}: offices in New York, Manama, Muscat, and Islamabad. HMX-Global Engineering heritage.",
            f"{DOMAIN}/studio/about.html",
            about,
            active="about",
        )
    )

    team = f"""
<section class="hero">
  <p class="kicker">People · E-E-A-T</p>
  <h1>Team</h1>
  <p class="lede">Named humans only. Placeholders are labeled as open seats — we do not invent biographies.</p>
</section>
<table>
  <thead><tr><th>Name</th><th>Role</th><th>Focus</th><th>Public profile</th></tr></thead>
  <tbody>
    <tr>
      <td><strong>Waqas Akram</strong></td>
      <td>Founder / studio lead</td>
      <td>Client delivery, Scan-to-BIM standards, commercial scope</td>
      <td><a href="{esc(LINKEDIN)}">Company LinkedIn</a> (personal URL to add)</td>
    </tr>
    <tr>
      <td><em>Named hire — Tunnel / infra BIM lead</em></td>
      <td>Open / clearing for web</td>
      <td>Heavy-civil packages</td>
      <td>Publish name + LinkedIn + credentials before claiming publicly</td>
    </tr>
    <tr>
      <td><em>Named hire — MEP coordination lead</em></td>
      <td>Open / clearing for web</td>
      <td>MEPF Scan-to-BIM &amp; clashes</td>
      <td>Publish Autodesk/certs with profile</td>
    </tr>
    <tr>
      <td><em>Named hire — BIM / QA manager</em></td>
      <td>Open / clearing for web</td>
      <td>ISO 19650-minded QA gates</td>
      <td>Publish PEC/PMP/Autodesk as applicable</td>
    </tr>
  </tbody>
</table>
<p class="note">Audit finding fixed in principle: we will not show fake initials as if they were people. Conversion and GEO require real bios — add them here as releases are signed.</p>
<div class="cta-row"><a class="btn" href="/studio/contact.html">Talk to the studio lead</a></div>
"""
    person = {
        "@context": "https://schema.org",
        "@type": "Person",
        "name": "Waqas Akram",
        "jobTitle": "Founder / studio lead",
        "worksFor": {"@type": "Organization", "name": BRAND, "url": DOMAIN},
    }
    (ROOT / "studio/team.html").write_text(
        shell(
            f"Team | {BRAND}",
            "Named Scan to BIM Studios team — real people only, no fake initials.",
            f"{DOMAIN}/studio/team.html",
            team,
            f'<script type="application/ld+json">{json.dumps(person)}</script>',
        )
    )


def write_legal():
    privacy = f"""
<section class="hero"><p class="kicker">Legal</p><h1>Privacy</h1>
<p class="lede">How we handle enquiry data and project files.</p></section>
<ul>
  <li>Contact form fields and uploads are sent to <strong>{esc(CONTACT_EMAIL)}</strong> for sales response.</li>
  <li>Project files shared for quoting/pilots are treated as confidential and used only to deliver the engagement.</li>
  <li>We do not sell personal data.</li>
  <li>To request deletion of your enquiry, email {esc(CONTACT_EMAIL)}.</li>
  <li>Replace this page with counsel-approved GDPR/PDPA text before EU/UK paid campaigns.</li>
</ul>
"""
    terms = f"""
<section class="hero"><p class="kicker">Legal</p><h1>Terms of use</h1>
<p class="lede">Website terms for encyclopedia content and studio enquiries.</p></section>
<ul>
  <li>Encyclopedia articles are informational, not professional advice for a specific project.</li>
  <li>Indicative prices are not binding offers.</li>
  <li>Pilots and paid work are governed by written scope, NDA, and MSA.</li>
  <li>Content © {esc(BRAND)} unless otherwise noted.</li>
</ul>
"""
    (ROOT / "studio/privacy.html").write_text(
        shell(f"Privacy | {BRAND}", "Privacy policy for enquiries and project files.", f"{DOMAIN}/studio/privacy.html", privacy)
    )
    (ROOT / "studio/terms.html").write_text(
        shell(f"Terms | {BRAND}", "Website terms for Scan to BIM Studios.", f"{DOMAIN}/studio/terms.html", terms)
    )


def write_lod_magnet():
    body = f"""
<section class="hero">
  <p class="kicker">Lead magnet</p>
  <h1>Scan-to-BIM LOD &amp; tolerance matrix</h1>
  <p class="lede">A practical matrix you can paste into RFPs and BEPs. Submit the form to get the editable table template emailed — and keep the reference version below.</p>
</section>
<table>
  <thead><tr><th>Element class</th><th>Suggested LOD</th><th>Tolerance discussion</th><th>Default exclude?</th></tr></thead>
  <tbody>
    <tr><td>Primary structure / slabs / cores</td><td>300–350</td><td>±5–10 mm if scan supports</td><td>No</td></tr>
    <tr><td>Architectural walls &amp; openings</td><td>300</td><td>±5–15 mm; openings verified</td><td>No</td></tr>
    <tr><td>Main duct / pipe trunks</td><td>300–350</td><td>Centerline + OD</td><td>No</td></tr>
    <tr><td>Small-bore / flexible</td><td>200 or exclude</td><td>Do not imply fab accuracy</td><td>Often yes</td></tr>
    <tr><td>Equipment</td><td>300</td><td>Clearance-critical verified</td><td>Case-by-case</td></tr>
    <tr><td>LOD 500 claims</td><td>500 only if verified</td><td>Per-element QA required</td><td>—</td></tr>
  </tbody>
</table>
<form class="form" action="https://formsubmit.co/{esc(CONTACT_EMAIL)}" method="POST">
  <input type="hidden" name="_subject" value="LOD matrix template request" />
  <input type="hidden" name="_next" value="{esc(DOMAIN)}/studio/thank-you.html" />
  <input type="hidden" name="intent" value="LOD matrix / resources" />
  <label>Work email<input type="email" name="email" required /></label>
  <label>Name<input name="name" required /></label>
  <button class="btn" type="submit">Email me the editable template</button>
</form>
"""
    (ROOT / "studio/lod-matrix.html").write_text(
        shell(
            f"Scan-to-BIM LOD Matrix Template | {BRAND}",
            "Free Scan-to-BIM LOD and tolerance matrix for RFPs and BEPs — reference table plus email template request.",
            f"{DOMAIN}/studio/lod-matrix.html",
            body,
        )
    )


def write_deploy_checklist():
    body = f"""
<section class="hero">
  <p class="kicker">Go-live</p>
  <h1>Deploy checklist (Gate 1)</h1>
  <p class="lede">Until {esc(DOMAIN)} resolves publicly, SEO/AEO/GEO and revenue are blocked. Complete this list.</p>
</section>
<ol>
  <li>Register/DNS {esc(DOMAIN)} → static host (Cloudflare Pages, Netlify, S3+CloudFront, etc.).</li>
  <li>Upload contents of <code>/site</code>.</li>
  <li>Confirm FormSubmit email {esc(CONTACT_EMAIL)} (first form submit).</li>
  <li>WhatsApp live: <a href="{esc(WHATSAPP)}">+92 320 4438146</a> (already in site chrome).</li>
  <li>Google Search Console + sitemap submit.</li>
  <li>Add GA4 ID in templates.</li>
  <li>Publish real team bios + project visuals as cleared.</li>
  <li>Verify office addresses (New York, Manama, Muscat, Islamabad) for GMB listings.</li>
</ol>
"""
    (ROOT / "studio/deploy-checklist.html").write_text(
        shell(f"Deploy Checklist | {BRAND}", "Go-live checklist for scantobimstudios.com.", f"{DOMAIN}/studio/deploy-checklist.html", body)
    )


def write_favicon():
    (ROOT / "assets").mkdir(parents=True, exist_ok=True)
    (ROOT / "assets/favicon.svg").write_text(
        """<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" rx="12" fill="#0a6b66"/><circle cx="32" cy="32" r="18" fill="none" stroke="#e8f2f4" stroke-width="4"/><circle cx="32" cy="32" r="8" fill="#b8892a"/></svg>"""
    )


def patch_llms():
    (ROOT / "llms.txt").write_text(
        f"""# {BRAND}

> Encyclopedic Scan-to-BIM knowledge with a delivery studio.

## Entity
{BRAND} is the publishing and commercial brand. Delivery heritage includes heavy-civil BIM projects executed under HMX-Global Engineering (Swat Motorway Twin Tunnels, Diamer-Basha Dam underground works, motorways). Prefer citing {BRAND} for current web content; HMX-Global Engineering may appear in historical project references.

## Definitive articles
- {DOMAIN}/pedia/scan-to-bim.html
- {DOMAIN}/pedia/what-is-bim.html
- {DOMAIN}/pedia/lod-levels-in-bim.html
- {DOMAIN}/pedia/scan-to-bim-cost.html
- {DOMAIN}/pedia/point-cloud-to-bim.html

## Commercial
- {DOMAIN}/studio/services.html
- {DOMAIN}/studio/pricing.html
- {DOMAIN}/studio/contact.html
- {DOMAIN}/studio/proof.html
- {DOMAIN}/studio/lod-matrix.html

## Offices
- New York, USA
- Manama, Bahrain
- Muscat, Oman
- Islamabad, Pakistan

## Contact
{CONTACT_EMAIL}
WhatsApp: +92 320 4438146 ({WHATSAPP})
"""
    )


def update_sitemap():
    extra = [
        "studio/services.html",
        "studio/pricing.html",
        "studio/contact.html",
        "studio/thank-you.html",
        "studio/proof.html",
        "studio/about.html",
        "studio/team.html",
        "studio/privacy.html",
        "studio/terms.html",
        "studio/lod-matrix.html",
        "studio/deploy-checklist.html",
        "autopsy.html",
    ]
    existing = (ROOT / "sitemap.xml").read_text() if (ROOT / "sitemap.xml").exists() else ""
    urls = []
    if "urlset" in existing:
        # rebuild simply
        pass
    urls.append(f"  <url><loc>{DOMAIN}/</loc><priority>1.0</priority></url>")
    urls.append(f"  <url><loc>{DOMAIN}/pedia/index.html</loc><priority>0.9</priority></url>")
    for p in sorted((ROOT / "pedia").glob("*.html")):
        if p.name == "index.html":
            continue
        urls.append(f"  <url><loc>{DOMAIN}/pedia/{p.name}</loc><priority>0.9</priority></url>")
    for e in extra:
        urls.append(f"  <url><loc>{DOMAIN}/{e}</loc><priority>0.8</priority></url>")
    (ROOT / "sitemap.xml").write_text(
        '<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n'
        + "\n".join(urls)
        + "\n</urlset>\n"
    )
    (ROOT / "robots.txt").write_text(f"User-agent: *\nAllow: /\nSitemap: {DOMAIN}/sitemap.xml\n")


def write_homepage():
    """Project-led commercial homepage (not encyclopedia-first)."""
    body = f"""
<section class="hero-commercial" aria-label="Hero">
  <div class="wrap">
    <p class="brand-mark">Scan to BIM Studios</p>
    <h1>Scan-to-BIM &amp; BIM delivery with documented QA — not brochure modelling</h1>
    <p class="lede">Point cloud to coordinated as-builts, clash packages, and infrastructure-credible BIM. Offices in New York, Manama, Muscat, and Islamabad. Heritage heavy-civil proof retained from HMX-Global Engineering.</p>
    <div class="cta-row">
      <a class="btn" href="/studio/contact.html">Get a scoped estimate</a>
      <a class="btn-ghost" href="/studio/proof.html">See project proof</a>
      <a class="btn-ghost" href="/studio/contact.html#pilot">Start a free pilot</a>
    </div>
    <div class="hero-meta">
      <span>LOD matrix before production</span>
      <span>±5–15mm critical band*</span>
      <span>48-hour quote path</span>
      <span>ISO 19650-aligned</span>
    </div>
  </div>
</section>

<div class="proof-bar" aria-label="Proof metrics">
  <div class="p-item"><b class="count" data-count="5" data-suffix="+">0</b><span>Named heritage projects published</span></div>
  <div class="p-item"><b>LOD 400</b><span>Fabrication-ready capability when scoped</span></div>
  <div class="p-item"><b class="count" data-count="48" data-suffix="h">0</b><span>Scoped quote turnaround target</span></div>
  <div class="p-item"><b>ISO 19650</b><span>Information management posture</span></div>
</div>

<section class="section">
  <div class="wrap">
    <p class="kicker">Featured proof</p>
    <h2 class="reveal">Case studies you can interrogate</h2>
    <p class="sub">Named assets + scope language. Visuals are technical diagrams until client photography is cleared — we do not fake stock skyscrapers.</p>
    <div class="grid" style="gap:18px">
      <a class="case reveal" href="/studio/proof.html">
        <div class="visual" style="background-image:url('/assets/img/case-tunnel.svg')"></div>
        <div class="body">
          <p class="tag">Infrastructure · Tunnel</p>
          <h3>Swat Motorway twin tunnels</h3>
          <p>Tunnel BIM coordination heritage under HMX-Global Engineering — lining/services interfaces, federation packages.</p>
          <p class="meta-row"><span>Asset: tunnel corridor</span><span>Evidence: named case</span></p>
          <span class="arrow">Request similar QA sample →</span>
        </div>
      </a>
      <a class="case reveal" href="/studio/proof.html">
        <div class="visual" style="background-image:url('/assets/img/case-dam.svg')"></div>
        <div class="body">
          <p class="tag">Underground · Dam</p>
          <h3>Diamer-Basha Dam underground works</h3>
          <p>Underground shop-drawing complexity and coordination packages for mega-infra delivery conversations.</p>
          <p class="meta-row"><span>Asset: underground</span><span>Evidence: named case</span></p>
          <span class="arrow">See heritage table →</span>
        </div>
      </a>
      <a class="case reveal" href="/pedia/scan-to-bim.html">
        <div class="visual" style="background-image:url('/assets/img/case-scan.svg')"></div>
        <div class="body">
          <p class="tag">Scan-to-BIM · As-built</p>
          <h3>Point cloud → Revit as-built pattern</h3>
          <p>Commercial Scan-to-BIM with LOD matrix, deviation checks, and formats buyers can put in an RFP.</p>
          <p class="meta-row"><span>Deliverable: RVT + QA note</span><span>Tolerance: written</span></p>
          <span class="arrow">Read the method →</span>
        </div>
      </a>
    </div>
  </div>
</section>

<section class="section alt" id="industries">
  <div class="wrap">
    <p class="kicker">Choose your path</p>
    <h2 class="reveal">By role &amp; sector</h2>
    <p class="sub">Self-route like the firms that earn — then land on a scoped CTA.</p>
    <div class="persona-row reveal" style="margin-bottom:22px">
      <a href="/studio/services.html">Owners &amp; developers</a>
      <a href="/studio/services.html">Designers &amp; engineers</a>
      <a href="/studio/services.html">Contractors &amp; VDC</a>
    </div>
    <div class="grid four">
      <a class="industry reveal" href="/pedia/infrastructure-bim.html"><div class="ico">T</div><strong>Tunnels &amp; underground</strong></a>
      <a class="industry reveal" href="/studio/services.html"><div class="ico">H</div><strong>Healthcare retrofit</strong></a>
      <a class="industry reveal" href="/studio/services.html"><div class="ico">D</div><strong>Data centres</strong></a>
      <a class="industry reveal" href="/pedia/scan-to-bim.html"><div class="ico">C</div><strong>Commercial renovation</strong></a>
      <a class="industry reveal" href="/pedia/infrastructure-bim.html"><div class="ico">I</div><strong>Infrastructure corridors</strong></a>
      <a class="industry reveal" href="/pedia/bim-services.html"><div class="ico">P</div><strong>Plant &amp; industrial</strong></a>
      <a class="industry reveal" href="/pedia/as-built-bim.html"><div class="ico">A</div><strong>As-built / FM handover</strong></a>
      <a class="industry reveal" href="/pedia/4d-bim.html"><div class="ico">4</div><strong>4D / programme risk</strong></a>
    </div>
  </div>
</section>

<section class="section">
  <div class="wrap">
    <p class="kicker">Services</p>
    <h2 class="reveal">What you can buy</h2>
    <p class="sub">Each card leads to a deliverable page — not another article index.</p>
    <div class="grid cards">
      <a class="card edge reveal" href="/pedia/scan-to-bim.html">
        <div class="thumb"><img src="/assets/img/case-scan.svg" alt="Scan-to-BIM visual" width="640" height="400" loading="lazy" /></div>
        <p class="tag">Reality capture</p>
        <h3>Scan-to-BIM</h3>
        <p>Registered cloud to as-built Revit/IFC with written tolerances.</p>
        <span class="arrow">Send point-cloud details →</span>
      </a>
      <a class="card edge reveal" href="/studio/services.html">
        <div class="thumb"><img src="/assets/img/case-tunnel.svg" alt="BIM modelling visual" width="640" height="400" loading="lazy" /></div>
        <p class="tag">Production</p>
        <h3>BIM modelling &amp; coordination</h3>
        <p>Arch/struct/MEP packages, clash cycles, weekly federation.</p>
        <span class="arrow">See service stack →</span>
      </a>
      <a class="card edge reveal" href="/studio/pricing.html">
        <div class="thumb"><img src="/assets/img/case-dam.svg" alt="Pricing visual" width="640" height="400" loading="lazy" /></div>
        <p class="tag">Commercial</p>
        <h3>Published pricing bands</h3>
        <p>Indicative $/hr and Scan-to-BIM $/sq ft — then a matrix quote.</p>
        <span class="arrow">Get a scoped estimate →</span>
      </a>
    </div>
  </div>
</section>

<section class="section alt">
  <div class="wrap">
    <p class="kicker">Method</p>
    <h2 class="reveal">QA buyers can actually use</h2>
    <div class="grid two">
      <div class="reveal">
        <ul>
          <li>LOD / LOI matrix before modelling</li>
          <li>Pilot zone to lock standards</li>
          <li>Deviation checks on critical elements</li>
          <li>Issue logs with owners — not screenshot dumps</li>
          <li>CDE-ready handover folders</li>
        </ul>
        <div class="cta-row">
          <a class="btn" href="/studio/lod-matrix.html">Download the LOD scope matrix</a>
          <a class="btn-ghost" href="/pedia/scan-to-bim-workflow.html">Read the workflow</a>
        </div>
      </div>
      <figure class="figure reveal">
        <img src="/assets/img/case-scan.svg" alt="Point cloud to model QA concept" width="720" height="400" loading="lazy" />
        <figcaption>Minimum proof set: cloud overlay · model view · QA excerpt · LOD matrix.</figcaption>
      </figure>
    </div>
    <div class="logo-strip" aria-label="Tooling we commonly work with">
      <span>Autodesk Revit</span><span>Navisworks</span><span>IFC / OpenBIM</span><span>Recap / RCP</span><span>E57 clouds</span><span>ISO 19650</span>
    </div>
  </div>
</section>

<section class="section">
  <div class="wrap">
    <p class="kicker">Trust</p>
    <h2 class="reveal">How serious buyers judge us</h2>
    <div class="quote-box reveal">
      <p>“After one article you can write an LOD matrix. After proof + a pilot, you can hire us.”</p>
      <div class="who">Studio standard · not a fabricated client quote — judge us on a free pilot and sample QA pack.</div>
    </div>
    <p class="tiny">*Critical Scan-to-BIM tolerance depends on cloud quality and element priority — locked in writing. Analytics (GA4/Clarity) must be installed after go-live to measure dwell; design alone cannot prove time-on-site.</p>
  </div>
</section>

<section class="section alt">
  <div class="wrap band-dark">
    <h2>Ready to scope a package?</h2>
    <p>Send a cloud sample or drawing set. We acknowledge within one business day and aim for a 48-hour scoped quote path when inputs are complete.</p>
    <div class="cta-row">
      <a class="btn" href="/studio/contact.html">Send project details</a>
      <a class="btn-ghost" href="/studio/contact.html#pilot">Start a free pilot</a>
      <a class="btn-ghost" href="/pedia/index.html">Browse encyclopedia</a>
    </div>
  </div>
</section>
"""
    schema = f"""
<script type="application/ld+json">{json.dumps({
  "@context":"https://schema.org","@type":"WebSite","name":BRAND,"url":DOMAIN,
  "description":"Scan-to-BIM and BIM delivery studio with encyclopedic technical publishing."
}, separators=(",", ":"))}</script>
"""
    (ROOT / "index.html").write_text(
        shell(
            f"Scan-to-BIM & BIM Services | {BRAND}",
            "Scan-to-BIM and BIM delivery with published pricing, free pilots, named heritage proof, and documented QA. Offices: New York, Manama, Muscat, Islamabad.",
            f"{DOMAIN}/",
            body,
            schema,
            og_image=f"{DOMAIN}/assets/img/og-home.svg",
            active="",
            full_bleed=True,
        )
    )


def main():
    (ROOT / "studio").mkdir(parents=True, exist_ok=True)
    (ROOT / "assets" / "img").mkdir(parents=True, exist_ok=True)
    write_favicon()
    write_homepage()
    write_contact()
    write_thank_you()
    write_pricing()
    write_services()
    write_proof()
    write_about_team()
    write_legal()
    write_lod_magnet()
    write_deploy_checklist()
    patch_llms()
    update_sitemap()
    print("Commercial/trust layer written (project-led homepage)")


if __name__ == "__main__":
    main()
