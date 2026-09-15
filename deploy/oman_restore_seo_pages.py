#!/usr/bin/env python3
"""Restore deleted Oman SEO pages and apply title / visa / interlink updates.

Runs on the Hostinger VPS against /home/setupinoman/public_html.
Does not add 301s for the restored slugs. External content links are
government domains only (.gov.om).
"""
from __future__ import annotations

import json
import re
import shutil
import subprocess
from datetime import date
from pathlib import Path

ROOT = Path("/home/setupinoman/public_html")
BACKUP = Path("/home/setupinoman/backups/seo-restore-20260915-1000")
TODAY = "2026-09-15"
ORG_ID = "https://setupinoman.com/#organization"
SITE_ID = "https://setupinoman.com/#website"

NAV_NEEDLE = (
    '<a href="/company-formation-in-oman/">Formation route</a>'
    '<a href="/company-formation-cost-in-oman/">Packages and quotation</a>'
)
NAV_REPL = (
    '<a href="/company-formation-in-oman/">Formation route</a>'
    '<a href="/how-to-register-a-company-in-oman-online/">Register a company online</a>'
    '<a href="/business-licenses-in-oman/">Business licenses</a>'
    '<a href="/company-formation-cost-in-oman/">Packages and quotation</a>'
)
ROUTE_NEEDLE = '"/company-formation-in-oman/","/company-formation-cost-in-oman/"'
ROUTE_REPL = (
    '"/company-formation-in-oman/","/how-to-register-a-company-in-oman-online/",'
    '"/business-licenses-in-oman/","/company-formation-cost-in-oman/"'
)

ICON_DOC = (
    '<span class="icon-box"><svg class="icon" viewBox="0 0 24 24" aria-hidden="true">'
    '<path d="M6 3h8l4 4v14H6z"/><path d="M14 3v5h5M9 13h6M9 17h6"/></svg></span>'
)
ICON_BANK = (
    '<span class="icon-box"><svg class="icon" viewBox="0 0 24 24" aria-hidden="true">'
    '<path d="m3 9 9-5 9 5M5 10h14M6 10v8M10 10v8M14 10v8M18 10v8M4 21h16"/></svg></span>'
)
ICON_ROUTE = (
    '<span class="icon-box"><svg class="icon" viewBox="0 0 24 24" aria-hidden="true">'
    '<path d="M5 18C8 8 16 16 19 6"/><circle cx="5" cy="18" r="2"/>'
    '<circle cx="19" cy="6" r="2"/></svg></span>'
)


def once(hay: str, needle: str, repl: str, label: str, count: int | None = 1) -> str:
    found = hay.count(needle)
    if count is None:
        if found < 1:
            raise SystemExit(f"{label}: expected at least 1 occurrence, found {found}")
        return hay.replace(needle, repl)
    if found != count:
        raise SystemExit(f"{label}: expected {count} occurrence(s), found {found}")
    return hay.replace(needle, repl, count)


def replace_all_present(hay: str, needle: str, repl: str) -> str:
    if needle not in hay:
        return hay
    return hay.replace(needle, repl)


def org_graph() -> list[dict]:
    return [
        {
            "@type": ["LocalBusiness", "Organization"],
            "@id": ORG_ID,
            "name": "Setup in Oman",
            "url": "https://setupinoman.com/",
            "logo": "https://setupinoman.com/wp-content/uploads/2026/02/Setup-in-Oman-Logo.webp",
            "email": "info@setupinoman.com",
            "telephone": ["+96895963381", "+96824488381"],
            "areaServed": {"@type": "Country", "name": "Oman"},
            "sameAs": [
                "https://maps.app.goo.gl/gqqoMwG95dHXuNpL9",
                "https://www.trustindex.io/reviews/setupinoman.com",
            ],
            "address": {
                "@type": "PostalAddress",
                "streetAddress": "Office 505, Building 1532, Road 3519, Block 235",
                "addressLocality": "Al-Khuwair, Muscat",
                "addressCountry": "OM",
            },
            "legalName": "Smart Financial Audit and Trading SPC",
            "founder": {"@id": "https://setupinoman.com/#founder"},
        },
        {
            "@type": "WebSite",
            "@id": SITE_ID,
            "url": "https://setupinoman.com/",
            "name": "Setup in Oman",
            "publisher": {"@id": ORG_ID},
        },
        {
            "@type": "Person",
            "@id": "https://setupinoman.com/#founder",
            "name": "Muhammad Waqas Akram",
            "jobTitle": "Founder and Senior Sales Consultant",
            "worksFor": {"@id": ORG_ID},
        },
    ]


def ld_script(extra: list[dict]) -> str:
    payload = {"@context": "https://schema.org", "@graph": org_graph() + extra}
    return (
        '<script type="application/ld+json">'
        + json.dumps(payload, ensure_ascii=True, separators=(",", ":"))
        + "</script>"
    )


def card(icon: str, title: str, blurb: str, href: str, cta: str) -> str:
    return (
        f'<article class="card">{icon}<h3>{title}</h3><p>{blurb}</p>'
        f'<a class="text-link" href="{href}">{cta} <span aria-hidden="true">→</span></a></article>'
    )


def related_block(cards: str) -> str:
    return (
        '<section class="section related-guides" id="section-4">'
        '<div class="section-heading"><p class="eyebrow">Related guides</p>'
        "<h2>Continue with the part of the decision that changes your scope</h2></div>"
        f'<div class="cards cards-compact">{cards}</div></section>'
    )


def source_note(html: str) -> str:
    return f'<aside class="source-note"><strong>Source and review note.</strong> {html}</aside>'


def sidebar(links: list[tuple[str, str]]) -> str:
    items = "".join(f'<a href="{href}">{label}</a>' for href, label in links)
    return (
        '<aside class="guide-sidebar"><p class="eyebrow">Make this guide yours</p>'
        f'<nav aria-label="Guide sections">{items}</nav>'
        '<div class="sidebar-help"><strong>A question about your case?</strong>'
        '<a href="/contact/?service=formation#quote">Talk it through with us ↗</a></div>'
        '<button type="button" class="guide-action" data-copy-guide>Copy guide link</button></aside>'
    )


def mobile_index(links: list[tuple[str, str]]) -> str:
    items = "".join(f'<a href="{href}">{label}</a>' for href, label in links)
    n = len(links)
    return (
        f'<details class="mobile-guide-index"><summary>In this guide <span>{n} sections</span></summary>'
        f'<nav aria-label="Mobile guide sections">{items}</nav></details>'
    )


REGISTER_LINKS = [
    ("#section-1", "Online registration in Oman"),
    ("#why-online", "Why register a company online"),
    ("#section-2", "Step-by-step process"),
    ("#entities", "Business structures"),
    ("#timeframe", "How long it takes"),
    ("#mistakes", "Common mistakes"),
    ("#section-3", "Common questions"),
    ("#section-4", "Related guides"),
    ("#quote", "Start a conversation"),
]

LICENSE_LINKS = [
    ("#section-1", "What a business license is"),
    ("#license-types", "Types of licenses"),
    ("#section-2", "How to obtain a license"),
    ("#documents", "Documents required"),
    ("#section-3", "Common questions"),
    ("#section-4", "Related guides"),
    ("#quote", "Start a conversation"),
]


def register_inner() -> str:
    return r"""
      <section class="section" id="section-1"><div class="answer-box"><p class="eyebrow">Direct answer</p><h2>How do you register a company in Oman online?</h2><p>You file the commercial registration through the Oman Business Platform, the official digital service of the Ministry of Commerce, Industry and Investment Promotion (MoCIIP). The platform used to be branded Invest Easy. Most of the file is electronic. Signatures, banking and residence steps often still need a person in Oman. Formation packages from OMR 980. Our usual estimate for the registration stage is 7 to 10 days from a complete file.</p></div>
    <p>If you are looking to set up an LLC, a single person company (SPC), a branch office or a free-zone company, this page is the online company registration process in Oman: the account, the structure, the trade name, the documents, the fees, the commercial registration (CR), tax, the bank and any extra licences. The ordered mainland sequence, with what a CR does and does not let you do, sits on our <a href="/company-formation-in-oman/">company formation in Oman</a> guide. Package prices sit on <a href="/company-formation-cost-in-oman/">company formation cost in Oman</a>.</p>
    <p>The old Invest Easy address is retired. File through the current official platform at <a href="https://www.business.gov.om" rel="external noopener">business.gov.om</a>. The ministry itself is at <a href="https://tejarah.gov.om" rel="external noopener">tejarah.gov.om</a>. The one-person-company service on the national portal is at <a href="https://gov.om/en/w/apply-for-commercial-registration-for-one-person-company" rel="external noopener">gov.om</a>.</p>
  </section>
      <section class="section" id="why-online"><div class="section-heading"><p class="eyebrow">Why file online</p><h2>Why register a company online in Oman?</h2><p>Online filing is the normal route, not a shortcut. It is faster than a paper counter, it can be started from abroad, and you can see the file move. It does not remove the stages that still belong to a bank, a municipality or the Royal Oman Police.</p></div>
    <ul class="check-list text-list">
      <li><strong>Faster registration process.</strong> A complete electronic file avoids courier loops. Our usual estimate is 7 to 10 days for the CR stage, not a guaranteed 3 to 7 days.</li>
      <li><strong>Convenience and accessibility.</strong> Foreign investors can prepare and submit most of the file remotely. Some later steps still need attendance in Oman.</li>
      <li><strong>Cost-effective.</strong> Government fees are the government fees. Online filing does not waive them, and it does not replace a written quotation for professional work.</li>
      <li><strong>Transparency and tracking.</strong> The Oman Business Platform shows the status of the application. Alerts are useful; they are not an approval.</li>
    </ul>
    <div class="decision-boundary"><strong>What online filing does not mean</strong><p>Registering a company online does not open a bank account, issue residence, or finish every activity licence. Those are separate applications. See <a href="/corporate-bank-account-in-oman/">corporate bank account in Oman</a>, <a href="/investor-visa-in-oman/">investor visa in Oman</a> and <a href="/business-licenses-in-oman/">business licenses in Oman</a>.</p></div>
  </section>
      <section class="section" id="section-2"><div class="section-heading"><p class="eyebrow">The process</p><h2>Step-by-step process to register a company in Oman online</h2><p>This is the sequence the system actually runs. Steps 1 to 6 produce the commercial registration. Steps 7 to 9 are what turns a registered company into one that can tax-register, bank and, where required, hold an extra licence.</p></div>
    <ol class="steps">
      <li><span>01</span><div><h3>Step 1: Create an account on the Oman Business Platform</h3><p>Open an account at <a href="https://www.business.gov.om" rel="external noopener">business.gov.om</a>. Residents typically use a national identity login. Foreign investors register with the details the platform asks for. The old inveseasy.gov.om address should not be used.</p></div></li>
      <li><span>02</span><div><h3>Step 2: Choose a business structure</h3><p>Match the legal form to the owners, not to a slogan. One individual owner points to an SPC. Two or more point to an LLC. A foreign parent contracting in its own name points to a branch. Free-zone companies sit under a different regime; we form mainland companies and will say so. Compare the three mainland forms on <a href="/llc-versus-spc-versus-branch/">LLC vs SPC vs branch</a>.</p></div></li>
      <li><span>03</span><div><h3>Step 3: Reserve a trade name</h3><p>Enter preferred names on the platform and check they follow Omani commercial-names rules. Approval is not instant in every case. Bring three options. The word Oman in a name is generally reserved for joint stock companies.</p></div></li>
      <li><span>04</span><div><h3>Step 4: Upload required documents</h3><p>Typical uploads: passport copies of shareholders and the authorised manager; the constitutive contract generated in the process; a registered address; and, where a corporate shareholder is involved, attested parent documents translated into Arabic. A capital-deposit certificate is not a general statutory requirement for a mainland LLC or SPC. Sector files are extra when the activity is regulated. The full list is on our <a href="/formation-and-bank-document-checklist/">document checklist</a>.</p></div></li>
      <li><span>05</span><div><h3>Step 5: Pay registration fees</h3><p>Platform fees vary by legal form and service. Pay through the methods the platform offers. Our professional packages start at OMR 980 for an SPC with one-year investor residence and OMR 1,510 for a two-partner LLC. Those figures are not the government fee line on its own.</p></div></li>
      <li><span>06</span><div><h3>Step 6: Obtain the commercial registration (CR) certificate</h3><p>When the ministry accepts the file, the company is issued a CR number. That is the end of online company registration. It proves the company exists. It is not, on its own, permission to trade in every activity, open a bank account, or live in Oman.</p></div></li>
      <li><span>07</span><div><h3>Step 7: Register for taxation and VAT compliance</h3><p>Every CR holder registers with the Oman Tax Authority at <a href="https://tms.taxoman.gov.om/portal/" rel="external noopener">tms.taxoman.gov.om</a>. VAT at 5% applies once the published threshold is reached; it is not automatic at incorporation. Detail sits on <a href="/corporate-tax-for-an-oman-company/">corporate tax</a> and <a href="/vat-registration-and-compliance/">VAT registration</a>.</p></div></li>
      <li><span>08</span><div><h3>Step 8: Open a corporate bank account</h3><p>Use the CR and the company file to apply. Banks decide. We prepare and submit; we do not open the account. See <a href="/corporate-bank-account-in-oman/">how to open a corporate bank account in Oman</a>.</p></div></li>
      <li><span>09</span><div><h3>Step 9: Apply for business licenses if required</h3><p>Some activities need a further licence after the CR: industrial, tourism, health, education, media, agriculture, mining or energy. Those sit with the sector ministry, not only with MoCIIP. The types and the ministries are on <a href="/business-licenses-in-oman/">business licenses in Oman</a>.</p></div></li>
    </ol>
    <div class="decision-boundary"><strong>What this sequence does not promise</strong><p>Steps 7 to 9 are applications to other parties. We can prepare them. We cannot commit the Tax Authority, a bank, a municipality or a sector regulator to a date.</p></div>
  </section>
      <section class="section" id="entities"><div class="section-heading"><p class="eyebrow">Legal forms</p><h2>Types of business entities you can register online in Oman</h2><p>The table matches what the law allows today, not the older 70% foreign-ownership rule. Royal Decree 50/2019 allows 100% foreign ownership in most mainland activities, with a published negative list of restricted ones. Confirm your activity on <a href="/foreign-ownership-and-restricted-activities/">foreign ownership and restricted activities</a>.</p></div>
    <div class="table-wrap" tabindex="0" aria-label="Scrollable table of Oman business structures"><table><thead><tr><th scope="col">Business type</th><th scope="col">Ownership</th><th scope="col">Best for</th></tr></thead><tbody>
      <tr><th scope="row">Limited liability company (LLC)</th><td>100% foreign ownership in most open activities; two or more shareholders</td><td>SMEs and general businesses with partners</td></tr>
      <tr><th scope="row">Single person company (SPC)</th><td>100% owned by one person, including a foreign individual in open activities</td><td>A sole founder who wants limited liability</td></tr>
      <tr><th scope="row">Branch office</th><td>Fully owned by the foreign parent; no separate legal personality</td><td>A parent that wants to contract in its own name</td></tr>
      <tr><th scope="row">Free zone company</th><td>100% foreign ownership under the zone's own rules</td><td>Trading, logistics and manufacturing inside a zone. We do not form free-zone companies; comparison is on <a href="/omans-free-zones-your-gateway-to-global-trade/">mainland or free zone</a></td></tr>
    </tbody></table></div>
    <p>Older articles still say an LLC needs an Omani partner holding 30%. That was the pre-2019 position for many activities. Do not budget against it unless your activity is on the restricted list.</p>
  </section>
      <section class="section" id="timeframe"><div class="section-heading"><p class="eyebrow">Timing</p><h2>Timeframe for online business registration in Oman</h2><p>Our usual estimate for the commercial-registration stage is 7 to 10 days from a complete file. It is an estimate, not a statutory SLA. Sector approvals, premises permission, banking and residence sit outside that window.</p></div>
    <div class="table-wrap" tabindex="0" aria-label="Scrollable timing table"><table><thead><tr><th scope="col">Process stage</th><th scope="col">What controls the clock</th></tr></thead><tbody>
      <tr><th scope="row">Trade name reservation</th><td>MoCIIP / Oman Business Platform</td></tr>
      <tr><th scope="row">Document submission and verification</th><td>Completeness of the file, attestations, translations</td></tr>
      <tr><th scope="row">Final registration and CR approval</th><td>Ministry of Commerce, Industry and Investment Promotion</td></tr>
      <tr><th scope="row">Tax card, licences, bank, residence</th><td>Other authorities and the bank; not the CR clock</td></tr>
    </tbody></table></div>
  </section>
      <section class="section" id="mistakes"><div class="section-heading"><p class="eyebrow">Avoidable delays</p><h2>Common mistakes during online registration</h2></div>
    <ul class="check-list text-list">
      <li><strong>Submitting incomplete or unattested documents.</strong> Passports, parent-company papers and translations have to match the platform's rules before you press submit.</li>
      <li><strong>Choosing the wrong business structure.</strong> An SPC cannot later pretend it had two founders. Read <a href="/llc-versus-spc-versus-branch/">LLC vs SPC vs branch</a> first.</li>
      <li><strong>Delaying tax registration.</strong> The tax card is what banks and counterparties ask for after the CR.</li>
      <li><strong>Not securing a registered address.</strong> Mainland files need a registered address. Virtual arrangements are scoped in the quotation, not assumed.</li>
      <li><strong>Treating the CR as a licence to trade, a bank account, or a visa.</strong> Those are later files.</li>
    </ul>
  </section>
      <section class="section customer-questions" id="section-3"><div class="section-heading"><p class="eyebrow">Customer questions</p><h2>FAQs for online business registration in Oman</h2><p>Short answers. Where the ministry has not published a number, this page does not invent one.</p></div>
    <div class="faq-list">
      <details><summary>Can a foreigner register a company online in Oman?</summary><div><p>Yes. Foreign investors can file an LLC, an SPC or a branch through the Oman Business Platform for activities that are open under Royal Decree 50/2019. Restricted activities are listed separately. Residence is a later application; see <a href="/investor-visa-in-oman/">investor visa in Oman</a>.</p></div></details>
      <details><summary>How long does it take to register a business online in Oman?</summary><div><p>Our usual estimate is 7 to 10 days for the CR stage from a complete file. Older pages said 3 to 7 days. We will not repeat that as a current commitment.</p></div></details>
      <details><summary>What documents are required for online registration?</summary><div><p>Passport copies of shareholders and the manager, the constitutive documents generated on the platform, a registered address, and attested parent documents if a company is the shareholder. Extra approvals apply for regulated activities. Full list: <a href="/formation-and-bank-document-checklist/">formation and bank document checklist</a>.</p></div></details>
      <details><summary>Do I need a physical office to register my business in Oman?</summary><div><p>You need a registered address on the file. Whether that is a lease, a virtual arrangement or a later municipality inspection depends on the activity. Do not sign a long lease on the strength of a CR number alone.</p></div></details>
      <details><summary>Can I open a bank account before receiving my CR certificate?</summary><div><p>No. Omani banks ask for the commercial registration. Even after the CR, the bank decides. See <a href="/corporate-bank-account-in-oman/">corporate bank account in Oman</a>.</p></div></details>
      <details><summary>Is there a minimum capital to register online?</summary><div><p>There is no general statutory minimum capital for a mainland LLC or SPC. The old OMR 150,000 foreign-capital figure was abolished by Royal Decree 50/2019. Sufficiency still matters in practice, especially for banks.</p></div></details>
      <details><summary>Does online registration give me residency?</summary><div><p>No. Company registration and investor residence are separate decisions. Ordinary company-linked residence packages are OMR 530 for one year and OMR 755 for two, per applicant, when the company already exists. Compare that route with Golden Residency on <a href="/investor-visa-in-oman/">investor visa vs Golden Residency</a>.</p></div></details>
    </div>
  </section>
""" + related_block(
        card(ICON_DOC, "Company formation, stage by stage", "What the CR includes, what it does not, and why applications get rejected.", "/company-formation-in-oman/", "Open the formation guide")
        + card(ICON_DOC, "Which business license you need", "Commercial, industrial, professional, tourism and the sector ministries that issue them.", "/business-licenses-in-oman/", "Open the licenses guide")
        + card(ICON_DOC, "Packages from OMR 980", "SPC and LLC packages with residence options, written scope and payment stages.", "/company-formation-cost-in-oman/", "Review formation cost")
        + card(ICON_BANK, "Prepare the bank file separately", "What Omani banks ask for after the CR, and what no consultant can promise.", "/corporate-bank-account-in-oman/", "Review banking")
        + card(ICON_ROUTE, "Investor visa vs Golden Residency", "Ordinary company-linked residence compared with the ten-year programme.", "/investor-visa-in-oman/", "Compare residence routes")
        + card(ICON_DOC, "LLC, SPC or branch", "Owners, liability and which form the platform should be told to file.", "/llc-versus-spc-versus-branch/", "Compare legal forms")
    ) + source_note(
        "This page restores the URL Google still lists for online company registration in Oman, with the original title and heading. Facts were reviewed on 15 September 2026 against current ministry practice. File through "
        '<a href="https://www.business.gov.om" rel="external noopener">business.gov.om</a> '
        '(Oman Business Platform, formerly Invest Easy), the ministry at '
        '<a href="https://tejarah.gov.om" rel="external noopener">tejarah.gov.om</a>, '
        'the one-person-company service on '
        '<a href="https://gov.om/en/w/apply-for-commercial-registration-for-one-person-company" rel="external noopener">gov.om</a>, '
        'and tax registration at '
        '<a href="https://tms.taxoman.gov.om/portal/" rel="external noopener">tms.taxoman.gov.om</a>. '
        "Older claims of a 3 to 7 day guarantee, a 70% foreign-ownership cap, a general capital deposit, or packages from OMR 500 are not repeated here. Requirements change; case-specific approvals may apply."
    )


def licenses_inner() -> str:
    return r"""
      <section class="section" id="section-1"><div class="answer-box"><p class="eyebrow">Direct answer</p><h2>What is a business license in Oman, and which one do you need?</h2><p>A business license in Oman is the permission to carry on a named activity. The commercial registration proves the company exists. The licence, or the activity coding plus any sector approval, is what lets you actually do the work. MoCIIP issues the commercial file through the Oman Business Platform. Other ministries issue extra licences where the activity is regulated.</p></div>
    <p>All businesses in Oman need a valid legal basis to operate, whether they are an LLC, an SPC, a branch or a free-zone company. For a plain consultancy the CR and the activity code may be enough to start. For factories, clinics, schools, hotels, farms or mines they are not. This guide walks through the types of business licenses in Oman, who issues them, the usual documents, and how to apply.</p>
    <p>Start the company file at <a href="https://www.business.gov.om" rel="external noopener">business.gov.om</a>. The ministry is <a href="https://tejarah.gov.om" rel="external noopener">tejarah.gov.om</a>. If you are still choosing a form, read <a href="/how-to-register-a-company-in-oman-online/">how to register a company in Oman online</a> and <a href="/company-formation-in-oman/">company formation in Oman</a> first.</p>
  </section>
      <section class="section" id="license-types"><div class="section-heading"><p class="eyebrow">License types</p><h2>Types of business licenses in Oman</h2><p>Match the licence to the activity you will invoice for, not to a broad label. Adding an activity later is an amendment, not a footnote.</p></div>
    <h3>1. Commercial license</h3>
    <p>Required for trading, import/export and retail. Typical of general trading companies, wholesalers, supermarkets and e-commerce sellers of ordinary goods. Issued through MoCIIP on the commercial file. Some goods still need a further approval. Import-export detail: <a href="/import-export-company-in-oman/">import export company in Oman</a>.</p>
    <h3>2. Industrial license</h3>
    <p>Required for manufacturing, production and industrial activities, including heavy industry, food processing and construction-material plants. Issued with MoCIIP involvement; environmental and municipal conditions often apply on top.</p>
    <h3>3. Professional license</h3>
    <p>Required for service businesses such as consultancies, legal practices, IT firms and accounting firms. Qualifications and, where they exist, professional-body certificates sit on the file. A dedicated walkthrough is on <a href="/professional-services-licensing-in-oman/">professional services licensing in Oman</a>.</p>
    <h3>4. Tourism license</h3>
    <p>Required for hospitality, travel agencies, tour operators and hotel management. Issued with the Ministry of Heritage and Tourism. Official site: <a href="https://mht.gov.om" rel="external noopener">mht.gov.om</a>.</p>
    <h3>5. Health and medical license</h3>
    <p>Required for hospitals, clinics, pharmacies and medical laboratories. Practitioners need their own professional permissions. Issued with the Ministry of Health: <a href="https://www.moh.gov.om" rel="external noopener">moh.gov.om</a>.</p>
    <h3>6. Educational license</h3>
    <p>Required for schools, universities, training centres and many vocational institutes. Approval sits with the Ministry of Education: <a href="https://moe.gov.om" rel="external noopener">moe.gov.om</a>.</p>
    <h3>7. Media and publishing license</h3>
    <p>Required for advertising, publishing and media production, including broadcast and some digital-media activities. Confirm the current competent authority on <a href="https://gov.om" rel="external noopener">gov.om</a> before you file; media permissions move between units.</p>
    <h3>8. Agricultural and fisheries license</h3>
    <p>Required for farming, fishing and livestock trading. Confirm the current ministry service on <a href="https://gov.om" rel="external noopener">gov.om</a>. Water and environmental conditions often travel with the file.</p>
    <h3>9. Free zone business license</h3>
    <p>Required for companies inside Oman's free zones and special economic zones. The zone, not mainland MoCIIP, is the licensing authority. We form mainland companies. Use <a href="/omans-free-zones-your-gateway-to-global-trade/">mainland or free zone</a> only to compare.</p>
    <h3>10. Mining and energy license</h3>
    <p>Required for oil and gas, renewable energy and mineral extraction. Issued with the Ministry of Energy and Minerals: <a href="https://mem.gov.om" rel="external noopener">mem.gov.om</a>.</p>
    <p>Labour permissions for staff are not a business licence. They sit with the Ministry of Labour at <a href="https://www.mol.gov.om" rel="external noopener">mol.gov.om</a> and on our <a href="/oman-work-visa/">Oman work visa</a> page.</p>
    <div class="decision-boundary"><strong>Why this list exists</strong><p>Operating without the right licence can mean penalties, a frozen file or closure. The CR number on its own will not defend you if the activity needed a sector approval you never obtained.</p></div>
  </section>
      <section class="section" id="section-2"><div class="section-heading"><p class="eyebrow">The process</p><h2>Steps to obtain a business license in Oman</h2><p>Licensing follows company registration. Do not buy a licence path until the legal form and the activity code are settled.</p></div>
    <ol class="steps">
      <li><span>01</span><div><h3>Step 1: Choose the right business structure</h3><p>LLC, SPC, branch or, if you truly need it, a free-zone company. Each form carries different licensing and signatory rules. See <a href="/llc-versus-spc-versus-branch/">LLC vs SPC vs branch</a>.</p></div></li>
      <li><span>02</span><div><h3>Step 2: Reserve a trade name</h3><p>The name must be unique and compliant. Apply through the Oman Business Platform / MoCIIP.</p></div></li>
      <li><span>03</span><div><h3>Step 3: Register the company</h3><p>File the commercial registration, including the constitutive contract, shareholder passports and the registered address. Walkthrough: <a href="/how-to-register-a-company-in-oman-online/">register a company in Oman online</a>.</p></div></li>
      <li><span>04</span><div><h3>Step 4: Obtain necessary approvals</h3><p>Healthcare goes to the Ministry of Health. Travel and hotels go to Heritage and Tourism. Energy and mining go to Energy and Minerals. Education goes to the Ministry of Education. Staff visas go to Labour. Confirm each service on the ministry site linked above or on <a href="https://gov.om" rel="external noopener">gov.om</a>.</p></div></li>
      <li><span>05</span><div><h3>Step 5: Pay licensing fees</h3><p>Fees vary by licence type and activity. They are not the same line as our formation packages from OMR 980. A written quotation should separate ministry charges from professional work.</p></div></li>
      <li><span>06</span><div><h3>Step 6: Receive the business license</h3><p>When the file clears, you hold the permission to operate that activity. Keep it current. An expired licence is not a paperwork detail; it is a compliance failure. Renewal planning: <a href="/annual-company-renewal-and-cost/">annual company renewal and cost</a>.</p></div></li>
    </ol>
  </section>
      <section class="section" id="documents"><div class="section-heading"><p class="eyebrow">Documents</p><h2>Key documents required for a business license in Oman</h2></div>
    <ul class="check-list text-list">
      <li>Passport copies of shareholders and managers</li>
      <li>Lease or other evidence of the registered / operating premises</li>
      <li>Commercial registration certificate once issued</li>
      <li>Feasibility or technical file where industrial or construction licences ask for one</li>
      <li>Professional qualifications for professional licences</li>
      <li>The sector ministry's own forms, for example health, tourism or education</li>
    </ul>
    <p>Attestations and Arabic translations apply to documents issued outside Oman. The working checklist is on <a href="/formation-and-bank-document-checklist/">formation and bank document checklist</a>.</p>
  </section>
      <section class="section customer-questions" id="section-3"><div class="section-heading"><p class="eyebrow">Customer questions</p><h2>FAQs about business licenses in Oman</h2></div>
    <div class="faq-list">
      <details><summary>Can I operate without a business license in Oman?</summary><div><p>No. Trading without the right permission is unlawful and can mean fines or closure. The CR is not a substitute for a sector licence where one is required.</p></div></details>
      <details><summary>How long does it take to get a business license in Oman?</summary><div><p>A straightforward commercial activity that rides with the CR follows the 7 to 10 day formation estimate. Sector licences take longer because another ministry has to say yes. Older copy said 2 to 4 weeks as a blanket figure; that is not a published SLA and we will not treat it as one.</p></div></details>
      <details><summary>Can I change my business activity after obtaining a license?</summary><div><p>Yes, by amending the commercial file and, where needed, applying for the new activity's licence. Do not start the new activity while the old coding is still the only thing on the register.</p></div></details>
      <details><summary>Do I need a local sponsor to obtain a business license?</summary><div><p>Not for most open activities. Royal Decree 50/2019 allows 100% foreign ownership on the mainland with no Omani partner, except for the published restricted list. See <a href="/foreign-ownership-and-restricted-activities/">foreign ownership and restricted activities</a>.</p></div></details>
      <details><summary>What happens if I operate with an expired license?</summary><div><p>Penalties, a blocked file, or suspension. Renew on time. Costs and calendar: <a href="/annual-company-renewal-and-cost/">annual company renewal</a>.</p></div></details>
      <details><summary>Is a professional consultancy licensed the same way as a trading company?</summary><div><p>The company is still registered through MoCIIP, but the activity coding and any professional certificates differ. Start with <a href="/professional-services-licensing-in-oman/">professional services licensing in Oman</a>.</p></div></details>
    </div>
  </section>
""" + related_block(
        card(ICON_DOC, "Register the company online first", "The Oman Business Platform steps that produce the CR before any extra licence.", "/how-to-register-a-company-in-oman-online/", "Open the online registration guide")
        + card(ICON_DOC, "Company formation in Oman", "What the CR includes, what it does not, and the mainland sequence in order.", "/company-formation-in-oman/", "Open the formation guide")
        + card(ICON_DOC, "Professional services licensing", "Consultancy, engineering, IT and other professional activity files.", "/professional-services-licensing-in-oman/", "Open professional licensing")
        + card(ICON_DOC, "Foreign ownership check", "Whether your activity is open to 100% foreign ownership.", "/foreign-ownership-and-restricted-activities/", "Check restricted activities")
        + card(ICON_DOC, "Import and export", "When a commercial file also needs a customs and trading scope.", "/import-export-company-in-oman/", "Open import-export")
        + card(ICON_ROUTE, "Packages from OMR 980", "What formation and residence packages include, and what they do not.", "/company-formation-cost-in-oman/", "Review cost")
    ) + source_note(
        "This page restores the URL Google still lists for business licenses in Oman, with the original title and heading. Reviewed on 15 September 2026. Issuer sites linked from this page are government domains only: "
        '<a href="https://www.business.gov.om" rel="external noopener">business.gov.om</a>, '
        '<a href="https://tejarah.gov.om" rel="external noopener">tejarah.gov.om</a>, '
        '<a href="https://gov.om" rel="external noopener">gov.om</a>, '
        '<a href="https://mht.gov.om" rel="external noopener">mht.gov.om</a>, '
        '<a href="https://www.moh.gov.om" rel="external noopener">moh.gov.om</a>, '
        '<a href="https://moe.gov.om" rel="external noopener">moe.gov.om</a>, '
        '<a href="https://mem.gov.om" rel="external noopener">mem.gov.om</a> and '
        '<a href="https://www.mol.gov.om" rel="external noopener">mol.gov.om</a>. '
        "Licence names and competent authorities can change; confirm the live service on the ministry portal before you file."
    )


REGISTER_FAQ = [
    (
        "Can a foreigner register a company online in Oman?",
        "Yes. Foreign investors can file an LLC, SPC or branch through the Oman Business Platform for activities open under Royal Decree 50/2019.",
    ),
    (
        "How long does it take to register a business online in Oman?",
        "Our usual estimate is 7 to 10 days for the commercial-registration stage from a complete file. It is not a guaranteed 3 to 7 days.",
    ),
    (
        "Can I open a bank account before receiving my CR certificate?",
        "No. Omani banks require the commercial registration, and the bank still decides after the CR is issued.",
    ),
]

LICENSE_FAQ = [
    (
        "Can I operate without a business license in Oman?",
        "No. Operating without the correct permission can result in fines or closure. A commercial registration is not a substitute for a sector licence where one is required.",
    ),
    (
        "Do I need a local sponsor to obtain a business license?",
        "Not for most open activities. Royal Decree 50/2019 allows 100% foreign ownership on the Oman mainland except for the published restricted list.",
    ),
    (
        "Can I change my business activity after obtaining a license?",
        "Yes, by amending the commercial file and applying for any new sector permission the updated activity requires.",
    ),
]


def faq_entities(pairs: list[tuple[str, str]]) -> dict:
    return {
        "@type": "FAQPage",
        "mainEntity": [
            {
                "@type": "Question",
                "name": q,
                "acceptedAnswer": {"@type": "Answer", "text": a},
            }
            for q, a in pairs
        ],
    }


def howto_register() -> dict:
    steps = [
        "Create an account on the Oman Business Platform at business.gov.om",
        "Choose the business structure: LLC, SPC, branch or free-zone company",
        "Reserve a trade name that complies with Omani naming rules",
        "Upload shareholder documents and the constitutive file",
        "Pay the registration fees charged on the platform",
        "Obtain the commercial registration certificate",
        "Register with the Oman Tax Authority",
        "Apply for a corporate bank account using the CR",
        "Apply for any extra business licences the activity requires",
    ]
    return {
        "@type": "HowTo",
        "name": "How to Register a Company in Oman Online: A Step-by-Step Guide for 2025",
        "description": "File a mainland Omani company through the Oman Business Platform (formerly Invest Easy) and complete tax, banking and licensing afterwards.",
        "step": [
            {"@type": "HowToStep", "position": i, "name": s, "text": s}
            for i, s in enumerate(steps, 1)
        ],
    }


def replace_ld_json(html: str, extra: list[dict]) -> str:
    new = ld_script(extra)
    html2, n = re.subn(
        r'<script type="application/ld\+json">\{.*?</script>',
        new,
        html,
        count=1,
        flags=re.S,
    )
    if n != 1:
        raise SystemExit(f"JSON-LD replace failed, n={n}")
    return html2


def replace_hero(html: str, breadcrumb: str, eyebrow: str, h1: str, lead: str) -> str:
    html = re.sub(
        r'(<nav class="breadcrumbs" aria-label="Breadcrumb"><a href="/">Home</a><span aria-hidden="true">/</span><span aria-current="page">)[^<]+(</span></nav>)',
        rf"\1{breadcrumb}\2",
        html,
        count=1,
    )
    html = re.sub(
        r'(<section class="page-hero">.*?<p class="eyebrow">)[^<]+(</p><h1>)[^<]+(</h1><p class="hero-lead">)[^<]+(</p>)',
        rf"\1{eyebrow}\2{h1}\3{lead}\4",
        html,
        count=1,
        flags=re.S,
    )
    return html


def replace_sidebar_and_body(html: str, links: list[tuple[str, str]], inner: str) -> str:
    html = re.sub(
        r'<aside class="guide-sidebar">.*?</aside>',
        sidebar(links),
        html,
        count=1,
        flags=re.S,
    )
    html = re.sub(
        r'<details class="mobile-guide-index">.*?</details>',
        mobile_index(links),
        html,
        count=1,
        flags=re.S,
    )
    m = re.search(
        r'(<div class="reading-content" id="guide-content">.*?</details>)(.*)(<section class="section qualifier" id="quote")',
        html,
        flags=re.S,
    )
    if not m:
        raise SystemExit("Could not locate reading-content / quote splice points")
    return html[: m.start(2)] + "\n" + inner + "\n      " + html[m.start(3) :]


def set_meta(html: str, *, slug: str, title: str, description: str, data_service: str) -> str:
    url = f"https://setupinoman.com/{slug}/"
    html = re.sub(r"<title>.*?</title>", f"<title>{title}</title>", html, count=1)
    html = re.sub(
        r'<meta name="description" content="[^"]*">',
        f'<meta name="description" content="{description}">',
        html,
        count=1,
    )
    html = re.sub(
        r'<link rel="canonical" href="[^"]*">',
        f'<link rel="canonical" href="{url}">',
        html,
        count=1,
    )
    html = re.sub(
        r'property="og:title" content="[^"]*"',
        f'property="og:title" content="{title}"',
        html,
        count=1,
    )
    html = re.sub(
        r'property="og:description" content="[^"]*"',
        f'property="og:description" content="{description}"',
        html,
        count=1,
    )
    html = re.sub(
        r'property="og:url" content="[^"]*"',
        f'property="og:url" content="{url}"',
        html,
        count=1,
    )
    html = re.sub(r'data-route="[^"]*"', f'data-route="/{slug}/"', html, count=1)
    html = re.sub(r'data-service="[^"]*"', f'data-service="{data_service}"', html, count=1)
    return html


def webpage_nodes(slug: str, title: str, description: str, breadcrumb: str, service_name: str) -> list[dict]:
    url = f"https://setupinoman.com/{slug}/"
    return [
        {
            "@type": "WebPage",
            "@id": f"{url}#webpage",
            "url": url,
            "name": title,
            "description": description,
            "isPartOf": {"@id": SITE_ID},
            "author": {"@id": ORG_ID},
            "dateModified": TODAY,
            "lastReviewed": TODAY,
            "inLanguage": "en",
            "mainEntity": {"@id": f"{url}#service"},
        },
        {
            "@type": "Service",
            "@id": f"{url}#service",
            "name": service_name,
            "serviceType": service_name,
            "provider": {"@id": ORG_ID},
            "areaServed": {"@type": "Country", "name": "Oman"},
            "url": url,
        },
        {
            "@type": "BreadcrumbList",
            "@id": f"{url}#breadcrumb",
            "itemListElement": [
                {"@type": "ListItem", "position": 1, "name": "Home", "item": "https://setupinoman.com/"},
                {"@type": "ListItem", "position": 2, "name": breadcrumb, "item": url},
            ],
        },
    ]


def write_cloned_page(
    template: str,
    dest: Path,
    *,
    slug: str,
    title: str,
    description: str,
    breadcrumb: str,
    eyebrow: str,
    h1: str,
    lead: str,
    links: list[tuple[str, str]],
    inner: str,
    extra_ld: list[dict],
    service_name: str,
    data_service: str,
) -> None:
    html = template
    html = set_meta(html, slug=slug, title=title, description=description, data_service=data_service)
    html = replace_ld_json(
        html,
        webpage_nodes(slug, title, description, breadcrumb, service_name) + extra_ld,
    )
    html = replace_hero(html, breadcrumb, eyebrow, h1, lead)
    html = replace_sidebar_and_body(html, links, inner)
    dest.parent.mkdir(parents=True, exist_ok=True)
    dest.write_text(html, encoding="utf-8")
    print(f"wrote {dest} ({dest.stat().st_size} bytes)")


def backup_targets(paths: list[Path]) -> None:
    BACKUP.mkdir(parents=True, exist_ok=True)
    for p in paths:
        if not p.exists():
            continue
        rel = p.relative_to(ROOT)
        target = BACKUP / rel
        target.parent.mkdir(parents=True, exist_ok=True)
        if p.is_dir():
            shutil.copytree(p, target, dirs_exist_ok=True)
        else:
            shutil.copy2(p, target)
    print(f"backup at {BACKUP}")


def update_all_nav_and_manifest() -> None:
    n_nav = n_route = 0
    for path in ROOT.rglob("index.html"):
        text = path.read_text(encoding="utf-8")
        orig = text
        if NAV_NEEDLE in text:
            text = text.replace(NAV_NEEDLE, NAV_REPL)
            n_nav += 1
        if ROUTE_NEEDLE in text:
            text = text.replace(ROUTE_NEEDLE, ROUTE_REPL)
            n_route += 1
        if text != orig:
            path.write_text(text, encoding="utf-8")
    print(f"nav updated in {n_nav} files; route-manifest updated in {n_route} files")


def update_titles() -> None:
    home = ROOT / "index.html"
    html = home.read_text(encoding="utf-8")
    html = replace_all_present(
        html,
        "Business Setup in Oman | Formation, Banking &amp; Residence Guidance",
        "Business Setup in Oman | Company Formation, Visa &amp; Bank Account",
    )
    html = replace_all_present(
        html,
        "Business Setup in Oman | Formation, Banking & Residence Guidance",
        "Business Setup in Oman | Company Formation, Visa & Bank Account",
    )
    if "Company Formation, Visa" not in html:
        raise SystemExit("home title did not update")
    html = once(
        html,
        '<a href="/formation-and-bank-document-checklist/"><span>Prepare</span>',
        '<a href="/how-to-register-a-company-in-oman-online/"><span>Register</span><h3>How do I register a company online?</h3><p>Oman Business Platform steps, from account to CR, tax, bank and licences.</p><strong>Open the online guide ↗</strong></a><a href="/business-licenses-in-oman/"><span>License</span><h3>Which business license do I need?</h3><p>Commercial, industrial, professional, tourism and the ministries that issue them.</p><strong>Open the licenses guide ↗</strong></a><a href="/formation-and-bank-document-checklist/"><span>Prepare</span>',
        "home tiles",
    )
    html = once(
        html,
        '<div class="topic-links"><a href="/llc-versus-spc-versus-branch/">SPC, LLC or branch</a>',
        '<div class="topic-links"><a href="/how-to-register-a-company-in-oman-online/">Register a company online</a><a href="/business-licenses-in-oman/">Business licenses</a><a href="/llc-versus-spc-versus-branch/">SPC, LLC or branch</a>',
        "home topic links",
    )
    html = once(
        html,
        '<p data-guide-count role="status">14 guides</p>',
        '<p data-guide-count role="status">16 guides</p>',
        "home guide count",
    )
    html = once(
        html,
        '<a href="/company-formation-in-oman/" data-resource><span>Formation</span><strong>Company formation and process</strong><span aria-hidden="true">↗</span></a>',
        '<a href="/company-formation-in-oman/" data-resource><span>Formation</span><strong>Company formation and process</strong><span aria-hidden="true">↗</span></a>'
        '<a href="/how-to-register-a-company-in-oman-online/" data-resource><span>Online</span><strong>How to register a company in Oman online</strong><span aria-hidden="true">↗</span></a>'
        '<a href="/business-licenses-in-oman/" data-resource><span>Licenses</span><strong>Business licenses in Oman</strong><span aria-hidden="true">↗</span></a>',
        "home resource links",
    )
    home.write_text(html, encoding="utf-8")
    print("homepage titles and interlinks updated")

    formation = ROOT / "company-formation-in-oman" / "index.html"
    html = formation.read_text(encoding="utf-8")
    html = replace_all_present(
        html,
        "Company Formation in Oman | Requirements &amp; Readiness Stages",
        "Company Formation in Oman | How to Register from OMR 980",
    )
    html = replace_all_present(
        html,
        "Company Formation in Oman | Requirements & Readiness Stages",
        "Company Formation in Oman | How to Register from OMR 980",
    )
    if "How to Register from OMR 980" not in html:
        raise SystemExit("formation title did not update")
    html = once(
        html,
        "<h1>Company formation in Oman. A plan for every stage.</h1>",
        "<h1>Company formation in Oman. How to register, from OMR 980.</h1>",
        "formation h1",
    )
    html = once(
        html,
        '<h3>Compare the cost scope</h3>',
        '<h3>Register the company online</h3><p>The Oman Business Platform walkthrough, from account to CR, tax, bank and licences.</p><a class="text-link" href="/how-to-register-a-company-in-oman-online/">Open the online registration guide <span aria-hidden="true">→</span></a></article><article class="card">'
        + ICON_DOC
        + "<h3>Which license do you need?</h3><p>Commercial, industrial, professional and sector licences after the CR.</p>"
        + '<a class="text-link" href="/business-licenses-in-oman/">Open business licenses <span aria-hidden="true">→</span></a></article><article class="card">'
        + ICON_DOC
        + "<h3>Compare the cost scope</h3>",
        "formation related cards",
    )
    html = once(
        html,
        "This is the mainland sequence in the order the system actually runs it. Steps one to seven produce the commercial registration.",
        'This is the mainland sequence in the order the system actually runs it. A dedicated walkthrough of <a href="/how-to-register-a-company-in-oman-online/">how to register a company in Oman online</a> sits on its own page, and activity licences after the CR are on <a href="/business-licenses-in-oman/">business licenses in Oman</a>. Steps one to seven produce the commercial registration.',
        "formation process interlink",
    )
    formation.write_text(html, encoding="utf-8")
    print("formation titles and interlinks updated")

    visa = ROOT / "investor-visa-in-oman" / "index.html"
    html = visa.read_text(encoding="utf-8")
    html = html.replace(
        "Oman Investor Visa: Requirements, Process and Golden Residency",
        "Oman Investor Visa vs Golden Residency | Cost from OMR 530",
    )
    html = once(
        html,
        "<h1>Investor visa in Oman: requirements, process and Golden Residency</h1>",
        "<h1>Oman investor visa vs Golden Residency. Cost from OMR 530.</h1>",
        "visa h1",
    )
    html = once(
        html,
        '<a href="#section-1">What is an investor visa in Oman?</a><a href="#section-2">How to apply: the stage map</a>',
        '<a href="#section-1">What is an investor visa in Oman?</a><a href="#investor-vs-golden">Investor visa vs Golden Residency</a><a href="#section-2">How to apply: the stage map</a>',
        "visa sidebar link",
        count=None,
    )
    comparison = r'''
      <section class="section" id="investor-vs-golden"><div class="section-heading"><p class="eyebrow">The money question</p><h2>Oman investor visa vs Golden Residency: cost, term and who decides</h2><p>These are two different permissions. Ordinary company-linked investor residence is what most founders buy with a mainland company. Golden Residency is a separate ten-year programme. Confirm the live government service before you move money.</p></div>
    <div class="table-wrap" tabindex="0" aria-label="Scrollable investor visa versus Golden Residency cost table"><table><thead><tr><th scope="col"></th><th scope="col">Ordinary investor residence</th><th scope="col">Golden Residency / gov.om investor visa service</th></tr></thead><tbody>
      <tr><th scope="row">What it is</th><td>Residence tied to a share in a registered Omani company</td><td>Residence assessed on a qualifying investment, published as Golden Residency</td></tr>
      <tr><th scope="row">Typical term</th><td>One year (OMR 530) or two years (OMR 755) on our packages, plus the Royal Oman Police card</td><td>Gov.om publishes five-year and ten-year investor visa fees; the Golden Residency portal publishes a ten-year headline</td></tr>
      <tr><th scope="row">Our service price</th><td>OMR 530 for one year or OMR 755 for two years, per applicant, when the company already exists. Inside a new formation package the residence work is included from OMR 980</td><td>We do not sell Golden Residency placements. We form mainland companies and run ordinary investor-residence files</td></tr>
      <tr><th scope="row">Government fee published</th><td>Royal Oman Police residence card: OMR 6 for one year, OMR 11 for two years, at <a href="https://www.rop.gov.om/english/resident_id.aspx" rel="external noopener">rop.gov.om</a></td><td>Gov.om investor visa service fees: OMR 250 for five years, OMR 500 for ten years, updated 10 August 2025, at <a href="https://gov.om/en/w/get-investor-visa" rel="external noopener">gov.om/en/w/get-investor-visa</a></td></tr>
      <tr><th scope="row">Investment threshold</th><td>No general minimum for company-linked residence. The old OMR 150,000 foreign-capital rule was abolished by Royal Decree 50/2019</td><td>Confirm the live qualifying amount on <a href="https://omanresidence.gov.om/en-us/" rel="external noopener">omanresidence.gov.om</a>. Circulating third-party figures conflict, so this page does not print one</td></tr>
      <tr><th scope="row">Who decides</th><td>Royal Oman Police, on the company file</td><td>Ministry of Commerce, Industry and Investment Promotion, then the police service on gov.om. Age 21+ is published on that service</td></tr>
      <tr><th scope="row">Official pages</th><td><a href="https://www.rop.gov.om/english/resident_id.aspx" rel="external noopener">ROP resident card</a> · <a href="https://tejarah.gov.om" rel="external noopener">tejarah.gov.om</a></td><td><a href="https://omanresidence.gov.om/en-us/" rel="external noopener">omanresidence.gov.om</a> · <a href="https://gov.om/en/w/get-investor-visa" rel="external noopener">Get Investor Visa on gov.om</a></td></tr>
    </tbody></table></div>
    <p>Full package arithmetic is on <a href="/investor-visa-cost-in-oman/">investor visa cost in Oman</a>. Company registration does not grant either permission; file the company first via <a href="/how-to-register-a-company-in-oman-online/">online company registration</a> or <a href="/company-formation-in-oman/">company formation in Oman</a>.</p>
    <div class="decision-boundary"><strong>Which one are you actually buying?</strong><p>If you are incorporating a small or medium mainland company so you can live here, you are on ordinary investor residence. If someone is quoting a golden visa, they must say which of the six published investment routes you meet. The ministry explains the programme at omanresidence.gov.om; we will not invent a threshold for it.</p></div>
  </section>
'''
    html = once(
        html,
        '<section class="section" id="section-2">',
        comparison + '<section class="section" id="section-2">',
        "visa comparison section",
    )
    html = once(
        html,
        'Official facts are attributed to the <a href="https://omanresidence.gov.om/en-us/" rel="external noopener">Oman Golden Residency portal</a> of the Ministry of Commerce, Industry and Investment Promotion and to the <a href="https://www.rop.gov.om/english/resident_id.aspx" rel="external noopener">Royal Oman Police resident card page</a>, both read on that date.',
        'Official facts are attributed to the <a href="https://omanresidence.gov.om/en-us/" rel="external noopener">Oman Golden Residency portal</a>, the <a href="https://gov.om/en/w/get-investor-visa" rel="external noopener">Gov.om investor visa service</a> (fees updated 10 August 2025), the <a href="https://www.rop.gov.om/english/resident_id.aspx" rel="external noopener">Royal Oman Police resident card page</a>, and <a href="https://tejarah.gov.om" rel="external noopener">tejarah.gov.om</a>.',
        "visa source note",
    )
    html = once(
        html,
        '<a class="text-link" href="/company-formation-in-oman/">Review formation stages <span aria-hidden="true">→</span></a>',
        '<a class="text-link" href="/company-formation-in-oman/">Review formation stages <span aria-hidden="true">→</span></a></article><article class="card">'
        + ICON_DOC
        + "<h3>Register the company online</h3><p>The CR has to exist before either residence route can be filed.</p>"
        + '<a class="text-link" href="/how-to-register-a-company-in-oman-online/">Open online registration <span aria-hidden="true">→</span></a>',
        "visa related card",
    )
    visa.write_text(html, encoding="utf-8")
    print("visa comparison, title and gov links updated")

    cost = ROOT / "company-formation-cost-in-oman" / "index.html"
    if cost.exists():
        html = cost.read_text(encoding="utf-8")
        if "/how-to-register-a-company-in-oman-online/" not in html:
            html = html.replace(
                '<a class="text-link" href="/company-formation-in-oman/">',
                '<a class="text-link" href="/how-to-register-a-company-in-oman-online/">Online registration steps <span aria-hidden="true">→</span></a></article><article class="card">'
                + ICON_DOC
                + "<h3>Formation stages</h3><p>What the CR includes and what still has to happen afterwards.</p>"
                + '<a class="text-link" href="/company-formation-in-oman/">',
                1,
            )
            cost.write_text(html, encoding="utf-8")
            print("cost page interlink added")

    prof = ROOT / "professional-services-licensing-in-oman" / "index.html"
    if prof.exists():
        html = prof.read_text(encoding="utf-8")
        if "/business-licenses-in-oman/" not in html:
            html = html.replace(
                "<p>Establishing a professional services firm requires verifying educational qualifications, professional licensing, and municipality office registration in Oman.</p>",
                "<p>Establishing a professional services firm requires verifying educational qualifications, professional licensing, and municipality office registration in Oman. Professional licensing sits inside the wider <a href=\"/business-licenses-in-oman/\">business licenses in Oman</a> map. Company filing is covered in <a href=\"/how-to-register-a-company-in-oman-online/\">how to register a company in Oman online</a>.</p>",
                1,
            )
            prof.write_text(html, encoding="utf-8")
            print("professional licensing interlink added")


def update_sitemaps() -> None:
    extra = [
        "https://setupinoman.com/how-to-register-a-company-in-oman-online/",
        "https://setupinoman.com/business-licenses-in-oman/",
    ]
    for name in ("page-sitemap.xml", "sitemap.xml"):
        path = ROOT / name
        text = path.read_text(encoding="utf-8")
        text = text.replace("<lastmod>2026-09-15</lastmod>", f"<lastmod>{TODAY}</lastmod>")
        if extra[0] not in text:
            insert = "".join(
                f"  <url><loc>{u}</loc><lastmod>{TODAY}</lastmod></url>\n" for u in extra
            )
            text = text.replace(
                "  <url><loc>https://setupinoman.com/company-formation-in-oman/</loc>",
                insert + "  <url><loc>https://setupinoman.com/company-formation-in-oman/</loc>",
                1,
            )
        path.write_text(text, encoding="utf-8")
        print(f"updated {name}")
    index = ROOT / "sitemap_index.xml"
    text = index.read_text(encoding="utf-8")
    text = re.sub(r"<lastmod>[^<]+</lastmod>", f"<lastmod>{TODAY}</lastmod>", text)
    index.write_text(text, encoding="utf-8")
    print("updated sitemap_index.xml")


def update_llms() -> None:
    path = ROOT / "llms.txt"
    text = path.read_text(encoding="utf-8")
    needle = "- [Mainland Company Formation Requirements](https://setupinoman.com/company-formation-in-oman/)\n"
    extra = (
        needle
        + "- [How to Register a Company in Oman Online](https://setupinoman.com/how-to-register-a-company-in-oman-online/)\n"
        + "- [Business Licenses in Oman](https://setupinoman.com/business-licenses-in-oman/)\n"
    )
    if "/how-to-register-a-company-in-oman-online/" not in text:
        text = text.replace(needle, extra, 1)
        path.write_text(text, encoding="utf-8")
        print("updated llms.txt")


def chown_tree() -> None:
    subprocess.check_call(["chown", "-R", "setupinoman:setupinoman", str(ROOT / "how-to-register-a-company-in-oman-online")])
    subprocess.check_call(["chown", "-R", "setupinoman:setupinoman", str(ROOT / "business-licenses-in-oman")])
    for rel in [
        "index.html",
        "company-formation-in-oman/index.html",
        "investor-visa-in-oman/index.html",
        "company-formation-cost-in-oman/index.html",
        "professional-services-licensing-in-oman/index.html",
        "page-sitemap.xml",
        "sitemap.xml",
        "sitemap_index.xml",
        "llms.txt",
    ]:
        subprocess.check_call(["chown", "setupinoman:setupinoman", str(ROOT / rel)])


def purge_cache() -> None:
    cache = Path("/var/cache/ea-nginx/proxy/setupinoman")
    if cache.exists():
        shutil.rmtree(cache, ignore_errors=True)
        print("purged Oman nginx proxy cache")
    else:
        print("no Oman nginx proxy cache directory found")


def ping_sitemap() -> None:
    import urllib.request

    url = "https://www.google.com/ping?sitemap=https://setupinoman.com/sitemap_index.xml"
    try:
        with urllib.request.urlopen(url, timeout=20) as resp:
            print("sitemap ping", resp.status)
    except Exception as exc:
        print("sitemap ping failed:", exc)


def assert_no_new_redirects() -> None:
    ht = (ROOT / ".htaccess").read_text(encoding="utf-8")
    for slug in (
        "how-to-register-a-company-in-oman-online",
        "business-licenses-in-oman",
    ):
        if slug in ht:
            raise SystemExit(f".htaccess unexpectedly mentions {slug}")
    print("htaccess has no 301s for restored slugs")


def main() -> None:
    if not ROOT.exists():
        raise SystemExit(f"missing {ROOT}")
    template = (ROOT / "company-formation-in-oman" / "index.html").read_text(encoding="utf-8")
    backup_targets(
        [
            ROOT / "index.html",
            ROOT / "company-formation-in-oman",
            ROOT / "investor-visa-in-oman",
            ROOT / "company-formation-cost-in-oman",
            ROOT / "professional-services-licensing-in-oman",
            ROOT / "page-sitemap.xml",
            ROOT / "sitemap.xml",
            ROOT / "sitemap_index.xml",
            ROOT / "llms.txt",
            ROOT / ".htaccess",
        ]
    )

    register_title = "How to Register a Company in Oman Online: A Step-by-Step Guide for 2025"
    register_desc = (
        "How to register a company in Oman online through the Oman Business Platform (formerly Invest Easy): "
        "LLC, SPC, branch or free zone, documents, fees, CR, tax, bank and licences. From OMR 980."
    )
    write_cloned_page(
        template,
        ROOT / "how-to-register-a-company-in-oman-online" / "index.html",
        slug="how-to-register-a-company-in-oman-online",
        title=register_title,
        description=register_desc,
        breadcrumb="Online company registration",
        eyebrow="Online company registration",
        h1="How to Register a Company in Oman Online: A Step-by-Step Guide for 2025",
        lead="File a mainland Omani company through the Oman Business Platform, the official successor to Invest Easy. Nine steps, current ownership rules, packages from OMR 980, and the licences that still sit after the CR.",
        links=REGISTER_LINKS,
        inner=register_inner(),
        extra_ld=[faq_entities(REGISTER_FAQ), howto_register()],
        service_name="Oman online company registration guidance",
        data_service="formation",
    )

    license_title = "Business Licenses in Oman: Which One Do You Need? (2025 Guide)"
    license_desc = (
        "Business licenses in Oman explained: commercial, industrial, professional, tourism, health, education, "
        "media, agriculture, free zone, mining and energy, with the government ministries that issue them."
    )
    write_cloned_page(
        template,
        ROOT / "business-licenses-in-oman" / "index.html",
        slug="business-licenses-in-oman",
        title=license_title,
        description=license_desc,
        breadcrumb="Business licenses",
        eyebrow="Business licenses",
        h1="Business Licenses in Oman: Which One Do You Need? (2025 Guide)",
        lead="Match the activity to the licence and the ministry that issues it. The commercial registration is not always the last permission you need.",
        links=LICENSE_LINKS,
        inner=licenses_inner(),
        extra_ld=[faq_entities(LICENSE_FAQ)],
        service_name="Oman business licensing guidance",
        data_service="formation",
    )

    update_all_nav_and_manifest()
    update_titles()
    update_sitemaps()
    update_llms()
    chown_tree()
    assert_no_new_redirects()
    purge_cache()
    ping_sitemap()
    print("done", date.today().isoformat())


if __name__ == "__main__":
    main()
