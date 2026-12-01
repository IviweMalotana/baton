/**
 * Unit test for the deterministic product-knowledge scanner's Prisma parser.
 *
 * Run: npx tsx scripts/test-knowledge-scanner.ts
 */

import {
  appRoutePath,
  collectRoutes,
  pagesRoutePath,
  parsePrismaEntities,
  routeFromSegments,
} from "../src/lib/knowledge/scanner";

let failures = 0;
function check(name: string, cond: boolean, detail?: string) {
  if (cond) console.log(`  ✅ ${name}`);
  else {
    failures++;
    console.log(`  ❌ ${name}${detail ? ` — ${detail}` : ""}`);
  }
}

const source = `
model Company {
  id        String   @id @default(cuid())
  name      String
  createdAt DateTime @default(now())
  members   Membership[]
}

model Membership {
  id        String   @id @default(cuid())
  role      String   @default("VIEWER")
  userId    String
  companyId String
  user      User     @relation(fields: [userId], references: [id])
  company   Company  @relation(fields: [companyId], references: [id])
}
`;

console.log("product knowledge scanner\n");

console.log("route parsing");
check(
  "App Router dynamic route",
  appRoutePath("src/app/(app)/orders/[id]/page.tsx") === "/orders/:id"
);
check("App Router root page", appRoutePath("src/app/page.tsx") === "/");
check(
  "App Router API route",
  appRoutePath("src/app/api/orders/[id]/route.ts") === "/api/orders/:id"
);
check(
  "Pages Router dynamic route",
  pagesRoutePath("src/pages/orders/[id].tsx") === "/orders/:id"
);
check("Pages Router index page", pagesRoutePath("src/pages/index.tsx") === "/");
check(
  "route groups, params and catch-alls normalize",
  routeFromSegments(["(marketing)", "[id]", "[...slug]"]) === "/:id/*"
);

const paths = [
  "src/app/orders/page.tsx",
  "src/app/api/orders/route.ts",
  "src/pages/settings.tsx",
  "node_modules/pkg/ignored/page.tsx",
];
const sources = new Map([
  [
    "src/app/api/orders/route.ts",
    "export async function GET() {}\nexport async function POST() {}",
  ],
]);
const routes = collectRoutes(paths, sources);
check(
  "collects page and API routes",
  routes.some((route) => route.kind === "page" && route.path === "/orders") &&
    routes.some((route) => route.kind === "page" && route.path === "/settings") &&
    routes.some((route) => route.kind === "api" && route.path === "/api/orders")
);
check(
  "detects multiple HTTP methods",
  routes.filter((route) => route.kind === "api").length === 2
);
check(
  "ignores excluded directories",
  !routes.some((route) => route.path.includes("node_modules"))
);

console.log("\nPrisma parser");
const entities = parsePrismaEntities(source, "prisma/schema.prisma");
check("parses each model", entities.length === 2, `${entities.length}`);
const company = entities.find((entity) => entity.name === "Company")!;
check("captures scalar fields", company.fields.some((field) => field.name === "name" && field.type === "String"));
check("marks @id fields", company.fields.some((field) => field.name === "id" && field.pk));
check(
  "does not turn DateTime into a relation",
  !company.relations.some((relation) => relation.to === "DateTime")
);
check(
  "captures relation targets",
  company.relations.some((relation) => relation.to === "Membership")
);

const membership = entities.find((entity) => entity.name === "Membership")!;
check(
  "marks relation fields as foreign keys",
  membership.fields.some((field) => field.name === "userId" && field.fk)
);
check(
  "records relation edges",
  membership.relations.some((relation) => relation.to === "User") &&
    membership.relations.some((relation) => relation.to === "Company")
);

console.log("");
if (failures > 0) {
  console.error(`FAILED: ${failures} assertion(s) failed.`);
  process.exit(1);
}
console.log("PASSED: scanner parses Prisma entities, fields and relations.");
