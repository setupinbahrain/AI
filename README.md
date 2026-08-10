# Scan to BIM Studios

Encyclopedia + **revenue-capable** delivery studio.

## Micro-audit fixes in this build
- Real lead forms via **FormSubmit** → `hello@scantobimstudios.com` (no fake localStorage)
- Dedicated **`#pilot`** section with its own form
- **Pricing bands** published (not empty models)
- Deep **services**, **proof** (HMX heritage continuity), **team** (no fake initials), privacy/terms
- **LOD matrix** lead magnet
- Deploy checklist for Gate 1 (live domain)
- Author/date Article schema; richer Organization contactPoint
- Commercial homepage H1

## Still requires your action (cannot fake)
1. Point DNS for `scantobimstudios.com` at `/site` host
2. Confirm FormSubmit email + set real WhatsApp in `scripts/build_commercial.py`
3. Add real headshots, LinkedIn URLs, project photos, company registration number
4. GA4 ID + Search Console after go-live
5. Keep deepening sister encyclopedia articles toward flagship length

## Preview
```bash
cd site && python3 -m http.server 8080
```
- http://127.0.0.1:8080/
- http://127.0.0.1:8080/studio/contact.html
- http://127.0.0.1:8080/studio/pricing.html
- http://127.0.0.1:8080/studio/deploy-checklist.html
- http://127.0.0.1:8080/autopsy.html

## Rebuild
```bash
python3 scripts/build_encyclopedia.py
python3 scripts/build_commercial.py
```
