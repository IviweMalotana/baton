/**
 * Offline test for Paystack signatures, plans and transaction calls.
 *
 * Run: npx tsx scripts/test-paystack.ts
 */

let failures = 0;
function check(name: string, cond: boolean, detail?: string) {
  if (cond) console.log(`  ✅ ${name}`);
  else {
    failures++;
    console.log(`  ❌ ${name}${detail ? ` — ${detail}` : ""}`);
  }
}

async function main() {
  process.env.PAYSTACK_SECRET_KEY = "sk_test_secret";
  process.env.PAYSTACK_CURRENCY = "USD";
  process.env.PAYSTACK_PLAN_PRO = "PLN_pro";
  process.env.PAYSTACK_PLAN_TEAM = "PLN_team";
  process.env.PAYSTACK_PLAN_BUSINESS = "PLN_business";
  process.env.PAYSTACK_AMOUNT_PRO = "9900";

  const paystack = await import("../src/lib/billing/paystack");
  const plans = await import("../src/lib/billing/plans");

  console.log("Paystack billing\n");

  const body = JSON.stringify({ event: "charge.success", data: { id: 1 } });
  const signature = paystack.paystackSignature(body, "sk_test_secret");
  check("accepts the correct signature", paystack.verifyPaystackSignature(body, signature, "sk_test_secret"));
  check("rejects the wrong secret", !paystack.verifyPaystackSignature(body, signature, "different"));
  check("rejects a modified body", !paystack.verifyPaystackSignature(body.replace("1", "2"), signature, "sk_test_secret"));
  check("rejects a missing signature", !paystack.verifyPaystackSignature(body, null, "sk_test_secret"));

  check("maps Pro to its plan code", plans.planCodeFor("pro") === "PLN_pro");
  check("maps plan code back to Pro", plans.planKeyForCode("PLN_pro") === "pro");
  check("does not invent a plan for Explorer", plans.planKeyForCode(null) === null);
  check("uses the configured amount", plans.getPlan("pro")?.amountMinor === 9900);
  check("Team is a paid plan", plans.getPlan("team")?.paid === true);
  check("Enterprise is contact-only", plans.getPlan("enterprise")?.contactOnly === true);

  const calls: { url: string; method: string; body?: unknown }[] = [];
  const originalFetch = globalThis.fetch;
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
    const method = (init?.method ?? "GET").toUpperCase();
    const parsed = init?.body ? JSON.parse(String(init.body)) : undefined;
    calls.push({ url, method, body: parsed });
    if (url.endsWith("/transaction/initialize")) {
      return new Response(JSON.stringify({
        status: true,
        message: "ok",
        data: { authorization_url: "https://checkout.paystack.com/abc", access_code: "abc", reference: "ref-1" },
      }), { status: 200, headers: { "content-type": "application/json" } });
    }
    if (url.includes("/transaction/verify/ref-1")) {
      return new Response(JSON.stringify({
        status: true,
        message: "ok",
        data: {
          id: 1,
          reference: "ref-1",
          status: "success",
          amount: 9900,
          currency: "USD",
          customer: { email: "ba@acme.test", customer_code: "CUS_1" },
          plan: { plan_code: "PLN_pro" },
          subscription_code: "SUB_1",
          metadata: { companyId: "company-1", plan: "pro" },
        },
      }), { status: 200, headers: { "content-type": "application/json" } });
    }
    return new Response(JSON.stringify({ status: false, message: "unexpected" }), { status: 500 });
  }) as typeof fetch;

  const init = await paystack.initializeTransaction({
    email: "ba@acme.test",
    amountMinor: 9900,
    currency: "USD",
    planCode: "PLN_pro",
    callbackUrl: "https://MyLittleBA.test/billing/callback",
    metadata: { companyId: "company-1", plan: "pro" },
  });
  check("initializes a checkout", init.authorization_url.endsWith("/abc"));
  check("sends the plan code", JSON.stringify(calls[0].body).includes("PLN_pro"));
  check("sends the amount in minor units", JSON.stringify(calls[0].body).includes('"amount":9900'));

  const verified = await paystack.verifyTransaction("ref-1");
  check("verifies a transaction", verified.status === "success" && verified.customer?.customer_code === "CUS_1");
  check("parses checkout metadata", paystack.parsePaystackMetadata(verified.metadata).plan === "pro");
  check("parses string metadata", paystack.parsePaystackMetadata('{"plan":"team"}').plan === "team");
  check("tolerates missing metadata", Object.keys(paystack.parsePaystackMetadata(null)).length === 0);

  globalThis.fetch = originalFetch;

  console.log("");
  if (failures > 0) {
    console.error(`FAILED: ${failures} assertion(s) failed.`);
    process.exit(1);
  }
  console.log("PASSED: Paystack signatures, plans, checkout and verification behave correctly.");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});

export {};
