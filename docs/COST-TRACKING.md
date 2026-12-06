# Cost and subscription tracking

The admin back office answers two questions: what each workspace pays, and what
each workspace costs to serve.

## Where the numbers come from

- **Subscription** — `Company.plan`, `billingStatus` and
  `billingCurrentPeriodEnd`, updated by the Paystack callback and webhook. The
  price comes from `PLANS` in `src/lib/billing/plans.ts`.
- **AI cost** — one `AiUsage` row per provider call. `src/lib/ai/text.ts` reads
  the `usage` block from the DeepSeek response; `src/lib/ai/usage.ts` computes
  the cost and writes the row against the workspace.

Jobs open a usage context in `src/lib/queue.ts` (workspace and request), and
model-editing actions open one directly. Calls outside a workspace — the
diagnostic route, scripts — are not billed to a customer.

## Price assumptions

Prices are micro-USD per one million tokens, configurable per deployment:

```text
DEEPSEEK_PRICE_INPUT        270000   # $0.27 / 1M prompt tokens
DEEPSEEK_PRICE_CACHED_INPUT  70000   # $0.07 / 1M cached prompt tokens
DEEPSEEK_PRICE_OUTPUT      1100000   # $1.10 / 1M completion tokens
USD_ZAR_RATE                  18.5   # display-only, for the ZAR comparison
```

Update these when DeepSeek changes its list price or the deployment uses a
different model. The figure is a serving-cost floor: hosting, storage, third-party
APIs and support are not included.

## What the page shows

- MRR, ARR, active / past-due / free workspaces;
- AI cost month-to-date and lifetime, with call and token volume;
- model breakdown for the month;
- one row per customer: plan, status, renewal date, members, requests, AI cost
  (month and lifetime), tokens and last AI use;
- contribution (MRR minus AI cost) before infrastructure, when the subscription
  currency is ZAR.

Sign-ups with no AI usage cost nothing beyond hosting, which is what makes the
free tier viable.
