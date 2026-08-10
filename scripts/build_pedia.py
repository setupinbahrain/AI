#!/usr/bin/env python3
"""Build Scan to BIM Studios — semantic keyword pedia (Wikipedia-style)."""
from __future__ import annotations

import html
import json
import re
from collections import defaultdict
from pathlib import Path

ROOT = Path("/workspace/site")
PAGES = json.loads(Path("/tmp/kw_pages.json").read_text())
BRAND = "Scan to BIM Studios"
DOMAIN = "https://scantobimstudios.com"
TAGLINE = "The open knowledge base for Scan-to-BIM, BIM, and digital delivery"

HUB_META = {
    "scan-to-bim": {
        "title": "Scan-to-BIM",
        "blurb": "Point clouds, laser scans, as-built models, and reality capture workflows.",
    },
    "glossary": {
        "title": "BIM Glossary",
        "blurb": "Core definitions — what BIM is, what it stands for, and foundational terms.",
    },
    "bim-core": {
        "title": "BIM Fundamentals",
        "blurb": "Modelling, construction use-cases, architecture, and the BIM knowledge graph.",
    },
    "project-controls": {
        "title": "4D–7D & Project Controls",
        "blurb": "Time, cost, quantities, clash detection, and dimensions beyond 3D.",
    },
    "digital-twin": {
        "title": "Digital Twins",
        "blurb": "From BIM models to living twins for construction and operations.",
    },
    "services": {
        "title": "BIM Services & Providers",
        "blurb": "Services, consultants, companies, and how outsourcing works.",
    },
    "software": {
        "title": "BIM Software",
        "blurb": "Revit, Autodesk, estimating tools, and modelling platforms.",
    },
    "infrastructure": {
        "title": "Infrastructure & Civil BIM",
        "blurb": "Civil engineering, highways, bridges, and infrastructure modelling.",
    },
    "iso-19650": {
        "title": "ISO 19650",
        "blurb": "Information management standards for BIM delivery.",
    },
    "disciplines": {
        "title": "MEP & Discipline Modelling",
        "blurb": "Electrical, MEP, and discipline-specific BIM.",
    },
}


def esc(s: str) -> str:
    return html.escape(s, quote=True)


def related_for(page: dict, limit: int = 12) -> list[dict]:
    hub = page["hub"]
    same = [p for p in PAGES if p["hub"] == hub and p["slug"] != page["slug"]]
    same.sort(key=lambda x: -x["vol"])
    out = same[:limit]
    if len(out) < limit:
        extras = [p for p in PAGES if p["hub"] != hub and p["slug"] != page["slug"]]
        extras.sort(key=lambda x: -x["vol"])
        for e in extras:
            if e["slug"] not in {o["slug"] for o in out}:
                out.append(e)
            if len(out) >= limit:
                break
    return out


def article_sections(page: dict) -> list[tuple[str, str]]:
    """Return (h2, html body) educational sections unique to keyword + hub."""
    kw = page["keyword"]
    hub = page["hub"]
    title = kw[0].upper() + kw[1:] if kw else kw
    sections: list[tuple[str, str]] = []

    # Lead definition — AEO style
    sections.append(
        (
            f"What is {kw}?",
            f"<p><strong>{esc(title)}</strong> is a core topic in modern building information modelling and digital construction. "
            f"In practice, teams use <em>{esc(kw)}</em> to improve coordination, reduce rework, and create reliable as-built or design information "
            f"that downstream contractors, owners, and operators can trust.</p>"
            f"<p>This article on {esc(BRAND)} explains {esc(kw)} in plain language: what it means, why it matters, how it works, "
            f"related concepts, and how it connects to Scan-to-BIM and broader BIM delivery.</p>",
        )
    )

    sections.append(
        (
            f"Why {kw} matters",
            f"<p>Owners and AEC teams invest in <strong>{esc(kw)}</strong> because unclear geometry and missing information drive RFIs, clashes, and cost overruns. "
            f"A well-executed approach to {esc(kw)} creates a shared source of truth across design, construction, and handover.</p>"
            f"<ul>"
            f"<li><strong>Coordination:</strong> fewer spatial conflicts before site work.</li>"
            f"<li><strong>Certainty:</strong> clearer quantities, LOD expectations, and deliverables.</li>"
            f"<li><strong>Lifecycle value:</strong> models that remain useful beyond drawing production.</li>"
            f"<li><strong>Search &amp; knowledge:</strong> consistent terminology so teams and tools describe the same thing.</li>"
            f"</ul>",
        )
    )

    if hub == "scan-to-bim":
        sections.append(
            (
                f"How {kw} works (typical workflow)",
                f"<ol>"
                f"<li><strong>Capture</strong> — laser scan or reality capture of the existing asset.</li>"
                f"<li><strong>Register</strong> — align scans into a coherent point cloud.</li>"
                f"<li><strong>Model</strong> — author as-built BIM (often Revit) to the agreed LOD and tolerance.</li>"
                f"<li><strong>QA</strong> — deviation checks against the cloud, clash review, and delivery pack.</li>"
                f"</ol>"
                f"<p>When people search for <em>{esc(kw)}</em>, they usually need either a definition, a software path (point cloud → Revit), "
                f"or a service partner who can deliver accurate as-builts fast.</p>",
            )
        )
        sections.append(
            (
                "Deliverables and LOD",
                f"<p>Scan-to-BIM deliverables tied to <strong>{esc(kw)}</strong> typically include an as-built model, optional sheets, and a deviation report. "
                f"LOD 100–500 must be agreed element-by-element: walls, structure, MEP, and site features are not equally detailed by default.</p>"
                f"<table><thead><tr><th>LOD</th><th>Typical Scan-to-BIM use</th></tr></thead><tbody>"
                f"<tr><td>LOD 200–300</td><td>Layout, major systems, renovation planning</td></tr>"
                f"<tr><td>LOD 350–400</td><td>Coordination and fabrication-ready detail where specified</td></tr>"
                f"<tr><td>LOD 500</td><td>Verified as-built / record model</td></tr>"
                f"</tbody></table>",
            )
        )
    elif hub == "project-controls":
        sections.append(
            (
                f"How {kw} connects to 3D BIM",
                f"<p><strong>{esc(title)}</strong> extends a coordinated 3D model with time, cost, or operational data. "
                f"Instead of treating schedules and estimates as separate spreadsheets, {esc(kw)} links programme and commercial logic to model elements.</p>"
                f"<ul>"
                f"<li><strong>4D</strong> — model + schedule (sequence, access, staging).</li>"
                f"<li><strong>5D</strong> — model + cost/quantities.</li>"
                f"<li><strong>6D+</strong> — sustainability, FM, and richer lifecycle dimensions depending on client definition.</li>"
                f"</ul>",
            )
        )
        sections.append(
            (
                "Practical applications",
                f"<p>Teams adopt <em>{esc(kw)}</em> to simulate construction sequences, validate temporary works access, update estimates as design changes, "
                f"and reduce commercial disputes through transparent quantities.</p>",
            )
        )
    elif hub == "digital-twin":
        sections.append(
            (
                f"{title} vs BIM",
                f"<p>BIM is primarily a delivery and coordination information model. A digital twin — including topics like <em>{esc(kw)}</em> — "
                f"keeps a living connection between the asset and data streams (sensors, CMMS, inspections). "
                f"Many twins begin with high-quality Scan-to-BIM or as-built BIM as the geometric backbone.</p>",
            )
        )
    elif hub == "services":
        sections.append(
            (
                f"What buyers mean by {kw}",
                f"<p>Search demand for <strong>{esc(kw)}</strong> is commercial: firms want capacity, specialists, or an outsourcing partner. "
                f"Evaluate providers on proof (projects), standards (ISO 19650), named engineers, LOD capability, and willingness to run a pilot.</p>"
                f"<p>{esc(BRAND)} publishes educational pages like this so buyers understand the category before they purchase services.</p>",
            )
        )
        sections.append(
            (
                "Engagement models",
                "<ul>"
                "<li>Dedicated modelling team (monthly capacity)</li>"
                "<li>Project-based scope by LOD and discipline</li>"
                "<li>Scan-to-BIM priced by area and LOD</li>"
                "<li>Project controls (4D/5D) add-on</li>"
                "</ul>",
            )
        )
    elif hub == "software":
        sections.append(
            (
                f"Tools related to {kw}",
                f"<p><strong>{esc(title)}</strong> usually sits inside a wider stack: authoring (e.g. Revit), coordination (Navisworks), "
                f"reality capture (ReCap / point-cloud tools), and sometimes estimating or scheduling platforms. "
                f"Choose tools that match your BEP, not the other way around.</p>",
            )
        )
    elif hub == "infrastructure":
        sections.append(
            (
                f"{title} in civil & infrastructure",
                f"<p>Infrastructure BIM differs from building BIM: alignments, corridors, underground constraints, and sequence-driven clashes dominate. "
                f"<em>{esc(kw)}</em> topics help civil teams move beyond drawing-only delivery into coordinated digital models for roads, bridges, and related assets.</p>",
            )
        )
    elif hub == "iso-19650":
        sections.append(
            (
                f"Standards context for {kw}",
                f"<p><strong>{esc(title)}</strong> sits inside ISO 19650 information management: clear appointing-party requirements, "
                f"BIM Execution Plans, and a Common Data Environment (CDE). Compliance language matters on UK public work and many GCC programmes.</p>",
            )
        )
    elif hub == "disciplines":
        sections.append(
            (
                f"Discipline modelling and {kw}",
                f"<p>Discipline pages such as <em>{esc(kw)}</em> focus on how architectural, structural, and MEPF information is authored, coordinated, and delivered at agreed LOD.</p>",
            )
        )
    else:
        sections.append(
            (
                f"Key concepts inside {kw}",
                f"<p>Understanding <strong>{esc(kw)}</strong> usually requires related ideas: Level of Development (LOD), clash detection, federated models, "
                f"COBie/handover data, and — where existing assets are involved — Scan-to-BIM.</p>"
                f"<p>Use this page as a hub node: read the definition, then follow related articles to build topical mastery.</p>",
            )
        )

    sections.append(
        (
            f"How {kw} relates to Scan-to-BIM",
            f"<p>{esc(BRAND)} centres on Scan-to-BIM education because reality capture is often the bridge between the physical asset and trustworthy BIM. "
            f"Even when a query like <em>{esc(kw)}</em> is broader than scanning, accurate as-builts and point-cloud workflows frequently sit upstream or downstream of the work.</p>",
        )
    )

    sections.append(
        (
            "Best practices checklist",
            f"<ul>"
            f"<li>Define purpose, LOD, and tolerance before modelling starts.</li>"
            f"<li>Write requirements into a BEP / exchange information requirements.</li>"
            f"<li>Keep naming, coordinates, and CDE status codes consistent.</li>"
            f"<li>QA against source data (drawings or point clouds) with documented checks.</li>"
            f"<li>Link related concepts — treat {esc(kw)} as part of a semantic network, not an isolated buzzword.</li>"
            f"</ul>",
        )
    )

    sections.append(
        (
            f"Common mistakes around {kw}",
            f"<ul>"
            f"<li>Buying software without a delivery standard or LOD matrix.</li>"
            f"<li>Over-modelling elements that do not support a decision.</li>"
            f"<li>Skipping QA against point clouds or design inputs.</li>"
            f"<li>Treating {esc(kw)} as marketing language instead of a defined workflow.</li>"
            f"</ul>",
        )
    )

    # FAQ block
    faq_html = (
        f"<div class='faq'>"
        f"<details open><summary>What does {esc(kw)} mean in construction?</summary>"
        f"<p>{esc(title)} refers to practices and information models used to plan, design, build, or document assets more reliably. "
        f"Exact scope depends on project stage and the employer’s information requirements.</p></details>"
        f"<details><summary>Is {esc(kw)} the same as Scan-to-BIM?</summary>"
        f"<p>Not always. Scan-to-BIM is the point-cloud-to-model pathway. <em>{esc(kw)}</em> may be broader (services, dimensions, software, or definitions) "
        f"but often intersects with reality capture on renovation and as-built projects.</p></details>"
        f"<details><summary>How do I learn {esc(kw)} next?</summary>"
        f"<p>Read the related articles in this hub, then review the Scan-to-BIM and BIM Fundamentals hubs on {esc(BRAND)} for connected concepts.</p></details>"
        f"</div>"
    )
    sections.append((f"FAQs about {kw}", faq_html))

    return sections


def layout(title: str, description: str, canonical: str, body: str, schema: str = "", active: str = "") -> str:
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
  <meta property="og:type" content="article" />
  <link rel="preconnect" href="https://fonts.googleapis.com" />
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
  <link href="https://fonts.googleapis.com/css2?family=Literata:opsz,wght@7..72,500;7..72,600;7..72,700&family=Sora:wght@400;500;600;700&display=swap" rel="stylesheet" />
  <link rel="stylesheet" href="/assets/css/pedia.css" />
  {schema}
</head>
<body>
  <a class="skip" href="#main">Skip to content</a>
  <header class="top">
    <div class="wrap bar">
      <a class="logo" href="/">{esc(BRAND)}</a>
      <nav class="nav">
        <a href="/hubs/scan-to-bim.html">Scan-to-BIM</a>
        <a href="/hubs/bim-core.html">BIM</a>
        <a href="/hubs/project-controls.html">4D–7D</a>
        <a href="/glossary/index.html">Glossary</a>
        <a href="/contact.html">Contact</a>
      </nav>
    </div>
  </header>
  <main id="main" class="wrap">
{body}
  </main>
  <footer class="site-foot">
    <div class="wrap">
      <p><strong>{esc(BRAND)}</strong> — {esc(TAGLINE)}</p>
      <p class="tiny">Educational pedia for maximum topical coverage across Scan-to-BIM, BIM services, digital twins, and project controls. Semantic pages interlink by hub.</p>
    </div>
  </footer>
  <script src="/assets/js/pedia.js"></script>
</body>
</html>
"""


def build_css() -> None:
    css = """
:root {
  --ink: #10243a;
  --muted: #4d647a;
  --paper: #eef4f8;
  --card: #ffffff;
  --line: #cfdbe6;
  --accent: #0b6e6a;
  --accent-2: #1d4f91;
  --deep: #0a2438;
  --max: 1080px;
  --font-display: "Literata", Georgia, serif;
  --font-body: "Sora", system-ui, sans-serif;
}
* { box-sizing: border-box; }
html { scroll-behavior: smooth; }
body {
  margin: 0;
  font-family: var(--font-body);
  color: var(--ink);
  background:
    radial-gradient(900px 420px at 100% -10%, rgba(11,110,106,.12), transparent 55%),
    radial-gradient(700px 380px at -10% 20%, rgba(29,79,145,.10), transparent 50%),
    linear-gradient(180deg, #e7eef5, var(--paper));
  line-height: 1.65;
}
a { color: var(--accent); }
a:hover { color: var(--accent-2); }
.skip { position:absolute; left:-999px; }
.skip:focus { left: 12px; top: 12px; background: #fff; padding: 8px; z-index: 9; }
.wrap { width: min(var(--max), calc(100% - 32px)); margin-inline: auto; }
.top {
  position: sticky; top: 0; z-index: 20;
  backdrop-filter: blur(10px);
  background: rgba(238,244,248,.92);
  border-bottom: 1px solid var(--line);
}
.bar { display:flex; align-items:center; justify-content:space-between; min-height:64px; gap:16px; }
.logo {
  font-family: var(--font-display);
  font-weight: 700; font-size: 1.15rem; color: var(--deep); text-decoration: none;
}
.nav { display:flex; flex-wrap:wrap; gap:14px; }
.nav a { text-decoration:none; color: var(--muted); font-size: .9rem; font-weight: 600; }
.nav a:hover { color: var(--accent); }
.hero {
  padding: 56px 0 28px;
  border-bottom: 1px solid var(--line);
  margin-bottom: 28px;
}
.hero h1 {
  font-family: var(--font-display);
  font-size: clamp(2rem, 5vw, 3.4rem);
  line-height: 1.08; margin: 0 0 12px; color: var(--deep);
  max-width: 16ch;
}
.hero p { max-width: 62ch; color: var(--muted); font-size: 1.05rem; }
.kicker {
  text-transform: uppercase; letter-spacing: .14em; font-size: .72rem;
  color: var(--accent); font-weight: 700; margin: 0 0 10px;
}
.grid { display:grid; gap: 14px; }
@media (min-width: 800px) {
  .grid.hubs { grid-template-columns: repeat(2, 1fr); }
  .grid.cards { grid-template-columns: repeat(3, 1fr); }
  .article-layout { grid-template-columns: 1fr 280px; align-items: start; }
}
.card, .hub-card, .side {
  background: var(--card);
  border: 1px solid var(--line);
  border-radius: 12px;
  padding: 16px 16px 14px;
}
.hub-card h2, .card h2, .card h3 {
  font-family: var(--font-display);
  margin: 0 0 8px; font-size: 1.25rem; color: var(--deep);
}
.hub-card p, .card p { margin: 0; color: var(--muted); font-size: .92rem; }
.hub-card a, .card a { text-decoration: none; color: inherit; display:block; }
.hub-card:hover, .card:hover { border-color: rgba(15,106,92,.45); }
.meta { color: var(--muted); font-size: .85rem; margin-bottom: 18px; }
.article h1 {
  font-family: var(--font-display);
  font-size: clamp(1.8rem, 3.5vw, 2.6rem);
  line-height: 1.15; margin: 8px 0 10px; color: var(--deep);
}
.article h2 {
  font-family: var(--font-display);
  font-size: 1.35rem; margin: 32px 0 10px; color: var(--deep);
  border-top: 1px solid var(--line); padding-top: 22px;
}
.article h2:first-of-type { border-top: 0; padding-top: 0; }
.article p { font-size: 1.02rem; }
.article ul, .article ol { color: var(--ink); }
.article table {
  width: 100%; border-collapse: collapse; margin: 12px 0 8px;
  font-size: .92rem; background: var(--card);
}
.article th, .article td { border: 1px solid var(--line); padding: 8px 10px; text-align: left; }
.article th { background: #e8f3f0; }
.crumbs { font-size: .85rem; color: var(--muted); margin: 22px 0 8px; }
.crumbs a { color: var(--muted); }
.toc { list-style: none; padding: 0; margin: 0; display: grid; gap: 8px; }
.toc a { text-decoration: none; color: var(--ink); font-size: .88rem; }
.side h2 { font-family: var(--font-display); font-size: 1rem; margin: 0 0 10px; }
.related { list-style: none; padding: 0; margin: 0; display: grid; gap: 8px; }
.related a { text-decoration: none; color: var(--ink); font-size: .9rem; }
.related span { display:block; color: var(--muted); font-size: .75rem; }
.faq details { border-bottom: 1px solid var(--line); padding: 12px 0; }
.faq summary { cursor: pointer; font-weight: 600; }
.searchbox {
  display:flex; gap: 8px; margin: 18px 0 8px; flex-wrap: wrap;
}
.searchbox input {
  flex: 1; min-width: 220px; border: 1px solid var(--line); border-radius: 10px;
  padding: 12px 14px; font: inherit; background: var(--card);
}
.btn {
  display:inline-flex; align-items:center; justify-content:center;
  background: var(--accent); color: #fff; border:0; border-radius: 999px;
  padding: 12px 18px; font-weight: 700; text-decoration: none; font: inherit;
}
.btn:hover { background: #0c574c; color: #fff; }
.site-foot {
  margin-top: 56px; border-top: 1px solid var(--line);
  padding: 28px 0 40px; color: var(--muted); font-size: .9rem;
}
.tiny { font-size: .8rem; }
.list-plain { list-style: none; padding: 0; margin: 0; display: grid; gap: 8px; }
.list-plain a { text-decoration: none; color: var(--ink); }
.list-plain small { color: var(--muted); }
.form { display:grid; gap: 12px; max-width: 520px; }
.form input, .form textarea {
  width: 100%; border: 1px solid var(--line); border-radius: 10px;
  padding: 12px; font: inherit; background: var(--card);
}
"""
    (ROOT / "assets/css/pedia.css").write_text(css)


def build_js() -> None:
    (ROOT / "assets/js/pedia.js").write_text(
        """
(function(){
  const input = document.querySelector('[data-pedia-search]');
  const items = [...document.querySelectorAll('[data-search-item]')];
  if (!input || !items.length) return;
  input.addEventListener('input', () => {
    const q = input.value.trim().toLowerCase();
    items.forEach(el => {
      const hay = (el.getAttribute('data-search-item') || '').toLowerCase();
      el.style.display = !q || hay.includes(q) ? '' : 'none';
    });
  });
})();
"""
    )


def faq_schema(keyword: str) -> str:
    title = keyword[0].upper() + keyword[1:]
    data = {
        "@context": "https://schema.org",
        "@type": "FAQPage",
        "mainEntity": [
            {
                "@type": "Question",
                "name": f"What does {keyword} mean in construction?",
                "acceptedAnswer": {
                    "@type": "Answer",
                    "text": f"{title} refers to practices and information models used to plan, design, build, or document assets more reliably.",
                },
            },
            {
                "@type": "Question",
                "name": f"Is {keyword} the same as Scan-to-BIM?",
                "acceptedAnswer": {
                    "@type": "Answer",
                    "text": f"Not always. Scan-to-BIM is the point-cloud-to-model pathway. {keyword} may be broader but often intersects with reality capture.",
                },
            },
        ],
    }
    article = {
        "@context": "https://schema.org",
        "@type": "Article",
        "headline": f"{title} — explained",
        "author": {"@type": "Organization", "name": BRAND},
        "publisher": {"@type": "Organization", "name": BRAND, "url": DOMAIN},
        "mainEntityOfPage": f"{DOMAIN}/wiki/{''}",
        "description": f"Educational guide to {keyword} from {BRAND}.",
    }
    return (
        f'<script type="application/ld+json">{json.dumps(data)}</script>\n'
        f'<script type="application/ld+json">{json.dumps(article)}</script>'
    )


def write_article(page: dict) -> None:
    kw = page["keyword"]
    slug = page["slug"]
    hub = page["hub"]
    hub_meta = HUB_META[hub]
    title_case = kw[0].upper() + kw[1:]
    sections = article_sections(page)
    related = related_for(page)

    toc = "".join(
        f'<li><a href="#s{i}">{esc(re.sub("<[^>]+>", "", h))}</a></li>' for i, (h, _) in enumerate(sections)
    )
    body_sections = []
    for i, (h, body) in enumerate(sections):
        body_sections.append(f'<h2 id="s{i}">{esc(h)}</h2>\n{body}')

    rel_html = "".join(
        f'<li><a href="/wiki/{esc(r["slug"])}.html">{esc(r["keyword"])}<span>{r["vol"]:,}/mo · {esc(r["comp"])}</span></a></li>'
        for r in related
    )

    description = (
        f"Learn what {kw} means, why it matters, how it works, and how it connects to Scan-to-BIM. "
        f"Educational guide by {BRAND}."
    )[:158]

    schema = faq_schema(kw).replace(
        f'"mainEntityOfPage": "{DOMAIN}/wiki/"',
        f'"mainEntityOfPage": "{DOMAIN}/wiki/{slug}.html"',
    )

    body = f"""
    <p class="crumbs"><a href="/">Pedia</a> · <a href="/hubs/{esc(hub)}.html">{esc(hub_meta['title'])}</a> · {esc(kw)}</p>
    <div class="grid article-layout article">
      <article>
        <p class="kicker">Semantic article · {page['vol']:,} avg monthly searches · {esc(page['comp'])} competition</p>
        <h1>{esc(title_case)}</h1>
        <p class="meta">Part of the <a href="/hubs/{esc(hub)}.html">{esc(hub_meta['title'])}</a> hub on {esc(BRAND)}.</p>
        {''.join(body_sections)}
      </article>
      <aside class="side">
        <h2>On this page</h2>
        <ul class="toc">{toc}</ul>
        <h2 style="margin-top:18px">Related</h2>
        <ul class="related">{rel_html}</ul>
        <p style="margin-top:16px"><a class="btn" href="/contact.html">Ask {esc(BRAND)}</a></p>
      </aside>
    </div>
"""
    html_out = layout(
        title=f"{title_case} | {BRAND} Pedia",
        description=description,
        canonical=f"{DOMAIN}/wiki/{slug}.html",
        body=body,
        schema=schema,
    )
    (ROOT / "wiki" / f"{slug}.html").write_text(html_out)


def write_hub(hub: str, pages: list[dict]) -> None:
    meta = HUB_META[hub]
    pages = sorted(pages, key=lambda x: (-x["vol"], x["keyword"].lower()))
    items = "".join(
        f'<li data-search-item="{esc(p["keyword"])}"><a href="/wiki/{esc(p["slug"])}.html">'
        f'<strong>{esc(p["keyword"])}</strong> <small>{p["vol"]:,}/mo · {esc(p["comp"])}</small></a></li>'
        for p in pages
    )
    body = f"""
    <section class="hero">
      <p class="kicker">Hub</p>
      <h1>{esc(meta['title'])}</h1>
      <p>{esc(meta['blurb'])} {len(pages)} semantic articles in this hub, interlinked for topical authority.</p>
      <div class="searchbox">
        <input data-pedia-search type="search" placeholder="Filter articles in this hub…" />
      </div>
    </section>
    <ul class="list-plain">{items}</ul>
"""
    html_out = layout(
        title=f"{meta['title']} Hub | {BRAND}",
        description=f"{meta['blurb']} Explore {len(pages)} educational pages on {BRAND}.",
        canonical=f"{DOMAIN}/hubs/{hub}.html",
        body=body,
    )
    (ROOT / "hubs" / f"{hub}.html").write_text(html_out)


def write_home(by_hub: dict) -> None:
    hub_cards = []
    for hub, meta in HUB_META.items():
        count = len(by_hub.get(hub, []))
        if not count:
            continue
        hub_cards.append(
            f'<a class="hub-card" href="/hubs/{hub}.html"><h2>{esc(meta["title"])}</h2>'
            f'<p>{esc(meta["blurb"])} <strong>{count} articles</strong>.</p></a>'
        )
    top = sorted(PAGES, key=lambda x: -x["vol"])[:30]
    top_html = "".join(
        f'<a class="card" href="/wiki/{esc(p["slug"])}.html"><h3>{esc(p["keyword"])}</h3>'
        f'<p>{p["vol"]:,} monthly searches · {esc(p["comp"])} competition</p></a>'
        for p in top
    )
    body = f"""
    <section class="hero">
      <p class="kicker">Knowledge pedia</p>
      <h1>{esc(BRAND)}</h1>
      <p>{esc(TAGLINE)}. A Wikipedia-style library of semantic pages covering every major keyword in our Scan-to-BIM and BIM scope — definitions, workflows, FAQs, and dense internal links for topical authority.</p>
      <p><a class="btn" href="/hubs/scan-to-bim.html">Start with Scan-to-BIM</a>
         <a class="btn" style="background:#1d4f91;margin-left:8px" href="/glossary/index.html">Open glossary</a></p>
    </section>
    <h2 class="kicker">Topic hubs</h2>
    <div class="grid hubs" style="margin-bottom:36px">{''.join(hub_cards)}</div>
    <h2 class="kicker">Highest-demand articles</h2>
    <div class="grid cards">{top_html}</div>
"""
    schema = f"""
<script type="application/ld+json">
{json.dumps({
  "@context": "https://schema.org",
  "@type": "WebSite",
  "name": BRAND,
  "url": DOMAIN,
  "description": TAGLINE,
  "potentialAction": {
    "@type": "SearchAction",
    "target": DOMAIN + "/glossary/index.html?q={search_term_string}",
    "query-input": "required name=search_term_string"
  }
})}
</script>
<script type="application/ld+json">
{json.dumps({
  "@context": "https://schema.org",
  "@type": "Organization",
  "name": BRAND,
  "url": DOMAIN,
  "description": TAGLINE
})}
</script>
"""
    html_out = layout(
        title=f"{BRAND} | Scan-to-BIM & BIM Knowledge Pedia",
        description=TAGLINE + f" {len(PAGES)} semantic articles for maximum keyword coverage.",
        canonical=f"{DOMAIN}/",
        body=body,
        schema=schema,
    )
    (ROOT / "index.html").write_text(html_out)


def write_glossary(pages: list[dict]) -> None:
    pages = sorted(pages, key=lambda x: x["keyword"].lower())
    # include all pages as glossary index for max findability
    all_pages = sorted(PAGES, key=lambda x: x["keyword"].lower())
    items = "".join(
        f'<li data-search-item="{esc(p["keyword"])}"><a href="/wiki/{esc(p["slug"])}.html">{esc(p["keyword"])} '
        f'<small>{p["vol"]:,}/mo</small></a></li>'
        for p in all_pages
    )
    body = f"""
    <section class="hero">
      <p class="kicker">A–Z</p>
      <h1>Glossary &amp; article index</h1>
      <p>Every semantic page on {esc(BRAND)} — filter by keyword. Built from Google Keyword Planner demand data for maximum coverage.</p>
      <div class="searchbox"><input data-pedia-search type="search" placeholder="Search {len(all_pages)} articles…" /></div>
    </section>
    <ul class="list-plain">{items}</ul>
"""
    (ROOT / "glossary/index.html").write_text(
        layout(
            title=f"Glossary & Article Index | {BRAND}",
            description=f"A–Z index of {len(all_pages)} BIM and Scan-to-BIM educational articles.",
            canonical=f"{DOMAIN}/glossary/index.html",
            body=body,
        )
    )


def write_contact() -> None:
    body = f"""
    <section class="hero">
      <p class="kicker">Contact</p>
      <h1>Ask {esc(BRAND)}</h1>
      <p>Questions about Scan-to-BIM, LOD, or a topic in the pedia? Send a note — educational first, services when you need delivery capacity.</p>
    </section>
    <form class="form" data-lead-form onsubmit="event.preventDefault(); this.querySelector('.ok').style.display='block'; this.reset();">
      <div class="ok" style="display:none;padding:10px;border:1px solid #0f6a5c;border-radius:8px;background:#e8f3f0">Thanks — message captured in this preview build.</div>
      <label>Name<input name="name" required /></label>
      <label>Email<input name="email" type="email" required /></label>
      <label>Topic / keyword<input name="topic" placeholder="e.g. scan to bim workflow" /></label>
      <label>Message<textarea name="message" rows="5" required></textarea></label>
      <button class="btn" type="submit">Send</button>
    </form>
"""
    (ROOT / "contact.html").write_text(
        layout(
            title=f"Contact | {BRAND}",
            description=f"Contact {BRAND} about Scan-to-BIM education or delivery.",
            canonical=f"{DOMAIN}/contact.html",
            body=body,
        )
    )


def write_robots_sitemap() -> None:
    (ROOT / "robots.txt").write_text(f"User-agent: *\nAllow: /\n\nSitemap: {DOMAIN}/sitemap.xml\n")
    urls = [
        f"  <url><loc>{DOMAIN}/</loc><changefreq>daily</changefreq><priority>1.0</priority></url>",
        f"  <url><loc>{DOMAIN}/glossary/index.html</loc><changefreq>weekly</changefreq><priority>0.9</priority></url>",
        f"  <url><loc>{DOMAIN}/contact.html</loc><changefreq>monthly</changefreq><priority>0.6</priority></url>",
    ]
    for hub in HUB_META:
        if any(p["hub"] == hub for p in PAGES):
            urls.append(
                f"  <url><loc>{DOMAIN}/hubs/{hub}.html</loc><changefreq>weekly</changefreq><priority>0.9</priority></url>"
            )
    for p in PAGES:
        urls.append(
            f"  <url><loc>{DOMAIN}/wiki/{p['slug']}.html</loc><changefreq>monthly</changefreq><priority>0.8</priority></url>"
        )
    (ROOT / "sitemap.xml").write_text(
        '<?xml version="1.0" encoding="UTF-8"?>\n'
        '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n'
        + "\n".join(urls)
        + "\n</urlset>\n"
    )
    (ROOT / "llms.txt").write_text(
        f"""# {BRAND}

> {TAGLINE}

## Hubs
"""
        + "\n".join(f"- {DOMAIN}/hubs/{h}.html — {m['title']}" for h, m in HUB_META.items())
        + f"""

## Index
- {DOMAIN}/glossary/index.html — full A–Z of semantic articles
- {DOMAIN}/sitemap.xml

## Brand
Do not attribute content to HMX. Publisher is {BRAND}.
"""
    )


def main() -> None:
    build_css()
    build_js()
    by_hub: dict[str, list] = defaultdict(list)
    for p in PAGES:
        by_hub[p["hub"]].append(p)
        write_article(p)
    for hub, pages in by_hub.items():
        write_hub(hub, pages)
    write_home(by_hub)
    write_glossary(by_hub.get("glossary", []))
    write_contact()
    write_robots_sitemap()
    print(f"Built {len(PAGES)} wiki articles across {len(by_hub)} hubs at {ROOT}")


if __name__ == "__main__":
    main()
