# pulse-board

Private metrics board. Static site + scheduled data collection.

- `index.html`, `app.js`, `style.css`, `config.js` — the site (GitHub Pages, branch `main`, root).
- `data/accounts.json` — tracked accounts. `data/history.json` — daily snapshots. `data/status.json` — last collection report.
- `scripts/collect.py` — collector, run daily by `.github/workflows/collect.yml`.
- Optional secret `YT_API_KEY` (YouTube Data API v3) makes YouTube numbers more reliable.
- Access: `config.js` → `auth`. Not indexed (`robots.txt`, `noindex` meta).
- Protected copy: `wrangler.jsonc`, `cloudflare/worker.js`, `.assetsignore` (Cloudflare Workers, redeployed on every push to `main`). Needs the secret `PASSPHRASE` (16+ characters); without it the copy stays closed. Changing it signs every device out.
