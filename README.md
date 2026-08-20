# Postly

Self-hosted Facebook Page publisher for Setup in Bahrain. Same product as the live instance at [postly.setupinbahrain.com](https://postly.setupinbahrain.com): a sign-in workspace, live publishing pipeline, and a fail-closed fact ledger.

This repository is a new application with the **same owner login** as the live site. Point `ADMIN_EMAIL` / `ADMIN_PASSWORD` at those credentials, then run it on a new host or subdomain.

## What it does

- Sign in as the owner (`ADMIN_EMAIL` / `ADMIN_PASSWORD`)
- Draft, review, approve, and schedule Facebook Page posts
- Optional AI captions and 1024px images (`OPENAI_API_KEY`)
- Daily content agent (manual or one automatic draft per day)
- Calibration mode and a verified fact ledger — unverified figures cannot auto-publish
- Global pause that stops every future automatic post
- Audit trail for sign-in, pause, approve, and publish events

## Pages

| Path | View |
| --- | --- |
| `/` or `/index.html` | Workspace — composer, agent, queue, calendar |
| `/studio.html` | Live pipeline board |
| `/compliance.html` | Fact ledger and calibration |

## Run locally

Requires Node 22.14+ (uses the built-in `node:sqlite` driver — no npm install).

```bash
cp .env.example .env
# set ADMIN_EMAIL, ADMIN_PASSWORD, APP_SESSION_SECRET, APP_ENCRYPTION_KEY
node src/server.js
```

Open `http://127.0.0.1:3847` and sign in with the owner email and password.

Generate secrets:

```bash
openssl rand -base64 32   # APP_SESSION_SECRET
openssl rand -hex 32      # APP_ENCRYPTION_KEY
```

## Environment

| Variable | Purpose |
| --- | --- |
| `ADMIN_EMAIL` | Owner email. Use `info@setupinbahrain.com` to match the live app. |
| `ADMIN_PASSWORD` | Owner password. Use the same value as the live Postly instance. |
| `APP_SESSION_SECRET` | Signs the `postly_session` cookie |
| `APP_ENCRYPTION_KEY` | Encrypts Facebook Page tokens at rest |
| `META_APP_ID` / `META_APP_SECRET` | Official Meta app used to connect a Page |
| `META_REDIRECT_URI` | Must match the Meta app callback, typically `https://YOUR_HOST/api/meta/callback` |
| `OPENAI_API_KEY` | Optional AI drafting and images |
| `ALLOW_LOCAL_PUBLISH` | `1` marks posts published without Facebook (local tests only) |
| `PORT` | Default `3847` |

Until the three admin/session variables are set, the UI reports that the server is not ready to sign in.

## Deploy on the Hostinger VPS

The live app already runs on `srv421255.hstgr.cloud` (`76.13.144.26`) behind cPanel/nginx. For a second application:

1. Create a subdomain (for example `postly-app.setupinbahrain.com`) and an SSL certificate.
2. Copy this repo onto the server and create `.env` with the **same** `ADMIN_EMAIL` / `ADMIN_PASSWORD` as `postly.setupinbahrain.com`.
3. Run with Node 22: `PORT=3848 node src/server.js` (or a process manager / Application Manager).
4. Proxy the subdomain to that port in nginx.
5. Add the callback URL to the Meta app: `https://YOUR_SUBDOMAIN/api/meta/callback`.

SQLite state lives in `data/postly.db`. Keep that directory on persistent disk.

## Tests

```bash
npm test
```

API tests boot an isolated server, sign in with the configured owner credentials, and exercise drafts, review, pause, the fact ledger, and local publish.
