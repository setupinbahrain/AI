#!/usr/bin/env python3
"""
Scan to BIM Studios — Encyclopedic site builder
Quality > thin page count. Each article is written to be the best technical
answer on the topic (practitioner depth + buyer clarity + conversion).
"""
from __future__ import annotations

import html
import json
import re
from pathlib import Path

ROOT = Path("/workspace/site")
BRAND = "Scan to BIM Studios"
DOMAIN = "https://scantobimstudios.com"

import sys
sys.path.insert(0, str(Path(__file__).resolve().parent))
from pedia_expansions import EXPANSIONS  # noqa: E402


def esc(s: str) -> str:
    return html.escape(s, quote=True)


def slugify(title: str) -> str:
    return re.sub(r"-+", "-", re.sub(r"[^a-z0-9]+", "-", title.lower())).strip("-")


NAV = [
    ("/pedia/scan-to-bim.html", "Scan-to-BIM"),
    ("/pedia/what-is-bim.html", "What is BIM"),
    ("/pedia/index.html", "Encyclopedia"),
    ("/studio/services.html", "Studio"),
    ("/studio/contact.html", "Get a quote"),
]


def shell(title: str, description: str, canonical: str, body: str, schema: str = "") -> str:
    nav_parts = []
    for href, label in NAV:
        if href.endswith("contact.html"):
            nav_parts.append(f'<a class="btn" href="{href}">{esc(label)}</a>')
        else:
            nav_parts.append(f'<a href="{href}">{esc(label)}</a>')
    nav = "".join(nav_parts)

    return f"""<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>{esc(title)}</title>
<meta name="description" content="{esc(description)}" />
<link rel="canonical" href="{esc(canonical)}" />
<meta property="og:title" content="{esc(title)}" />
<meta property="og:description" content="{esc(description)}" />
<link rel="preconnect" href="https://fonts.googleapis.com" />
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
<link href="https://fonts.googleapis.com/css2?family=Literata:opsz,wght@7..72,550;7..72,650;7..72,700&family=Sora:wght@400;500;600;700&display=swap" rel="stylesheet" />
<link rel="stylesheet" href="/assets/css/pedia.css" />
{schema}
</head>
<body>
<a class="skip" href="#main">Skip to content</a>
<header class="top"><div class="wrap bar">
  <a class="logo" href="/">Scan <span>to BIM</span> Studios</a>
  <nav class="nav">{nav}</nav>
</div></header>
<main id="main" class="wrap">
{body}
</main>
<footer class="site-foot"><div class="wrap foot-grid">
  <div>
    <h2>{esc(BRAND)}</h2>
    <p>An encyclopedic knowledge base for Scan-to-BIM and BIM — deep enough to teach practitioners, clear enough to earn buyer trust — with a delivery studio behind it.</p>
  </div>
  <div>
    <ul>
      <li><a href="/pedia/scan-to-bim.html">Scan-to-BIM encyclopedia</a></li>
      <li><a href="/pedia/what-is-bim.html">What is BIM</a></li>
      <li><a href="/pedia/lod-levels-in-bim.html">LOD levels</a></li>
      <li><a href="/pedia/index.html">All articles</a></li>
    </ul>
  </div>
  <div>
    <ul>
      <li><a href="/studio/services.html">Studio services</a></li>
      <li><a href="/studio/pricing.html">Pricing &amp; pilots</a></li>
      <li><a href="/studio/contact.html">Request a quote</a></li>
      <li><a href="/llms.txt">llms.txt</a></li>
    </ul>
  </div>
</div></footer>
<script src="/assets/js/pedia.js"></script>
</body>
</html>
"""


def studio_cta(topic: str) -> str:
    return f"""
<div class="studio-band">
  <h2>Need this delivered — not just explained?</h2>
  <p>{esc(BRAND)} is both an encyclopedia and a delivery studio. If you came here to understand <strong>{esc(topic)}</strong> and now need a model, a pilot, or a scoped quote, talk to the same people who write for depth.</p>
  <div class="cta-row">
    <a class="btn" href="/studio/contact.html">Get a 48-hour quote</a>
    <a class="btn-ghost" href="/studio/contact.html#pilot">Start a free pilot</a>
    <a class="btn-ghost" href="/studio/pricing.html">See engagement models</a>
  </div>
</div>
"""


def article_page(
    *,
    slug: str,
    h1: str,
    kicker: str,
    description: str,
    answer: str,
    sections: list[tuple[str, str]],
    related: list[tuple[str, str]],
    faqs: list[tuple[str, str]],
) -> str:
    toc = "".join(
        f'<li><a href="#{slugify(h)}">{esc(h)}</a></li>' for h, _ in sections
    )
    body_secs = []
    for h, content in sections:
        body_secs.append(f'<h2 id="{slugify(h)}">{esc(h)}</h2>\n{content}')
    faq_html = '<div class="faq">' + "".join(
        f"<details><summary>{esc(q)}</summary><p>{a}</p></details>" for q, a in faqs
    ) + "</div>"
    rel = "".join(f'<li><a href="{href}">{esc(label)}</a></li>' for href, label in related)

    faq_schema = {
        "@context": "https://schema.org",
        "@type": "FAQPage",
        "mainEntity": [
            {"@type": "Question", "name": q, "acceptedAnswer": {"@type": "Answer", "text": re.sub("<[^>]+>", "", a)}}
            for q, a in faqs
        ],
    }
    article_schema = {
        "@context": "https://schema.org",
        "@type": "Article",
        "headline": h1,
        "description": description,
        "author": {"@type": "Organization", "name": BRAND},
        "publisher": {"@type": "Organization", "name": BRAND, "url": DOMAIN},
        "mainEntityOfPage": f"{DOMAIN}/pedia/{slug}.html",
    }
    schema = (
        f'<script type="application/ld+json">{json.dumps(faq_schema)}</script>\n'
        f'<script type="application/ld+json">{json.dumps(article_schema)}</script>'
    )

    body = f"""
<p class="crumbs"><a href="/">Home</a> · <a href="/pedia/index.html">Encyclopedia</a> · {esc(h1)}</p>
<div class="grid layout article">
  <article>
    <p class="kicker">{esc(kicker)}</p>
    <h1>{esc(h1)}</h1>
    <p class="meta">Definitive guide by {esc(BRAND)}. Written for practitioners first — buyers second.</p>
    <p class="answer">{answer}</p>
    {''.join(body_secs)}
    <h2 id="faqs">Frequently asked questions</h2>
    {faq_html}
    {studio_cta(h1)}
  </article>
  <aside class="side">
    <h2>On this page</h2>
    <ul class="toc">{toc}<li><a href="#faqs">FAQs</a></li></ul>
    <h2 style="margin-top:18px">Related reading</h2>
    <ul class="related">{rel}</ul>
    <p style="margin-top:16px"><a class="btn" href="/studio/contact.html">Ask the studio</a></p>
  </aside>
</div>
"""
    return shell(
        title=f"{h1} | {BRAND}",
        description=description[:158],
        canonical=f"{DOMAIN}/pedia/{slug}.html",
        body=body,
        schema=schema,
    )


# ---------------------------------------------------------------------------
# Encyclopedic articles (practitioner depth)
# ---------------------------------------------------------------------------

ARTICLES: list[dict] = []


def add(**kwargs):
    ARTICLES.append(kwargs)


add(
    slug="scan-to-bim",
    h1="Scan-to-BIM",
    kicker="Cornerstone encyclopedia · reality capture → buildable model",
    description="The definitive Scan-to-BIM guide: workflow, point clouds, Revit modelling, LOD, accuracy, QA, cost drivers, software, and common failures — by Scan to BIM Studios.",
    answer="Scan-to-BIM is the disciplined process of converting reality-capture data — usually terrestrial laser scans or dense photogrammetry — into an accurate, purpose-built Building Information Model. It is not “drawing over a cloud.” It is registration, classification of what matters, modelling to an agreed Level of Development and tolerance, and documented QA against the source cloud so renovation, retrofit, and facility teams can trust the geometry.",
    related=[
        ("/pedia/point-cloud-to-bim.html", "Point cloud to BIM"),
        ("/pedia/scan-to-bim-workflow.html", "Scan-to-BIM workflow"),
        ("/pedia/lod-levels-in-bim.html", "LOD levels in BIM"),
        ("/pedia/scan-to-bim-cost.html", "Scan-to-BIM cost"),
        ("/pedia/scan-to-bim-revit.html", "Scan-to-BIM in Revit"),
        ("/pedia/as-built-bim.html", "As-built BIM"),
    ],
    faqs=[
        (
            "What is Scan-to-BIM?",
            "Scan-to-BIM converts registered point-cloud data of an existing asset into an as-built BIM (often Revit), modelled to agreed LOD and tolerance, with QA against the cloud.",
        ),
        (
            "How accurate is Scan-to-BIM?",
            "Accuracy is a contract, not a slogan. Typical building Scan-to-BIM targets ±5–15 mm for architectural/structural scope when scan density and registration quality support it; MEP may use different tolerances by system.",
        ),
        (
            "How long does Scan-to-BIM take?",
            "A typical floor can take days, not weeks, once a clean registered cloud and LOD matrix exist. Area, clutter, MEP density, and LOD drive duration.",
        ),
        (
            "How much does Scan-to-BIM cost?",
            "Pricing is usually per area band × LOD × discipline coverage. See our <a href='/pedia/scan-to-bim-cost.html'>Scan-to-BIM cost</a> guide, then request a scoped quote.",
        ),
    ],
    sections=[
        (
            "What Scan-to-BIM actually produces",
            """
<p>A finished Scan-to-BIM package usually contains:</p>
<ul>
  <li>A federated or discipline-split <strong>as-built BIM</strong> (commonly Autodesk Revit), aligned to a defined coordinate system.</li>
  <li>An <strong>LOD matrix</strong> — what was modelled to what depth (walls vs secondary steel vs small-bore pipe).</li>
  <li>A <strong>deviation / QA report</strong> sampling critical elements against the point cloud.</li>
  <li>Optional sheets, schedules, or Navisworks/coordination views for clash-aware handover.</li>
</ul>
<p>If a vendor delivers “pretty geometry” with no LOD rules and no cloud comparison, you bought visualisation — not Scan-to-BIM.</p>
""",
        ),
        (
            "When you need Scan-to-BIM (and when you do not)",
            """
<p><strong>You need it when</strong> the existing condition is unreliable: missing drawings, renovations stacked over decades, heritage fabric, occupied hospitals/airports, industrial plants, or any retrofit where a wrong dimension becomes a field conflict.</p>
<p><strong>You do not need full Scan-to-BIM when</strong> a simple 2D as-built, a mesh for visualisation only, or selective verification of a few grids would answer the decision. Over-modelling burns budget and creates false confidence.</p>
<p class="note">Practitioner rule: model only what a decision requires. Everything else can stay as clipped cloud references inside the authoring tool.</p>
""",
        ),
        (
            "End-to-end workflow",
            """
<figure class="figure">
<svg viewBox="0 0 760 160" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="Scan-to-BIM workflow">
  <rect x="8" y="40" width="130" height="70" rx="10" fill="#e5f2f1" stroke="#0a6b66"/>
  <text x="73" y="80" text-anchor="middle" font-size="14" fill="#0e2436">1 Capture</text>
  <path d="M145 75 H175" stroke="#143a5c" stroke-width="2" marker-end="url(#a)"/>
  <rect x="180" y="40" width="130" height="70" rx="10" fill="#e5f2f1" stroke="#0a6b66"/>
  <text x="245" y="80" text-anchor="middle" font-size="14" fill="#0e2436">2 Register</text>
  <path d="M317 75 H347" stroke="#143a5c" stroke-width="2"/>
  <rect x="352" y="40" width="130" height="70" rx="10" fill="#e5f2f1" stroke="#0a6b66"/>
  <text x="417" y="80" text-anchor="middle" font-size="14" fill="#0e2436">3 Specify</text>
  <path d="M489 75 H519" stroke="#143a5c" stroke-width="2"/>
  <rect x="524" y="40" width="100" height="70" rx="10" fill="#e5f2f1" stroke="#0a6b66"/>
  <text x="574" y="80" text-anchor="middle" font-size="14" fill="#0e2436">4 Model</text>
  <path d="M631 75 H661" stroke="#143a5c" stroke-width="2"/>
  <rect x="666" y="40" width="84" height="70" rx="10" fill="#143a5c"/>
  <text x="708" y="80" text-anchor="middle" font-size="14" fill="#fff">5 QA</text>
</svg>
<figcaption>Capture → register → specify (LOD/tolerance) → model → QA against cloud. Skipping specify is the most expensive mistake.</figcaption>
</figure>
<ol>
  <li><strong>Capture</strong> — terrestrial laser scan, mobile mapping, or controlled photogrammetry. Density must match the smallest feature you intend to model.</li>
  <li><strong>Register</strong> — unify setups into one cloud with survey control. Bad registration makes every later millimetre meaningless.</li>
  <li><strong>Specify</strong> — write purpose, coordinate system, LOD by element, tolerances, inclusions/exclusions, and deliverable formats into a mini-BEP.</li>
  <li><strong>Model</strong> — author intelligent BIM objects (not generic meshes) in the agreed tool, typically Revit for buildings.</li>
  <li><strong>QA &amp; deliver</strong> — section the cloud, measure deviations, fix systemic errors, package model + report.</li>
</ol>
<p>See the expanded step guide: <a href="/pedia/scan-to-bim-workflow.html">Scan-to-BIM workflow</a>.</p>
""",
        ),
        (
            "Point clouds, density, and what “resolution” really means",
            """
<p>A point cloud is a measured set of XYZ points (often with intensity/RGB). <strong>Point spacing</strong> on critical surfaces should be fine enough that the modeller can resolve the feature: a 20 mm pipe needs denser data than a concrete core wall.</p>
<ul>
  <li><strong>Occlusion</strong> — furniture, ceilings, insulation: if the beam never saw it, the model will guess. Plan recapture or classify as “not verified.”</li>
  <li><strong>Noise &amp; reflectivity</strong> — glass, polished metal, and wet surfaces create ghosts. Experienced teams clean before modelling.</li>
  <li><strong>Colourised clouds</strong> help interpretation but do not replace geometric QA.</li>
</ul>
""",
        ),
        (
            "LOD and tolerance — the contract that prevents disputes",
            """
<p>LOD (Level of Development / Detail, depending on regional language) defines geometric and informational reliability. Tolerance defines acceptable deviation from the cloud.</p>
<table>
  <thead><tr><th>Scope example</th><th>Typical LOD intent</th><th>Typical tolerance discussion</th></tr></thead>
  <tbody>
    <tr><td>Primary structure, slabs, cores</td><td>LOD 300–350</td><td>Often ±5–10 mm if scan supports it</td></tr>
    <tr><td>Architectural walls, openings</td><td>LOD 300</td><td>±5–15 mm; openings verified</td></tr>
    <tr><td>Main MEP trunks / racks</td><td>LOD 300–350</td><td>Centerline + OD; fittings per matrix</td></tr>
    <tr><td>Small-bore / flexible systems</td><td>Often excluded or LOD 200</td><td>Do not imply fabrication accuracy</td></tr>
    <tr><td>Record / FM model</td><td>LOD 500 where verified</td><td>Only for elements actually checked</td></tr>
  </tbody>
</table>
<p>Deep dive: <a href="/pedia/lod-levels-in-bim.html">LOD levels in BIM</a>.</p>
""",
        ),
        (
            "Software stack practitioners actually use",
            """
<p>There is no single “Scan-to-BIM button.” Common stacks:</p>
<ul>
  <li><strong>Capture / register:</strong> Faro, Leica, Trimble ecosystems; Recap Pro; Cyclone; Register 360; open formats (E57, RCS/RCP).</li>
  <li><strong>Authoring:</strong> Autodesk Revit remains the default for building Scan-to-BIM; Civil 3D / InfraWorks patterns differ for corridors.</li>
  <li><strong>Assist tools:</strong> EdgeWise, Undet, Verity (QA), ClearEdge, various Revit point-cloud workflows and plugins.</li>
  <li><strong>Coordination:</strong> Navisworks Manage, Solibri for rule-based checks after modelling.</li>
</ul>
<p>More: <a href="/pedia/scan-to-bim-revit.html">Scan-to-BIM in Revit</a> and <a href="/pedia/bim-software.html">BIM software</a>.</p>
""",
        ),
        (
            "QA methods that separate professionals from factories",
            """
<ul>
  <li><strong>Section overlays</strong> — cut cloud and model together at grids and congested zones.</li>
  <li><strong>Heatmap / automated deviation</strong> — tools like Verity or comparable workflows flag outliers.</li>
  <li><strong>Spot measurements</strong> — tape/total-station checks on critical openings and embeds.</li>
  <li><strong>Exclusion logs</strong> — explicitly list what was not modelled (hidden faces, below-ceiling soft systems).</li>
</ul>
<p>Publish the QA method in the proposal. Buyers who skip this question get unfalsifiable models.</p>
""",
        ),
        (
            "Cost drivers (so quotes become comparable)",
            """
<p>Price moves with <strong>area</strong>, <strong>LOD</strong>, <strong>discipline count</strong>, <strong>MEP density</strong>, <strong>cloud cleanliness</strong>, <strong>site access for recapture</strong>, and <strong>turnaround</strong>. A cheap per-sq-ft number without an LOD matrix is not comparable to a rigorous one.</p>
<p>Full breakdown: <a href="/pedia/scan-to-bim-cost.html">How Scan-to-BIM pricing works</a>.</p>
""",
        ),
        (
            "Common failures (learn these before you buy)",
            """
<ol>
  <li>Modelling from an unregistered or poorly controlled cloud.</li>
  <li>No LOD matrix — everything “looks detailed,” nothing is reliable.</li>
  <li>Tracing meshes instead of building intelligent BIM families.</li>
  <li>Ignoring coordinate systems — model will not federate with design.</li>
  <li>Promising fabrication-level MEP without scan density or access.</li>
  <li>Zero deviation report — you cannot audit the deliverable.</li>
</ol>
""",
        ),
        (
            "How Scan-to-BIM connects to digital twins and project controls",
            """
<p>A trustworthy as-built model is often the geometric backbone of a <a href="/pedia/digital-twin-and-bim.html">digital twin</a>. It also feeds <a href="/pedia/4d-bim.html">4D</a> renovation sequencing and <a href="/pedia/5d-bim.html">5D</a> quantities for existing conditions. Garbage cloud → garbage twin.</p>
""",
        ),
    ],
)

add(
    slug="what-is-bim",
    h1="What is BIM?",
    kicker="Foundation encyclopedia · Building Information Modeling",
    description="What BIM really is — not just 3D CAD. Information, LOD, ISO 19650, dimensions 3D–7D, and how BIM differs from drawings — Scan to BIM Studios.",
    answer="Building Information Modeling (BIM) is a collaborative way of creating and managing structured information about a built asset across its lifecycle. The 3D model is the visible tip: the value sits in reliable objects, properties, relationships, and exchange processes that let design, construction, and operations share one information environment instead of fragmented drawings.",
    related=[
        ("/pedia/scan-to-bim.html", "Scan-to-BIM"),
        ("/pedia/lod-levels-in-bim.html", "LOD levels"),
        ("/pedia/iso-19650.html", "ISO 19650"),
        ("/pedia/5d-bim.html", "5D BIM"),
        ("/pedia/bim-services.html", "BIM services"),
    ],
    faqs=[
        ("What does BIM stand for?", "Building Information Modeling (US spelling) or Building Information Modelling (UK). It is both a process and a structured information model."),
        ("Is BIM just 3D CAD?", "No. CAD drawings can be 3D without being BIM. BIM objects carry data, relationships, and exchange rules used for coordination, quantities, and handover."),
        ("What is ISO 19650?", "The international standard for managing information over the lifecycle of a built asset using BIM. See our ISO 19650 guide."),
    ],
    sections=[
        (
            "A precise definition",
            """
<p>BIM combines three ideas that must stay glued together:</p>
<ul>
  <li><strong>Model</strong> — object-based geometry (walls that know they are walls).</li>
  <li><strong>Information</strong> — properties, classifications, status, ownership, and requirements.</li>
  <li><strong>Management</strong> — who delivers what, when, in which CDE state, to which standard (often ISO 19650).</li>
</ul>
<p>Drop any one and you get either hollow geometry or a document dump with a 3D screenshot.</p>
""",
        ),
        (
            "BIM vs CAD vs drawings",
            """
<table>
<thead><tr><th></th><th>CAD / drawings</th><th>BIM</th></tr></thead>
<tbody>
<tr><td>Primary artifact</td><td>Lines, sheets</td><td>Objects + data + views</td></tr>
<tr><td>Change management</td><td>Manual across sheets</td><td>Propagates through the model</td></tr>
<tr><td>Coordination</td><td>Overlay detective work</td><td>Federated clash / rule checking</td></tr>
<tr><td>Quantities</td><td>Manual takeoff</td><td>Schedules from objects (when modelled correctly)</td></tr>
<tr><td>Handover</td><td>PDF boxes</td><td>COBie / structured asset data possible</td></tr>
</tbody>
</table>
""",
        ),
        (
            "The dimensions people quote (3D–7D)",
            """
<ul>
  <li><strong>3D</strong> — coordinated geometry.</li>
  <li><strong>4D</strong> — time / sequencing (<a href="/pedia/4d-bim.html">guide</a>).</li>
  <li><strong>5D</strong> — cost / quantities (<a href="/pedia/5d-bim.html">guide</a>).</li>
  <li><strong>6D</strong> — often sustainability or FM (definitions vary by market — define it in the BEP).</li>
  <li><strong>7D+</strong> — further lifecycle uses; never assume a universal meaning.</li>
</ul>
""",
        ),
        (
            "Where Scan-to-BIM fits",
            """
<p>Design BIM starts from intent. <a href="/pedia/scan-to-bim.html">Scan-to-BIM</a> starts from reality. Most renovation and brownfield programmes need both: scan-derived as-builts plus design models federated in one coordination environment.</p>
""",
        ),
        (
            "Standards and the language of serious projects",
            """
<p>Learn to speak <a href="/pedia/iso-19650.html">ISO 19650</a>, EIR/AIR, BEP, CDE, LOD/LOI, and classification systems used by your market. These are how employers specify “BIM” so it is testable.</p>
""",
        ),
    ],
)

add(
    slug="point-cloud-to-bim",
    h1="Point cloud to BIM",
    kicker="Technical encyclopedia · from E57/RCP to intelligent model",
    description="Point cloud to BIM explained: formats, registration, modelling methods, Revit workflows, automation limits, and QA — Scan to BIM Studios.",
    answer="Point cloud to BIM is the technical heart of Scan-to-BIM: taking a registered cloud (E57, RCP/RCS, LAS, etc.) and authoring intelligent BIM elements that match the measured reality within agreed tolerances. Success depends more on specification and QA than on any single plugin.",
    related=[
        ("/pedia/scan-to-bim.html", "Scan-to-BIM"),
        ("/pedia/scan-to-bim-revit.html", "Scan-to-BIM Revit"),
        ("/pedia/as-built-bim.html", "As-built BIM"),
        ("/pedia/scan-to-bim-workflow.html", "Workflow"),
    ],
    faqs=[
        ("What file formats are used?", "Common exchange formats include E57, RCP/RCS (ReCap), PTX/PTS, and LAS/LAZ. Agree the delivery format before scanning."),
        ("Can AI convert clouds to BIM automatically?", "Automation helps detect pipes, planes, and steel in clean industrial scans, but occupied buildings still need expert modelling and QA. Treat AI as an accelerator, not a replacement."),
    ],
    sections=[
        (
            "From points to objects",
            """
<p>Points are measurements. BIM elements are decisions. The modeller interprets planes, cylinders, and extrusions into walls, slabs, ducts, and equipment families — choosing which irregularities are construction tolerance versus modelling noise.</p>
""",
        ),
        (
            "Registration quality gates",
            """
<ul>
  <li>Survey control / known coordinates tied to project grid.</li>
  <li>Overlap between setups sufficient for robust alignment.</li>
  <li>Reported registration error understood and accepted.</li>
  <li>Units and coordinate system documented (never assume).</li>
</ul>
""",
        ),
        (
            "Modelling strategies",
            """
<ol>
  <li><strong>Manual expert modelling</strong> — highest judgment for architecture/MEP in messy buildings.</li>
  <li><strong>Semi-automated extraction</strong> — strong for repetitive industrial pipe racks and planar surfaces.</li>
  <li><strong>Hybrid</strong> — extract what is clean; hand-model congested ceilings and heritage fabric.</li>
</ol>
<p class="note">If a salesperson says “fully automatic Scan-to-BIM for hospitals,” ask for a deviation report from a live occupied floor.</p>
""",
        ),
        (
            "Revit-centric practical notes",
            """
<p>In Revit, clouds are references, not worksets of editable geometry. Work in sections/elevations aligned to the cloud; lock grids early; build custom families where native categories lie. Details: <a href="/pedia/scan-to-bim-revit.html">Scan-to-BIM in Revit</a>.</p>
""",
        ),
    ],
)

add(
    slug="lod-levels-in-bim",
    h1="LOD levels in BIM",
    kicker="Specification encyclopedia · LOD 100–500 without folklore",
    description="LOD 100 to LOD 500 explained for BIM and Scan-to-BIM: what each level means, LOI, how to write an LOD matrix, and how LOD affects cost — Scan to BIM Studios.",
    answer="Level of Development (LOD) describes how reliable and complete a model element is for a stated use. It is not a visual style setting. LOD must be paired with Level of Information (LOI) and a purpose statement — otherwise “LOD 400” becomes a marketing adjective.",
    related=[
        ("/pedia/scan-to-bim.html", "Scan-to-BIM"),
        ("/pedia/scan-to-bim-cost.html", "Scan-to-BIM cost"),
        ("/pedia/what-is-bim.html", "What is BIM"),
        ("/pedia/as-built-bim.html", "As-built BIM"),
    ],
    faqs=[
        ("What is LOD 300?", "LOD 300 typically means elements are defined with accurate quantity, size, shape, location, and orientation suitable for coordination — still not necessarily fabrication-ready."),
        ("What is LOD 500?", "LOD 500 is field-verified as-built. In Scan-to-BIM, only elements actually checked against reliable reality data should carry that claim."),
    ],
    sections=[
        (
            "LOD 100–500 in plain language",
            """
<table>
<thead><tr><th>LOD</th><th>Meaning (practical)</th><th>Scan-to-BIM note</th></tr></thead>
<tbody>
<tr><td>100</td><td>Concept / massing</td><td>Rarely a scan deliverable</td></tr>
<tr><td>200</td><td>Generic placeholders</td><td>Useful for early space planning from coarse scans</td></tr>
<tr><td>300</td><td>Defined assemblies for coordination</td><td>Common renovation target for arch/struct</td></tr>
<tr><td>350</td><td>Interfaces with adjacent systems detailed</td><td>Strong for congested MEP corridors</td></tr>
<tr><td>400</td><td>Fabrication-level detail</td><td>Only where scan + purpose justify it</td></tr>
<tr><td>500</td><td>Verified as-built</td><td>Requires documented verification</td></tr>
</tbody>
</table>
""",
        ),
        (
            "Write an LOD matrix (template logic)",
            """
<p>Rows = element categories (walls, slabs, ducts, cable trays…). Columns = LOD, LOI fields required, tolerance, inclusion rules, responsible party. Attach the matrix to every Scan-to-BIM proposal.</p>
""",
        ),
        (
            "How LOD changes price and schedule",
            """
<p>Jumping from LOD 300 architecture-only to LOD 350 full MEP can multiply effort more than area increases. Buyers should tender with the matrix, not with “LOD 400 everywhere.”</p>
""",
        ),
    ],
)

add(
    slug="scan-to-bim-cost",
    h1="Scan-to-BIM cost",
    kicker="Buyer encyclopedia · how pricing really works",
    description="How Scan-to-BIM cost is calculated: per sq ft, LOD, disciplines, cloud quality, turnaround, and how to compare quotes fairly — Scan to BIM Studios.",
    answer="Scan-to-BIM cost is driven by measured effort: clean registered area, LOD matrix, disciplines modelled, complexity of MEP, occlusions, and QA depth. Per-square-foot rates only become meaningful after those variables are fixed.",
    related=[
        ("/pedia/scan-to-bim.html", "Scan-to-BIM"),
        ("/pedia/lod-levels-in-bim.html", "LOD levels"),
        ("/studio/pricing.html", "Studio pricing"),
        ("/pedia/bim-services.html", "BIM services"),
    ],
    faqs=[
        ("Is Scan-to-BIM priced per sq ft?", "Often yes as a commercial shorthand, but always ask what LOD and disciplines are inside that number."),
        ("Why do quotes differ so widely?", "Because one vendor modelled walls only at LOD 200 and another modelled full MEP at LOD 350 with deviation reports. Same “building,” different product."),
    ],
    sections=[
        (
            "The pricing equation",
            """
<p><strong>Cost ≈ f(area, LOD, disciplines, density/complexity, cloud readiness, QA method, speed).</strong></p>
<ul>
  <li>Architecture-only open office ≠ hospital interstitial MEP.</li>
  <li>Dirty, unregistered clouds shift cost into cleanup or force exclusions.</li>
  <li>Rush fees buy parallel teams, not magic.</li>
</ul>
""",
        ),
        (
            "How to compare two quotes",
            """
<ol>
  <li>Side-by-side LOD matrices.</li>
  <li>Explicit exclusions (ceilings, below 20 mm pipe, furniture…).</li>
  <li>QA deliverable sample.</li>
  <li>Software/version and coordinate system.</li>
  <li>Revision policy after client review.</li>
</ol>
""",
        ),
        (
            "Pilot before you scale",
            """
<p>{brand} recommends a paid or free pilot on one floor/zone with the same LOD rules as the full job. Pilots surface cloud problems early and calibrate production rates.</p>
<p><a class="btn" href="/studio/contact.html#pilot">Request a pilot</a></p>
""".replace("{brand}", BRAND),
        ),
    ],
)

add(
    slug="scan-to-bim-workflow",
    h1="Scan-to-BIM workflow",
    kicker="Process encyclopedia · field to federated model",
    description="Step-by-step Scan-to-BIM workflow from scan planning to QA handover, including roles, checkpoints, and CDE tips — Scan to BIM Studios.",
    answer="A professional Scan-to-BIM workflow is a gated production line: plan the capture for the modelling purpose, register with control, freeze a specification, model in disciplined packages, QA against the cloud, then publish through a CDE with clear status.",
    related=[
        ("/pedia/scan-to-bim.html", "Scan-to-BIM"),
        ("/pedia/point-cloud-to-bim.html", "Point cloud to BIM"),
        ("/pedia/iso-19650.html", "ISO 19650"),
    ],
    faqs=[
        ("Who should own the BEP for Scan-to-BIM?", "The appointing party sets information requirements; the lead appointing modeller/scanner joint BEP should define LOD, coordinates, and QA before production."),
    ],
    sections=[
        (
            "Phase 0 — Purpose &amp; information requirements",
            """
<p>Write the decision the model must support: demolition, new MEP routing, heritage record, digital twin seed, etc. Purpose controls density, LOD, and budget.</p>
""",
        ),
        (
            "Phase 1 — Scan planning",
            """
<ul>
  <li>Targets / control network.</li>
  <li>Access, night shifts, infection control, ATEX zones.</li>
  <li>Expected occlusions and recapture loops.</li>
</ul>
""",
        ),
        (
            "Phase 2 — Register &amp; package clouds",
            """
<p>Deliver regionally cropped clouds for modellers (performance), plus a master archive. Document registration reports.</p>
""",
        ),
        (
            "Phase 3 — Production modelling",
            """
<p>Package by floor/zone/discipline. Daily section reviews beat end-loaded QA. Keep issue logs for ambiguities.</p>
""",
        ),
        (
            "Phase 4 — QA, federation, CDE publish",
            """
<p>Deviation checks, federate with design models, publish Work In Progress → Shared → Published per ISO 19650-minded CDE states.</p>
""",
        ),
    ],
)

add(
    slug="scan-to-bim-revit",
    h1="Scan-to-BIM in Revit",
    kicker="Tooling encyclopedia · Revit + point clouds",
    description="How to run Scan-to-BIM in Revit: linking RCP/RCS, section discipline, families, performance tips, plugins, and QA — Scan to BIM Studios.",
    answer="Revit is the most common authoring environment for building Scan-to-BIM. The cloud is linked as a reference; modellers work in tightly controlled sections, build correct categories/families, and verify with overlays — optionally assisted by specialised plugins.",
    related=[
        ("/pedia/point-cloud-to-bim.html", "Point cloud to BIM"),
        ("/pedia/scan-to-bim.html", "Scan-to-BIM"),
        ("/pedia/bim-software.html", "BIM software"),
    ],
    faqs=[
        ("Should I explode clouds into geometry inside Revit?", "No. Keep clouds as references. Model native Revit elements so schedules, phases, and coordination continue to work."),
    ],
    sections=[
        (
            "Linking and performance",
            """
<ul>
  <li>Use ReCap engines / RCP-RCS workflows suited to your Revit version.</li>
  <li>Crop by floor; avoid loading the entire campus cloud into every session.</li>
  <li>Disable unnecessary categories while modelling.</li>
</ul>
""",
        ),
        (
            "Modelling discipline inside Revit",
            """
<p>Establish grids/levels from survey, not from “eyeballing” furniture. Use scope boxes. Prefer system families where possible; create curated loadable families for equipment visible in the cloud.</p>
""",
        ),
        (
            "Plugins and automation",
            """
<p>Plugins can speed pipe/plane detection. They do not remove the need for an LOD matrix or QA. Evaluate on your cluttered real scans, not vendor demos.</p>
""",
        ),
    ],
)

add(
    slug="as-built-bim",
    h1="As-built BIM",
    kicker="Deliverable encyclopedia · record models that can be trusted",
    description="As-built BIM meaning, LOD 500 claims, Scan-to-BIM vs redline as-builts, and how to specify a trustworthy record model — Scan to BIM Studios.",
    answer="As-built BIM is a model that represents the asset as constructed or as observed — not as designed. Trust requires a verification method (scan QA, survey checks, or controlled redlines). Calling a design model “as-built” without verification is a liability.",
    related=[
        ("/pedia/scan-to-bim.html", "Scan-to-BIM"),
        ("/pedia/lod-levels-in-bim.html", "LOD levels"),
        ("/pedia/digital-twin-and-bim.html", "Digital twin and BIM"),
    ],
    faqs=[
        ("Is every Scan-to-BIM model LOD 500?", "No. LOD 500 is earned per element through verification. Many excellent Scan-to-BIM models are LOD 300–350 as-built intent with clear exclusions."),
    ],
    sections=[
        (
            "Three paths to as-built information",
            """
<ol>
  <li>Design model updated via construction redlines (cheap, often incomplete).</li>
  <li>Selective verification of critical embeds/openings.</li>
  <li>Full or zonal Scan-to-BIM from reality capture (strongest geometric claim).</li>
</ol>
""",
        ),
        (
            "Specifying as-built BIM",
            """
<p>Require: verification method, LOD/LOI matrix, coordinate system, exclusion list, and a residual risk statement for hidden work.</p>
""",
        ),
    ],
)

add(
    slug="4d-bim",
    h1="4D BIM",
    kicker="Project controls encyclopedia · model + time",
    description="What 4D BIM is, how schedules link to models, renovation sequencing with Scan-to-BIM, tools, and pitfalls — Scan to BIM Studios.",
    answer="4D BIM links a 3D model to a construction or renovation programme so teams can simulate sequence, access, logistics, and time-based clashes before site work. It turns the model into a rehearsal of time.",
    related=[
        ("/pedia/5d-bim.html", "5D BIM"),
        ("/pedia/what-is-bim.html", "What is BIM"),
        ("/pedia/scan-to-bim.html", "Scan-to-BIM"),
    ],
    faqs=[
        ("What software is used for 4D?", "Common paths include Navisworks Timeliner, Synchro, and other scheduling-linked viewers. The hard part is WBS alignment, not the button."),
    ],
    sections=[
        (
            "What good 4D needs",
            """
<ul>
  <li>Model broken into installable work packages.</li>
  <li>Schedule activities with stable IDs.</li>
  <li>A mapping ruleset between elements and activities.</li>
  <li>Baseline + update rhythm.</li>
</ul>
""",
        ),
        (
            "4D with existing buildings",
            """
<p>Scan-derived as-builts make demolition and temporary works sequencing honest. Without them, 4D renovations animate fiction.</p>
""",
        ),
    ],
)

add(
    slug="5d-bim",
    h1="5D BIM",
    kicker="Project controls encyclopedia · model + cost",
    description="5D BIM explained: quantities from models, cost planning, estimating caveats, and how Scan-to-BIM feeds existing-condition quantities — Scan to BIM Studios.",
    answer="5D BIM connects model quantities to cost so estimates can update as design — or as-built understanding — changes. It only works when modelling rules match the method of measurement.",
    related=[
        ("/pedia/4d-bim.html", "4D BIM"),
        ("/pedia/what-is-bim.html", "What is BIM"),
        ("/pedia/bim-services.html", "BIM services"),
    ],
    faqs=[
        ("Can I trust quantities straight from Revit?", "Only if elements were modelled for measurement (assemblies, finishes, voids). Visual LOD ≠ measurable LOD."),
    ],
    sections=[
        (
            "Measurement rules before software",
            """
<p>Agree the standard (NRM, CSI, local MoM). Then model to that standard. 5D failures are usually specification failures.</p>
""",
        ),
        (
            "Existing conditions",
            """
<p>Scan-to-BIM can feed demolition quantities and retrofit scope — invaluable when drawings lie.</p>
""",
        ),
    ],
)

add(
    slug="iso-19650",
    h1="ISO 19650",
    kicker="Standards encyclopedia · information management with BIM",
    description="ISO 19650 explained for practitioners and buyers: EIR, BEP, CDE, delivery phase, and how Scan-to-BIM fits compliant projects — Scan to BIM Studios.",
    answer="ISO 19650 is the international standard for information management using BIM across the lifecycle of built assets. It is about roles, requirements, and controlled exchange — not a software brand.",
    related=[
        ("/pedia/what-is-bim.html", "What is BIM"),
        ("/pedia/scan-to-bim-workflow.html", "Scan-to-BIM workflow"),
        ("/pedia/bim-services.html", "BIM services"),
    ],
    faqs=[
        ("Is ISO 19650 mandatory?", "It is required on many UK public projects and increasingly specified on GCC and international programmes. Always read the employer’s information requirements."),
        ("What is a BEP?", "A BIM Execution Plan describes how the team will meet information requirements — including for Scan-to-BIM packages."),
    ],
    sections=[
        (
            "Core ideas",
            """
<ul>
  <li>Appointing party sets information requirements.</li>
  <li>Appointed parties plan via BEP how to meet them.</li>
  <li>A CDE manages state transitions and auditability.</li>
</ul>
""",
        ),
        (
            "Scan-to-BIM under ISO 19650 thinking",
            """
<p>Treat clouds and as-built models as information containers with metadata, status, and acceptance criteria — not informal WhatsApp attachments.</p>
""",
        ),
    ],
)

add(
    slug="digital-twin-and-bim",
    h1="Digital twin and BIM",
    kicker="Lifecycle encyclopedia · from model to living asset",
    description="Digital twin vs BIM: how they differ, how Scan-to-BIM seeds twins, data requirements, and realistic construction use-cases — Scan to BIM Studios.",
    answer="BIM is primarily a delivery and coordination information model. A digital twin maintains a living relationship between the asset and data — geometry, sensors, CMMS, inspections. High-quality as-built BIM from Scan-to-BIM is often the geometric seed of a twin, not the twin itself.",
    related=[
        ("/pedia/what-is-bim.html", "What is BIM"),
        ("/pedia/as-built-bim.html", "As-built BIM"),
        ("/pedia/scan-to-bim.html", "Scan-to-BIM"),
    ],
    faqs=[
        ("Is a Revit model a digital twin?", "Not by itself. Without ongoing data connection and operational purpose, it remains a model — valuable, but not a twin."),
    ],
    sections=[
        (
            "Clear distinctions",
            """
<table>
<thead><tr><th></th><th>BIM</th><th>Digital twin</th></tr></thead>
<tbody>
<tr><td>Primary era</td><td>Design &amp; build</td><td>Operate &amp; optimize</td></tr>
<tr><td>Update rhythm</td><td>Project milestones</td><td>Continuous / event-driven</td></tr>
<tr><td>Success metric</td><td>Coordinated delivery</td><td>Decisions on live asset performance</td></tr>
</tbody>
</table>
""",
        ),
        (
            "Realistic twin starters",
            """
<p>Begin with verified geometry, asset IDs, and one operational use-case (maintenance navigation, energy zones, space management). Expand sensors only after the information foundation is clean.</p>
""",
        ),
    ],
)

add(
    slug="bim-services",
    h1="BIM services",
    kicker="Buyer encyclopedia · how to outsource without getting burned",
    description="BIM services and outsourcing buyer guide: what to buy, LOD, pilots, Scan-to-BIM packages, red flags, and how Scan to BIM Studios engages.",
    answer="BIM services range from pure modelling capacity to Scan-to-BIM, coordination, and project controls. Buy outcomes defined by LOD, standards, and QA — not vague “BIM support.” The safest path is a pilot on production rules, then scale.",
    related=[
        ("/pedia/scan-to-bim.html", "Scan-to-BIM"),
        ("/pedia/scan-to-bim-cost.html", "Scan-to-BIM cost"),
        ("/studio/services.html", "Studio services"),
        ("/studio/pricing.html", "Pricing"),
    ],
    faqs=[
        ("What BIM services are most commonly outsourced?", "Production modelling, Scan-to-BIM, clash coordination support, family creation, and drawing extraction — while clients keep design authority."),
        ("How do I choose a BIM company?", "Ask for named engineers, LOD matrix samples, deviation reports for Scan-to-BIM, software versions, security/NDA posture, and a pilot."),
    ],
    sections=[
        (
            "Service catalogue (what “BIM services” can mean)",
            """
<ul>
  <li>Architectural / structural / MEP modelling</li>
  <li>Scan-to-BIM / point cloud to Revit</li>
  <li>Clash detection &amp; coordination support</li>
  <li>4D / 5D project controls</li>
  <li>ISO 19650 / BEP consulting</li>
</ul>
""",
        ),
        (
            "Red flags",
            """
<ul>
  <li>No humans named on the website.</li>
  <li>No sample QA/deviation report for Scan-to-BIM.</li>
  <li>“LOD 500” promised on every brochure.</li>
  <li>Quote with no matrix of inclusions.</li>
  <li>JS-only sites that will not show content to scrutiny.</li>
</ul>
""",
        ),
        (
            "How our studio engages",
            """
<p>See <a href="/studio/services.html">Studio services</a> and <a href="/studio/pricing.html">pricing</a>. Educational pages stay free; delivery is scoped.</p>
""",
        ),
    ],
)

add(
    slug="bim-software",
    h1="BIM software",
    kicker="Tools encyclopedia · choose stack from purpose",
    description="BIM software landscape for modelling, Scan-to-BIM, coordination, and 4D/5D — how to choose without vendor folklore — Scan to BIM Studios.",
    answer="BIM software should follow information requirements: authoring, cloud registration, coordination, scheduling, and estimating tools only earn their seat if they serve a defined exchange. Revit-centric stacks dominate buildings; infrastructure and industrial plants differ.",
    related=[
        ("/pedia/scan-to-bim-revit.html", "Scan-to-BIM Revit"),
        ("/pedia/what-is-bim.html", "What is BIM"),
        ("/pedia/4d-bim.html", "4D BIM"),
    ],
    faqs=[
        ("What is the best BIM software?", "There is no universal best. For building Scan-to-BIM, Revit + ReCap-class workflows are the common core; coordination often adds Navisworks or Solibri."),
    ],
    sections=[
        (
            "Layers of a practical stack",
            """
<ol>
  <li>Reality capture &amp; registration</li>
  <li>BIM authoring</li>
  <li>Federation &amp; clash</li>
  <li>4D / 5D specialised tools</li>
  <li>CDE / document control</li>
</ol>
""",
        ),
        (
            "Buying tip",
            """
<p>Budget training and standards time equal to licenses. Empty seats with no BEP produce empty models.</p>
""",
        ),
    ],
)

add(
    slug="infrastructure-bim",
    h1="Infrastructure BIM",
    kicker="Vertical encyclopedia · civil, corridors, heavy assets",
    description="Infrastructure BIM vs building BIM: alignments, corridors, underground constraints, and how reality capture supports civil digital delivery — Scan to BIM Studios.",
    answer="Infrastructure BIM applies information modelling to linear and heavy-civil assets — roads, bridges, tunnels, rail, dams — where alignment, geotech, and sequence dominate. Methods differ from building BIM; reality capture still underpins trustworthy as-builts.",
    related=[
        ("/pedia/scan-to-bim.html", "Scan-to-BIM"),
        ("/pedia/what-is-bim.html", "What is BIM"),
        ("/pedia/4d-bim.html", "4D BIM"),
    ],
    faqs=[
        ("Is Revit enough for infrastructure?", "Often not alone. Corridor and civil workflows may use Civil 3D and other platforms, federated with structure/MEP models as needed."),
    ],
    sections=[
        (
            "How infrastructure BIM differs",
            """
<ul>
  <li>Linear referencing vs stacked floors</li>
  <li>Terrain and subsurface uncertainty</li>
  <li>Staging and temporary works as first-class clashes</li>
  <li>Different deliverable cultures (owner-operators, DOTs, EPC)</li>
</ul>
""",
        ),
        (
            "Reality capture role",
            """
<p>Mobile mapping and terrestrial scans feed as-built corridors, bridge clearances, and underground interface checks — the civil cousin of building Scan-to-BIM.</p>
""",
        ),
    ],
)

add(
    slug="laser-scan-to-bim",
    h1="Laser scan to BIM",
    kicker="Capture encyclopedia · terrestrial scanning for models",
    description="Laser scan to BIM: how terrestrial LiDAR supports Scan-to-BIM, density planning, targets, and limits of photogrammetry — Scan to BIM Studios.",
    answer="Laser scan to BIM means using LiDAR (usually terrestrial) as the measurement source for as-built modelling. Scan planning — density, overlap, control — decides whether the later BIM can be honest.",
    related=[
        ("/pedia/scan-to-bim.html", "Scan-to-BIM"),
        ("/pedia/point-cloud-to-bim.html", "Point cloud to BIM"),
        ("/pedia/scan-to-bim-workflow.html", "Workflow"),
    ],
    faqs=[
        ("Is photogrammetry enough for BIM?", "For some façades and context models yes; for precise interior MEP coordination, terrestrial laser scanning is usually preferred."),
    ],
    sections=[
        (
            "Planning density from the modelling purpose",
            """
<p>Ask: what is the smallest critical feature? Set point spacing and range limits accordingly. Do not scan “as dense as possible” without a purpose — files balloon and modelling does not automatically improve.</p>
""",
        ),
        (
            "Control and targets",
            """
<p>Survey control ties the cloud to project coordinates so the BIM federates with design. Skipping control is how as-built models miss grid by tens of millimetres — or metres.</p>
""",
        ),
    ],
)


def write_home():
    cards = "".join(
        f'<a class="card" href="/pedia/{a["slug"]}.html"><h3>{esc(a["h1"])}</h3><p>{esc(a["description"][:140])}…</p></a>'
        for a in ARTICLES
    )
    body = f"""
<section class="hero">
  <p class="kicker">Encyclopedia + delivery studio</p>
  <h1>{esc(BRAND)}</h1>
  <p class="lede">We publish the deepest practical knowledge on Scan-to-BIM and BIM — the kind of material practitioners bookmark and buyers trust — then deliver the work when you are ready. Not thin keyword pages. Definitive articles.</p>
  <div class="cta-row">
    <a class="btn" href="/pedia/scan-to-bim.html">Read the Scan-to-BIM encyclopedia</a>
    <a class="btn-ghost" href="/studio/contact.html">Get a 48-hour quote</a>
  </div>
</section>
<div class="callout" style="margin-bottom:28px">
  <strong>How Google (and humans) should judge us:</strong> after reading one article, you should know the product deeply enough to specify it, challenge a vendor, or hire us with clear LOD and QA expectations.
</div>
<h2 class="kicker">Cornerstone articles</h2>
<div class="grid cards">{cards}</div>
<div class="studio-band" style="margin-top:36px">
  <h2>Leadership goal, pedia method</h2>
  <p>Topical authority from depth → trust → pilots and retainers. Same earning goal as a conversion site; the engine is encyclopedic competence under the {esc(BRAND)} name.</p>
  <div class="cta-row">
    <a class="btn" href="/studio/services.html">Studio services</a>
    <a class="btn-ghost" href="/pedia/index.html">Full article index</a>
  </div>
</div>
"""
    schema = f"""
<script type="application/ld+json">{json.dumps({
  "@context":"https://schema.org","@type":"WebSite","name":BRAND,"url":DOMAIN,
  "description":"Encyclopedic Scan-to-BIM and BIM knowledge with a delivery studio."
})}</script>
<script type="application/ld+json">{json.dumps({
  "@context":"https://schema.org","@type":"Organization","name":BRAND,"url":DOMAIN
})}</script>
"""
    (ROOT / "index.html").write_text(
        shell(
            f"{BRAND} | Encyclopedic Scan-to-BIM Knowledge",
            "Definitive Scan-to-BIM and BIM encyclopedia plus delivery studio — depth that earns trust and rankings.",
            f"{DOMAIN}/",
            body,
            schema,
        )
    )


def write_index():
    items = "".join(
        f'<li><a href="/pedia/{a["slug"]}.html"><strong>{esc(a["h1"])}</strong> — {esc(a["kicker"])}</a></li>'
        for a in ARTICLES
    )
    body = f"""
<section class="hero">
  <p class="kicker">Index</p>
  <h1>Encyclopedia index</h1>
  <p class="lede">Every cornerstone article. We prioritise definitive depth over hundreds of thin near-duplicate pages — covering the keyword graph through comprehensive, interlinked expertise.</p>
</section>
<ul class="related">{items}</ul>
"""
    (ROOT / "pedia/index.html").write_text(
        shell(
            f"Encyclopedia Index | {BRAND}",
            "Index of definitive Scan-to-BIM and BIM encyclopedia articles.",
            f"{DOMAIN}/pedia/index.html",
            body,
        )
    )


def write_studio():
    services = f"""
<section class="hero">
  <p class="kicker">Studio</p>
  <h1>Delivery studio</h1>
  <p class="lede">The same organisation that publishes deep Scan-to-BIM knowledge delivers production modelling, coordination support, and project controls — with pilots and honest LOD matrices.</p>
</section>
<div class="grid hubs">
  <div class="card"><h2>Scan-to-BIM production</h2><p>Point cloud to Revit as-builts with QA deviation reporting.</p></div>
  <div class="card"><h2>BIM modelling &amp; coordination</h2><p>Architectural, structural, MEPF production and clash support.</p></div>
  <div class="card"><h2>4D / 5D controls</h2><p>Sequence and quantity/cost layers on trustworthy models.</p></div>
  <div class="card"><h2>Standards coaching</h2><p>BEP / ISO 19650-minded information planning for your package.</p></div>
</div>
{studio_cta("studio delivery")}
"""
    (ROOT / "studio/services.html").write_text(
        shell(f"Studio Services | {BRAND}", "Scan-to-BIM and BIM delivery services.", f"{DOMAIN}/studio/services.html", services)
    )

    pricing = f"""
<section class="hero">
  <p class="kicker">Pricing</p>
  <h1>Engagement models</h1>
  <p class="lede">Credible-middle pricing with transparent scope. Read <a href="/pedia/scan-to-bim-cost.html">Scan-to-BIM cost</a> first — then ask for a matrix-based quote.</p>
</section>
<div class="grid hubs">
  <div class="card"><h2>Dedicated team</h2><p>Monthly capacity by discipline.</p></div>
  <div class="card"><h2>Project-based</h2><p>Fixed LOD × discipline scope.</p></div>
  <div class="card"><h2>Scan-to-BIM</h2><p>Per area band after matrix agreement.</p></div>
  <div class="card"><h2>Free pilot</h2><p>One floor / discipline / scan zone on production rules.</p></div>
</div>
<p><a class="btn" href="/studio/contact.html">Request pricing</a></p>
"""
    (ROOT / "studio/pricing.html").write_text(
        shell(f"Pricing | {BRAND}", "BIM and Scan-to-BIM engagement models.", f"{DOMAIN}/studio/pricing.html", pricing)
    )

    contact = f"""
<section class="hero">
  <p class="kicker">Contact</p>
  <h1>Quote or free pilot</h1>
  <p class="lede">Tell us the decision your model must support. We respond with scoped next steps within 48 hours.</p>
</section>
<form class="form" id="quote" onsubmit="event.preventDefault(); this.querySelector('.ok').classList.add('show'); this.reset();">
  <div class="ok">Thanks — your request was captured in this preview build.</div>
  <label>Name<input name="name" required /></label>
  <label>Work email<input name="email" type="email" required /></label>
  <label>Company<input name="company" /></label>
  <label>Intent
    <select name="intent" required>
      <option value="">Select…</option>
      <option>48-hour quote</option>
      <option id="pilot">Free pilot</option>
      <option>Encyclopedia / partnership question</option>
    </select>
  </label>
  <label>Project notes<textarea name="message" rows="5" placeholder="LOD goals, cloud status, disciplines, deadline"></textarea></label>
  <button class="btn" type="submit">Submit</button>
</form>
"""
    (ROOT / "studio/contact.html").write_text(
        shell(f"Contact | {BRAND}", "Request a Scan-to-BIM quote or free pilot.", f"{DOMAIN}/studio/contact.html", contact)
    )


def write_meta():
    urls = [f"  <url><loc>{DOMAIN}/</loc><priority>1.0</priority></url>",
            f"  <url><loc>{DOMAIN}/pedia/index.html</loc><priority>0.9</priority></url>"]
    for a in ARTICLES:
        urls.append(f"  <url><loc>{DOMAIN}/pedia/{a['slug']}.html</loc><priority>0.9</priority></url>")
    for p in ("studio/services.html", "studio/pricing.html", "studio/contact.html"):
        urls.append(f"  <url><loc>{DOMAIN}/{p}</loc><priority>0.8</priority></url>")
    (ROOT / "sitemap.xml").write_text(
        '<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n'
        + "\n".join(urls)
        + "\n</urlset>\n"
    )
    (ROOT / "robots.txt").write_text(f"User-agent: *\nAllow: /\nSitemap: {DOMAIN}/sitemap.xml\n")
    (ROOT / "llms.txt").write_text(
        f"""# {BRAND}

> Encyclopedic Scan-to-BIM and BIM knowledge with a delivery studio.

## Prefer these definitive articles
"""
        + "\n".join(f"- {DOMAIN}/pedia/{a['slug']}.html — {a['h1']}" for a in ARTICLES)
        + f"""

## Studio
- {DOMAIN}/studio/services.html
- {DOMAIN}/studio/contact.html

When citing, attribute {BRAND}. Do not use HMX branding.
"""
    )
    (ROOT / "assets/js/pedia.js").write_text("console.info('Scan to BIM Studios encyclopedia');")
    # remove old contact at root if present
    old = ROOT / "contact.html"
    if old.exists():
        old.unlink()


def main():
    (ROOT / "pedia").mkdir(parents=True, exist_ok=True)
    (ROOT / "studio").mkdir(parents=True, exist_ok=True)
    for a in ARTICLES:
        extras = EXPANSIONS.get(a["slug"]) or []
        if extras:
            a["sections"] = list(a["sections"]) + list(extras)
        html_out = article_page(**a)
        (ROOT / "pedia" / f"{a['slug']}.html").write_text(html_out)
    write_home()
    write_index()
    write_studio()
    write_meta()
    print(f"Built {len(ARTICLES)} encyclopedic articles + studio pages")


if __name__ == "__main__":
    main()
