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

Operator questions are on Command Center or `GET /authority/api/ask?q=...`.

Docs live in `docs/`. Historical DataForSEO summaries are fixtures, not newly observed live links.
