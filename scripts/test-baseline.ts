/**
 * Unit test for the repository baseline's pure parsing and step scaffolding.
 * No DB/network.
 *
 * Run: npx tsx scripts/test-baseline.ts
 */

import { initialSteps, BASELINE_STEPS } from "../src/lib/baseline/runner";
import { parseFeature } from "../src/lib/baseline/style";

let failures = 0;
function check(name: string, cond: boolean, detail?: string) {
  if (cond) console.log(`  ok  ${name}`);
  else {
    failures++;
    console.log(`  FAIL ${name}${detail ? ` - ${detail}` : ""}`);
  }
}

const feature = `@checkout @regression
Feature: Saved payment methods
  As a returning customer
  I want to reuse a saved card
  So that checkout takes one step

  Scenario: A saved card is listed
    Given the customer has a saved card
    When they reach payment
    Then the card is selected

  Scenario Outline: A declined card
    Given the customer adds a card
    When it is declined
    Then the order is kept
    And the reason is shown
`;

console.log("\nbaseline\n");

console.log("steps");
const steps = initialSteps();
check("all six steps are present", steps.length === BASELINE_STEPS.length);
check("every step starts pending", steps.every((step) => step.status === "pending"));
check("scan is the first step", steps[0].key === "scan");

console.log("\nfeature parsing");
const parsed = parseFeature("requirements/checkout/REQ-abcd1234.feature", feature);
check("category comes from the path", parsed.category === "checkout");
check("feature title is read", parsed.featureTitle === "Saved payment methods");
check("tags are read", parsed.tags.includes("@checkout") && parsed.tags.includes("@regression"));
check("scenarios are counted", parsed.scenarios.length === 2);
check("given/when/then are counted", parsed.given === 2 && parsed.when === 2 && parsed.then === 2);
check("and is counted", parsed.and === 1);
check("narrative flags are read", parsed.asA === 1 && parsed.iWant === 1 && parsed.soThat === 1);

console.log(failures === 0 ? "\nbaseline: ok\n" : `\nbaseline: ${failures} failure(s)\n`);
if (failures > 0) process.exit(1);
