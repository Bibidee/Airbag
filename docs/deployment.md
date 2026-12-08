# Deployment (Vercel)
1. Import the GitHub repo in Vercel (framework: Next.js; no build config needed; `.vercelignore` drops `data/`).
2. Set environment variable `HELIUS_API_KEY` (Production + Preview, *not* exposed to the browser; never `NEXT_PUBLIC_`).
3. Optional: `DFLOW_API_KEY`, and `KV_REST_API_URL`/`KV_REST_API_TOKEN` (Upstash free tier) for a global rate budget.
4. Smoke test: `BASE_URL=https://<url> npx playwright test`.
