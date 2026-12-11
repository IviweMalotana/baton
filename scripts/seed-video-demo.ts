/**
 * Seed a clean, presentable workspace for the demo video.
 *
 * Idempotent: removes and recreates the demo company and user, so a recording
 * run always starts from the same state. Local/staging only — it writes a known
 * password and fabricated product data.
 *
 * Run: npx tsx scripts/seed-video-demo.ts
 */

import "./load-env";
import bcrypt from "bcryptjs";
import { db } from "../src/lib/db";
import { encryptSecret } from "../src/lib/crypto";

const DEMO = {
  company: "Northwind Coffee",
  slug: "video-demo",
  email: "alex@northwind.test",
  password: "demo-northwind-2026",
  name: "Alex Meyer",
};

const SCREENS = [
  ["Storefront home", "/", "Featured lots and current offers", ["loading", "empty", "error"]],
  ["Catalogue", "/catalogue", "Browse green coffee by origin and process", ["default", "empty", "error"]],
  ["Product detail", "/catalogue/:slug", "Lot detail, tasting notes and price breaks", ["default", "loading"]],
  ["Basket", "/basket", "Review lines before checkout", ["empty", "default", "error"]],
  ["Checkout", "/checkout", "Address, delivery and payment", ["default", "error", "success"]],
  ["Account", "/account", "Orders, invoices and saved addresses", ["default"]],
  ["Order detail", "/account/orders/:id", "Status, documents and reorder", ["loading", "default"]],
  ["Wholesale reorder", "/account/reorder/:id", "Repeat a past order at current prices", ["default", "empty", "error"]],
  ["Credit application", "/wholesale/apply", "Apply for wholesale terms", ["default", "success"]],
  ["Admin orders", "/admin/orders", "Operations view of every order", ["default", "empty"]],
] as const;

const COMPONENTS = [
  ["Header", "src/components/Header.tsx", "Global navigation with account and basket"],
  ["ProductCard", "src/components/ProductCard.tsx", "Lot card with origin, process and price"],
  ["PriceTable", "src/components/PriceTable.tsx", "Tiered pricing by quantity"],
  ["QuantityStepper", "src/components/QuantityStepper.tsx", "Accessible numeric input"],
  ["OrderTimeline", "src/components/OrderTimeline.tsx", "Fulfilment states for an order"],
  ["InvoiceBadge", "src/components/InvoiceBadge.tsx", "Paid, due and overdue states"],
  ["EmptyState", "src/components/EmptyState.tsx", "Shared empty-state block"],
  ["FormField", "src/components/FormField.tsx", "Label, hint and error wrapper"],
] as const;

const NOW = Date.now();

async function main() {
  const existing = await db.company.findUnique({ where: { slug: DEMO.slug } });
  if (existing) {
    await db.company.delete({ where: { id: existing.id } });
  }
  const oldUser = await db.user.findUnique({ where: { email: DEMO.email } });
  if (oldUser) {
    await db.user.delete({ where: { id: oldUser.id } });
  }

  const passwordHash = await bcrypt.hash(DEMO.password, 12);
  const user = await db.user.create({
    data: { email: DEMO.email, name: DEMO.name, passwordHash },
  });

  const company = await db.company.create({
    data: {
      name: DEMO.company,
      slug: DEMO.slug,
      about:
        "A specialty green-coffee importer supplying independent roasters and cafes across southern Africa.",
      voice:
        "Warm, plain-spoken, practical. Talks about lots, harvests and roast profiles rather than marketing claims.",
      plan: "business",
      billingStatus: "active",
      githubConnected: true,
      githubLogin: "northwind-coffee",
      githubDefaultRepo: "northwind/storefront",
    },
  });

  await db.membership.create({
    data: { userId: user.id, companyId: company.id, role: "OWNER" },
  });

  // A connected Jira makes the demo read like a real workspace in screenshots.
  await db.jiraConnection.create({
    data: {
      companyId: company.id,
      baseUrl: "https://northwind.atlassian.net",
      email: "ops@northwind.test",
      apiTokenCipher: encryptSecret("demo-token-not-a-real-jira-key"),
    },
  });

  const project = await db.project.create({
    data: {
      companyId: company.id,
      name: "Storefront",
      slug: "storefront",
      repoFullName: "northwind/storefront",
      jiraProjectKey: "SHOP",
      baselineAt: new Date(NOW - 1000 * 60 * 60 * 26),
    },
  });

  // ---- Current design truth -------------------------------------------------
  const graph = {
    repo: "northwind/storefront",
    capturedAt: new Date(NOW - 1000 * 60 * 60 * 26).toISOString(),
    screens: SCREENS.map(([name, route, purpose, states], index) => ({
      id: `screen-${index}`,
      name,
      route,
      purpose,
      states: [...states],
      confidence: "observed",
    })),
    routes: SCREENS.map(([, route]) => ({ path: route, kind: "page", method: "GET" })),
    components: COMPONENTS.map(([name, filePath, summary], index) => ({
      id: `component-${index}`,
      name,
      filePath,
      summary,
    })),
    entities: [],
    apis: [{ method: "POST", path: "/api/orders", summary: "Create an order" }],
    modules: [
      { name: "catalogue", summary: "Browsing and lot detail" },
      { name: "account", summary: "Orders, invoices and reorders" },
      { name: "admin", summary: "Operations" },
    ],
    counts: {
      screens: SCREENS.length,
      routes: SCREENS.length,
      components: COMPONENTS.length,
      entities: 0,
      apis: 1,
      modules: 3,
    },
  };

  const version = await db.designVersion.create({
    data: {
      companyId: company.id,
      projectId: project.id,
      label: "Code snapshot 10 Dec 2026",
      source: "code",
      graphJson: JSON.stringify(graph),
      hash: "a41f9c2e7b3d5011",
      commitSha: "9f2c1ab",
    },
  });

  // ---- Requests -------------------------------------------------------------
  const reorder = await db.request.create({
    data: {
      title: "Wholesale reorder for stockists",
      description:
        "Stockists still phone or email to repeat a regular order. Give them a reorder flow in the portal that keeps their tier price, MOQ and artwork choice, and tells them when something has changed.",
      type: "FEATURE",
      status: "AWAITING_APPROVAL",
      priority: "high",
      companyId: company.id,
      projectId: project.id,
      createdById: user.id,
      repoFullName: "northwind/storefront",
      discoveryState: "confirmed",
      discoveryBrief:
        "Rebuild repeat ordering for wholesale customers. Today it is a phone call; the goal is a two-minute reorder that respects current pricing.",
      discoveryTranscript:
        "Alex: Most stockists order the same three or four lots every month.\nBA: What breaks today?\nAlex: They email a list, we re-key it, and tier prices change without anyone noticing.",
    },
    include: {},
  });

  await db.brd.create({
    data: {
      requestId: reorder.id,
      narrative:
        "Wholesale customers repeat the same orders every few weeks. Today that means a phone call or an email, and the operations team re-keys it into the portal. Prices move with the harvest, so a repeat order can quietly be placed at last season's tier.\n\nThis change gives stockists a reorder action on any past order. It keeps the lines they had, applies current tier pricing and MOQ, and shows exactly what changed before they confirm. Anything discontinued is removed with a reason. The order is then identical in every other respect to a normal checkout.",
      gherkin: `Feature: Reorder a previous order
  As a wholesale stockist
  I want to repeat a past order
  So that a regular pack run takes minutes instead of a phone call

  Scenario: Reorder with a tier change
    Given I am signed in as a stockist with a past order
    When I choose to reorder it
    Then I see the current tier price for every line
    And I am told which lines changed price or MOQ
    And I can confirm or adjust quantities before checkout

  Scenario: A discontinued line
    Given a line on the past order is discontinued
    When I reorder
    Then that line is removed and explained
    And the rest of the order still goes through`,
      acceptanceCriteria: JSON.stringify([
        "A past order can be reordered in one action from the order detail page.",
        "Current tier price and MOQ are shown for every line before confirmation.",
        "Changed lines are highlighted with the previous value and the new one.",
        "Discontinued lines are removed with a reason and do not block the order.",
        "The reorder creates a normal order with the same delivery address and artwork.",
      ]),
      devOpsNotes: JSON.stringify([
        "No infrastructure change: reuses the existing order API and price tables.",
      ]),
      model: "deepseek-flash",
    },
  });

  const diagramSpecs = [
    [
      "process",
      "Reorder process",
      `flowchart LR
  A[Order history] --> B[Open past order]
  B --> C{Reorder}
  C --> D[Re-price at current tier]
  D --> E{Changes?}
  E -- Yes --> F[Show changes]
  E -- No --> G[Confirm]
  F --> G
  G --> H[Create order]`,
    ],
    [
      "state",
      "Reorder states",
      `stateDiagram-v2
  [*] --> Reviewing
  Reviewing --> Adjusted: change quantity
  Adjusted --> Reviewing: recalculate
  Reviewing --> Confirmed: confirm
  Confirmed --> [*]`,
    ],
    [
      "bpmn",
      "Who does what",
      `flowchart TD
  subgraph Stockist
    S1[Open order] --> S2[Review changes]
    S2 --> S3[Confirm]
  end
  subgraph Operations
    O1[Order lands in queue]
    O2[Pick and pack]
  end
  S3 --> O1 --> O2`,
    ],
    [
      "architecture",
      "Reuse, not rebuild",
      `flowchart LR
  UI[Portal] --> API[Order API]
  API --> PRICE[Pricing service]
  API --> DB[(Orders)]
  UI --> ART[Artwork store]`,
    ],
  ] as const;

  for (const [kind, title, source] of diagramSpecs) {
    await db.diagram.create({
      data: {
        companyId: company.id,
        requestId: reorder.id,
        kind,
        title,
        source,
        model: "deepseek-flash",
      },
    });
  }

  await db.prototype.create({
    data: {
      companyId: company.id,
      requestId: reorder.id,
      title: "Reorder walkthrough",
      model: "deepseek-flash",
      html: `<!doctype html><html><head><meta charset="utf-8"><style>
        body{font-family:system-ui,sans-serif;margin:0;background:#f6f4f1;color:#1a1a1a}
        .wrap{max-width:520px;margin:0 auto;padding:24px}
        h1{font-size:20px;margin:0 0 4px}p.sub{margin:0 0 18px;color:#666;font-size:13px}
        .card{background:#fff;border:1px solid #e3ded7;padding:16px;margin-bottom:12px}
        .row{display:flex;justify-content:space-between;font-size:14px;padding:6px 0;border-bottom:1px solid #f0ece6}
        .row:last-child{border:0}.old{color:#a33;text-decoration:line-through;font-size:12px}
        .note{background:#fdf6e6;border:1px solid #f0dfae;padding:10px;font-size:12px;margin:12px 0}
        button{width:100%;padding:12px;background:#1a1a1a;color:#fff;border:0;font-size:14px}
      </style></head><body><div class="wrap">
        <h1>Reorder NW-1042</h1><p class="sub">6 lines · delivery to Cape Town</p>
        <div class="card">
          <div class="row"><span>Ethiopia Guji · 60kg</span><span>R 28,400</span></div>
          <div class="row"><span>Colombia Huila · 30kg</span><span>R 13,950 <span class="old">R 12,600</span></span></div>
          <div class="row"><span>Brazil Cerrado · 60kg</span><span>R 21,300</span></div>
        </div>
        <div class="note">Colombia Huila moved to Tier 3: the 30kg line meets the new 30kg MOQ, price updated.</div>
        <button>Confirm reorder</button>
      </div></body></html>`,
    },
  });

  const storySpecs = [
    ["SHOP-1", "Reorder a previous order", "stockist", "repeat a past order", "a regular pack run takes minutes", "S"],
    ["SHOP-2", "See changed prices before confirming", "stockist", "see which lines changed", "I am not surprised at checkout", "S"],
    ["SHOP-3", "Remove discontinued lines automatically", "stockist", "have discontinued lines removed", "I do not have to work out what is gone", "XS"],
    ["SHOP-4", "Keep the original artwork", "stockist", "reuse the artwork on the order", "production does not need a new file", "S"],
  ] as const;

  for (const [key, title, asA, iWant, soThat, size] of storySpecs) {
    await db.story.create({
      data: {
        companyId: company.id,
        requestId: reorder.id,
        key,
        title,
        asA,
        iWant,
        soThat,
        size,
        acceptance: JSON.stringify(["Reorder completes with current pricing."]),
        status: "approved",
        sortOrder: storySpecs.findIndex((s) => s[0] === key),
      },
    });
  }

  // ---- Proposed truth for that request --------------------------------------
  const proposedScreens = [
    ["Order detail", "/account/orders/:id", "Existing screen: add the reorder action", "changed"],
    ["Wholesale reorder", "/account/reorder/:id", "New screen: review current prices and confirm", "new"],
    ["Basket", "/basket", "Existing screen: accepts reordered lines", "reused"],
    ["Reorder confirmed", "/account/orders/:id?reordered=1", "Success state on the order detail", "new"],
  ] as const;

  await db.designProposal.create({
    data: {
      companyId: company.id,
      requestId: reorder.id,
      baseVersionId: version.id,
      status: "approved",
      version: 2,
      summary:
        "Reuse the order detail, basket and pricing table. Add one reorder screen and a confirmation state; no new components are needed beyond a change-summary row.",
      proposedJson: JSON.stringify({
        screens: proposedScreens.map(([name, route, purpose, change], index) => ({
          id: `proposal-${index}`,
          name,
          route,
          purpose,
          states: ["default", "empty", "error"],
          confidence: "proposed",
          change,
        })),
        components: [
          { name: "OrderTimeline", change: "reused", detail: "Unchanged; the timeline already covers the new order." },
          { name: "PriceTable", change: "reused", detail: "Adds an optional previous-price column." },
          { name: "QuantityStepper", change: "reused", detail: "Used as-is for changing quantities." },
          { name: "ChangeSummaryRow", change: "new", detail: "Shows previous and current price or MOQ for one line." },
        ],
        flows: [
          "Order detail → Reorder → Review changes → Confirm → Order detail (success)",
        ],
      }),
      diffJson: JSON.stringify(
        proposedScreens.map(([name, , , change]) => ({
          type: change,
          target: name,
          detail:
            change === "new"
              ? "New screen proposed by this request."
              : change === "reused"
                ? "Existing screen reused without changes."
                : "Existing screen affected by this request.",
        }))
      ),
      model: "deepseek-flash",
    },
  });

  // ---- A request further along the pipeline ---------------------------------
  const artwork = await db.request.create({
    data: {
      title: "Artwork approvals for print runs",
      description:
        "Every print run needs a signed-off artwork version. Today that happens over WhatsApp and versions get mixed up; give operations a queue with an audit trail.",
      type: "FEATURE",
      status: "READY_FOR_DEV",
      priority: "normal",
      companyId: company.id,
      projectId: project.id,
      createdById: user.id,
      repoFullName: "northwind/storefront",
      discoveryState: "confirmed",
      teamValidatedAt: new Date(NOW - 1000 * 60 * 60 * 5),
    },
  });

  const taskSpecs = [
    ["ba", "spec", "Validate the artwork states", "Draft the state model and the rules that move artwork between draft, submitted, approved and rejected.", []],
    ["ux", "flow", "Approval queue flow", "Queue, detail and decision states for operations.", ["ba-spec"]],
    ["copy", "labels", "Approval copy", "Buttons, empty states and rejection reasons.", ["ux-flow"]],
    ["frontend", "queue", "Build the approval queue", "List, filters and status chips using existing components.", ["ux-flow", "copy-labels"]],
    ["frontend", "detail", "Artwork detail and versions", "Version list with download and compare.", ["ux-flow", "copy-labels"]],
    ["backend", "states", "Artwork state machine", "Transitions, audit rows and order hold.", ["ba-spec"]],
    ["devops", "config", "Storage for artwork versions", "Object storage lifecycle and retention.", ["backend-states"]],
    ["qa", "tests", "Approval regression", "Approve, reject and resubmit paths.", ["frontend-queue", "backend-states"]],
    ["docs", "runbook", "Operations runbook", "How to handle a disputed approval.", ["qa-tests"]],
  ] as const;

  for (const [role, key, title, brief, dependsOn] of taskSpecs) {
    await db.deliveryTask.create({
      data: {
        requestId: artwork.id,
        role,
        key,
        title,
        brief,
        status: "validated",
        dependsOn: JSON.stringify(dependsOn),
        sortOrder: taskSpecs.findIndex((t) => t[0] === role && t[1] === key),
        validatedAt: new Date(NOW - 1000 * 60 * 60 * 6),
      },
    });
  }

  console.log("Seeded video demo:");
  console.log(`  company ${company.name} (${company.slug})`);
  console.log(`  login  ${DEMO.email} / ${DEMO.password}`);
  console.log(`  request ${reorder.title}`);
  console.log(`  request ${artwork.title}`);
}

void main().finally(() => db.$disconnect());
