# Paystack Billing

Baton uses Paystack for checkout and subscriptions.

## Flow

1. Owner/admin opens `/settings/billing`.
2. Chooses a paid plan.
3. `startCheckout` calls Paystack `/transaction/initialize` with:
   - customer email
   - amount in minor units
   - currency
   - Paystack plan code
   - callback `${APP_URL}/billing/callback`
   - metadata `{ companyId, plan, userId }`
4. Browser goes to Paystack's hosted checkout.
5. Paystack returns to `/billing/callback?reference=...`.
6. The server calls `/transaction/verify/:reference`, checks metadata/company,
   and only then updates `Company.plan` and `billingStatus`.
7. Paystack webhooks keep subscriptions in sync.

Nothing is marked paid from the browser alone.

## Environment

```env
PAYSTACK_SECRET_KEY=""
PAYSTACK_PUBLIC_KEY=""
PAYSTACK_CURRENCY="USD"

# Plan codes from the Paystack dashboard:
PAYSTACK_PLAN_PRO=""
PAYSTACK_PLAN_TEAM=""
PAYSTACK_PLAN_BUSINESS=""

# Amounts in minor units, matching the plan/currency:
PAYSTACK_AMOUNT_PRO="9900"
PAYSTACK_AMOUNT_TEAM="49900"
PAYSTACK_AMOUNT_BUSINESS="149900"
```

Create the plans in Paystack first. The plan code is what drives recurring
billing; the amount here is used for initialization and should match.

## Webhook

URL:

```text
${APP_URL}/api/webhooks/paystack
```

Enable at least:

- `charge.success`
- `subscription.create`
- `subscription.disable`
- `subscription.not_renew`
- `invoice.payment_failed`

The route verifies `x-paystack-signature` with HMAC-SHA512 over the raw body
using `PAYSTACK_SECRET_KEY`. Events are idempotent by event id in
`BillingEvent`.

## Database state

`Company` stores:

- `plan`: explorer | pro | team | business | enterprise
- `billingStatus`: inactive | active | past_due | cancelled
- `billingCustomerCode`
- `billingSubscriptionCode`
- `billingPlanCode`
- `billingCurrentPeriodEnd`

## Tests

Offline signature/plan/checkout test:

```bash
npx tsx scripts/test-paystack.ts
```

This does not hit Paystack. For a live checkout, use a Paystack test key and a
test plan, then confirm the callback and webhook in the Paystack dashboard.

## Not built yet

- proration and upgrades/downgrades
- cancel-at-period-end UI
- invoices/receipts in-app
- tax/VAT handling
- dunning emails
- plan-based feature enforcement
