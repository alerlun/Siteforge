# 12: New credit allowances

Spec: `docs/superpowers/specs/2026-12-07-project-engine-phase1-design.md` (parent: `2026-12-07-project-engine-overview-design.md`)

**What to build:** Pro gets 2,200,000 credits per month and Free 200,000. A migration updates the `credit_monthly_pro` and `credit_monthly_free` config rows and raises current balances below the new allowance to it through `grant_credits`, so every change has a ledger row. The client credit module's monthly allowance is updated in the same change. This ships together with the rollout (13), because the higher allowance costs money as soon as it is live.

**Blocked by:** 03, 04, 05, 06, 07, 08, 09, 10, 11

**Status:** ready-for-agent

- [ ] Migration written and shown to the user; applied only after review, right before 13
- [ ] Balances below the new allowance are raised with a ledger row; higher balances are untouched
- [ ] Monthly reset after the change grants the new amounts
- [ ] Settings shows the new allowance
- [ ] `npm run build` passes
