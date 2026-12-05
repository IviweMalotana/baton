/**
 * Unit test for the ZIP writer and handover naming. Pure logic.
 *
 * Run: npx tsx scripts/test-handover.ts
 */

import { createZip, crc32 } from "../src/lib/zip";
import { slugify } from "../src/lib/handover";

let failures = 0;
function check(name: string, cond: boolean, detail?: string) {
  if (cond) console.log(`  ✅ ${name}`);
  else {
    failures++;
    console.log(`  ❌ ${name}${detail ? ` — ${detail}` : ""}`);
  }
}

console.log("\nhandover\n");

check("CRC-32 matches the known value", crc32(Buffer.from("hello")) === 0x3610a686);
check("CRC-32 of empty data is zero", crc32(Buffer.alloc(0)) === 0);

const zip = createZip([
  { name: "README.md", data: "# Pack\n" },
  { name: "stories/S1.md", data: "story" },
]);
check("starts with the local file signature", zip.readUInt32LE(0) === 0x04034b50);
check("ends with the end-of-central-directory signature", zip.readUInt32LE(zip.length - 22) === 0x06054b50);
check("records two entries", zip.readUInt16LE(zip.length - 12) === 2);
check("contains the entry names", zip.includes(Buffer.from("README.md")) && zip.includes(Buffer.from("stories/S1.md")));
check("contains the file data", zip.includes(Buffer.from("# Pack\n")));

const binary = createZip([{ name: "prototype.html", data: Buffer.from("<html></html>") }]);
check("accepts binary entries", binary.includes(Buffer.from("<html></html>")));

check("slugs a title", slugify("Fix VAT rounding on invoice totals") === "fix-vat-rounding-on-invoice-totals");
check("strips punctuation", slugify("Saved cards (v2)!") === "saved-cards-v2");
check("never returns an empty slug", slugify("***") === "item");
check("caps slug length", slugify("x".repeat(200)).length <= 60);

console.log("");
if (failures > 0) {
  console.error(`FAILED: ${failures} assertion(s) failed.`);
  process.exit(1);
}
console.log("PASSED: handover ZIPs are valid and names are safe.");
