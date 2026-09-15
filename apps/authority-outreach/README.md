# Authority & Outreach OS

Bounded sibling of Ranker and the blog writer. **Does not modify those apps or the public websites.**

Default mode is draft-only. No publisher is contacted. No DNS, mailbox, or production HTML is changed.

```bash
cd apps/authority-outreach
npm install
npm test
npm start
```

Open `http://127.0.0.1:4720/authority/`.

Publishing Control is a first-class view. Owned notices are served at `/authority/published/{projectId}/{slug}` after the owner enables `owned_publish`. They are TEST/owned content, not earned backlinks.

Operator questions are on Command Center or `GET /authority/api/ask?q=...`.

Docs live in `docs/`, including `AUTO_PUBLISH_CURRENT_STATE.md` and `RECOMMENDED_ROUTE_DECISION.md`. Historical DataForSEO summaries are fixtures, not newly observed live links.
