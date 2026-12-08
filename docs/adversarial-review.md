# Adversarial review (self-conducted, 2026-12-08)

| Persona | Strongest objection | Finding | Action |
|---|---|---|---|
| Skeptical judge | "Can I buy protection?" | No: live purchase is disabled because DFlow's prediction-market API cannot be reached and is absent from DFlow's current public docs. | Stated plainly on Protect, Evidence, README, limitations. Demo + replay carry the proposition. |
| Skeptical judge | "Your replay says it barely helps." | True, and the first run overstated it. Corrected 5×: 8/21 avoided vs 5/21 for margin; with only 50% sellable, 4/21. 3×: 0 avoided; 10×: 3 vs 37 for margin. Episodes overlap heavily (about 9 months). | Published as-is; UI headline says "Sometimes. Here is every miss." |
| Phoenix engineer | Mark price shown is the last fill, not Phoenix's mark. | Valid; liquidation price itself is Phoenix's own. | Labeled "Phoenix last SOL perp fill" with age. |
| Phoenix engineer | Only cross subaccount deposits. | Valid V1 limit. | Rejected explicitly (`ambiguous_accounts`), documented. |
| DFlow engineer | Order/status adapters are untested against live prediction-market fills. | Valid. | Labeled mocked; live path gated by a probe that requires verified metadata. |
| Leveraged trader | "Why not just add the premium as margin?" | Often better. | The quote card shows that alternative and "reduce position" next to every quote. |
| Security researcher | Per-instance limiter; public RPC fallback; Helius key absent on the deployment. | Valid. | Documented; the user must add `HELIUS_API_KEY` in Vercel; `/api/rpc` stays disabled without it. |
| Security researcher | Replay of a signature / double deposit. | Reducer refuses blind retries; deposit capped. | Tests. |
| Competing builder | Strike sizing target (85% of strike) is arbitrary. | Valid: the live quote targets a post-rescue liquidation price of 85% of the strike. This is a heuristic, not tuned on replay results (the replay sizes by budget). | Disclosed here; adjustable in `components/LiveApp.tsx`. |
| First-time mobile user | Nav crowding, unclear jargon. | Nav tightened; copy explains "touch", "margin", "liquidation". | Fixed; screenshots re-inspected. |
Defects found and fixed during this review: route passed the wrong object shape to the Phoenix parser (every account looked empty) → fixed + regression test; deposit cap was 0 in Demo → `AUTHORIZE` event; gauge labels overlapped → relabeled; a script broke the Vercel build → fixed, redeployed.
