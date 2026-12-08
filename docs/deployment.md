# Deployment (Vercel)

Project `wicklift`, production alias https://the-wicklift.vercel.app, functions pinned to `fra1` in `vercel.json`. The region is for latency only and must never be used to change a user's eligibility.

1. Import the repository in Vercel (framework: Next.js; no build config; `.vercelignore` drops `data/`).
2. Set `HELIUS_API_KEY` for Production and Preview (server-only; never `NEXT_PUBLIC_`).
3. Recommended: `WICKLIFT_TICKET_SECRET` (a long random string) so operation tickets do not derive from the Helius key.
4. Optional: `JUPITER_API_KEY` (raises the limit from the keyless 0.5 requests per second), `JUPITER_PROGRAM_IDS`, `JUPITER_COSIGNERS`, `JUPITER_ORDER_CAP_USDC_MICRO` (default $100), `KV_REST_API_URL` / `KV_REST_API_TOKEN` for a global rate budget, Turnstile keys for the optional alert list, and the legacy `DFLOW_*` variables. See `.env.example`.
5. Smoke test: `BASE_URL=https://the-wicklift.vercel.app npx playwright test`.

Production is deployed from `main`. Renaming the GitHub repository from `Airbag` to `Wicklift` is a GitHub settings action; GitHub redirects the old URL and Vercel follows the rename.
