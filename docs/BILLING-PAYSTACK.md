# Paystack billing

MyLittleBA uses Paystack for checkout and subscriptions. One account — **Victor The
Label** — holds every app under the label; the currency is **ZAR**.

## Current account

| Item | Value |
| --- | --- |
| Paystack business | Victor The Label (`Propcompile` dashboard) |
| Currency | ZAR |
| Pro plan | `MyLittleBA Pro`, R1,799 / month (`PLN_akk153n051lwsye`) |
| Sold plans | Explorer (free), Pro |
| Hidden plans | Team / Business / Enterprise (in the entitlement engine, not offered) |

## Flow

1. Owner/admin opens `/settings/billing`.
2. Chooses Pro.
3. `startCheckout` calls Paystack `/transaction/initialize` with customer email,
   amount in minor units, `PAYSTACK_CURRENCY`, the plan code, callback
   `${APP_URL}/billing/callback` and metadata `{ companyId, plan, userId }`.
4. Browser goes to Paystack's hosted checkout.
5. Paystack returns to `/billing/callback?reference=...`.
6. The server calls `/transaction/verify/:reference`, checks metadata/company,
   and only then updates `Company.plan` and `billingStatus`.
7. Webhooks keep subscriptions in sync (see below).

Nothing is marked paid from the browser alone.

The billing page **verifies the secret key** against `GET /balance` (cached five
minutes) and shows `Paystack connected`, `Paystack key rejected` or
`Paystack off`. Presence of a key is not treated as proof.

## Environment

```env
PAYSTACK_SECRET_KEY=""          # sk_live_…
PAYSTACK_PUBLIC_KEY=""          # pk_live_…
PAYSTACK_CURRENCY="ZAR"
PAYSTACK_PLAN_PRO=""            # PLN_… for MyLittleBA Pro
PAYSTACK_AMOUNT_PRO="179900"    # R1,799.00 in minor units
```

Team/Business amounts remain in `env.ts` for existing workspaces but no longer
have a public plan.

## Webhook

URL:

```text
${APP_URL}/api/webhooks/paystack
```

The route verifies `x-paystack-signature` with HMAC-SHA512 over the raw body
using `PAYSTACK_SECRET_KEY`. Events are idempotent by event id in
`BillingEvent`.

### Shared-account relay

The Paystack account is shared by Victor The Label's apps, so the webhook URL
can only point at one of them. MyLittleBA is the owner and **mirrors every verified
event** to the other product:

```text
Paystack → MyLittleBA /api/webhooks/paystack (verify, store, activate)
        → PAYSTACK_FORWARD_WEBHOOK_URL (raw body + original signature)
```

Set `PAYSTACK_FORWARD_WEBHOOK_URL` to the other product's webhook
(`https://bdp-api-production.up.railway.app/api/webhooks/paystack` for BDP).
Forwarding is best-effort with a 5-second timeout: a failure is logged but MyLittleBA
still returns 2xx so Paystack does not disable the endpoint.

A dedicated Paystack account per app removes the relay entirely and is the
cleaner long-term shape.

## Database state

`Company` stores `plan`, `billingStatus`, `billingCustomerCode`,
`billingSubscriptionCode`, `billingPlanCode` and `billingCurrentPeriodEnd`.

## Tests

```bash
npx tsx scripts/test-paystack.ts
```

Offline: signatures, plan mapping, checkout payload and verification shape. For
a live check, initialize a transaction with the live key (a real email is
required — Paystack rejects reserved domains like `acme.test`).

## Not built yet

- proration and upgrades/downgrades
- cancel-at-period-end UI
- invoices/receipts in-app
- tax/VAT handling
- dunning emails
