# Deployment and rollback

This module is not deployed onto the VPS in this change. Existing nginx, Ranker, Auditor, and websites stay as they are.

When deploying later:

1. Copy `apps/authority-outreach` to `/home/setupinbahrain/apps/authority-outreach`.
2. `npm ci --omit=dev` with Node 22.
3. PM2 start `ecosystem.config.cjs` on `127.0.0.1:4720` as the `setupinbahrain` (or equivalent non-root) user. Do not run publishing workers as root.
4. Add a **new** nginx file `authority-proxy.conf` (do not edit Ranker or Auditor files):

```
location = /authority { return 302 /authority/; }
location /authority/ {
    proxy_pass http://127.0.0.1:4720/authority/;
}
```

5. Leave `DATAFORSEO_LIVE=false` until CONNECTOR_READY.
6. Leave `owned_publish` paused until the owner enables it. Seeded policies do not write setupinbahrain.com or setupinoman.com.
7. Do not set newsletter delivery.
8. Health: `http://127.0.0.1:4720/health`.
9. Back up `data/authority.sqlite` and `data/published/` with the host backup job. Restore is copy-back + `pm2 restart authority-outreach`.

Rollback: `pm2 stop authority-outreach` and remove only the new nginx file. Published TEST notices live under this app's data directory; they are not in public-site deploys. No DNS, mail, or website rollback is required.

Do not bind 3001, 4710, 19090, or 3002. Do not scan sibling apps for credentials.

