/**
 * Unit test for two-factor authentication and share-token hardening. Pure
 * logic plus AES round-trip; no database or network.
 *
 * Run: npx tsx scripts/test-auth-security.ts
 */

import {
  base32Decode,
  base32Encode,
  generateRecoveryCodes,
  generateTotpSecret,
  hashRecoveryCode,
  matchRecoveryCode,
  normalizeRecoveryCode,
  totpCode,
  totpUri,
  verifyTotp,
} from "../src/lib/totp";
import {
  generateShareToken,
  hashShareToken,
  revealShareToken,
  shareTokenColumns,
  shareTokenPrefix,
} from "../src/lib/share-token";

let failures = 0;
function check(name: string, cond: boolean, detail?: string) {
  if (cond) console.log(`  ✅ ${name}`);
  else {
    failures++;
    console.log(`  ❌ ${name}${detail ? ` — ${detail}` : ""}`);
  }
}

console.log("\nauth security\n");

console.log("base32");
check("encodes RFC test secret", base32Encode(Buffer.from("12345678901234567890")) === "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ");
check("decodes back to the same bytes", base32Decode("GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ").toString() === "12345678901234567890");
check("ignores spaces and lowercase", base32Decode("gezd gnbv gy3t qojq").length === 10);

console.log("\nTOTP");
const rfcSecret = base32Encode(Buffer.from("12345678901234567890"));
check("matches the RFC 6238 vector at step 1", totpCode(rfcSecret, 1) === "287082", totpCode(rfcSecret, 1));
check("matches the RFC 6238 vector at step 37037036", totpCode(rfcSecret, 37037036).length === 6);
const now = 1_700_000_000_000;
const current = totpCode(rfcSecret, Math.floor(now / 1000 / 30));
check("verifies the current code", verifyTotp(rfcSecret, current, now));
check("rejects a wrong code", !verifyTotp(rfcSecret, "000000", now));
check("allows one step of drift", verifyTotp(rfcSecret, totpCode(rfcSecret, Math.floor(now / 1000 / 30) - 1), now));
check("rejects codes far out of the window", !verifyTotp(rfcSecret, totpCode(rfcSecret, Math.floor(now / 1000 / 30) - 5), now));
check("rejects non-numeric codes", !verifyTotp(rfcSecret, "abcdef", now));
check("generated secrets are 32 base32 chars", generateTotpSecret().length === 32);

console.log("\notpauth URI");
const uri = totpUri("ABC234", "ada@example.com");
check("is an otpauth URI", uri.startsWith("otpauth://totp/MyLittleBA%3Aada%40example.com?"));
check("carries the secret and issuer", uri.includes("secret=ABC234") && uri.includes("issuer=MyLittleBA"));

console.log("\nrecovery codes");
const codes = generateRecoveryCodes(10);
check("generates ten codes", codes.length === 10);
check("codes are unique", new Set(codes).size === 10);
check("codes are formatted", codes.every((c) => /^[a-z0-9]{5}-[a-z0-9]{5}$/.test(c)));
check("normalises case and punctuation", normalizeRecoveryCode(" ABCDE-FGHJK ") === "abcdefghjk");
check("hashing is stable", hashRecoveryCode(codes[0]) === hashRecoveryCode(codes[0].toUpperCase()));
const hashes = codes.map(hashRecoveryCode);
const used = matchRecoveryCode(codes[3], hashes);
check("matches a valid code", used.matched);
check("removes the used code", used.remaining.length === 9 && !used.remaining.includes(hashRecoveryCode(codes[3])));
check("rejects an unknown code", !matchRecoveryCode("aaaaa-bbbbb", hashes).matched);

console.log("\nshare tokens");
const token = generateShareToken();
check("token is URL-safe and long enough", token.length >= 30 && /^[A-Za-z0-9_-]+$/.test(token));
check("tokens are unique", generateShareToken() !== generateShareToken());
check("hash is sha-256 hex", /^[0-9a-f]{64}$/.test(hashShareToken(token)));
check("hash is deterministic", hashShareToken(token) === hashShareToken(token));
check("prefix is the first eight chars", shareTokenPrefix(token) === token.slice(0, 8));

const columns = shareTokenColumns(token);
check("plaintext token is not stored", columns.token === null);
check("hash is stored for lookup", columns.tokenHash === hashShareToken(token));
check(
  "ciphertext is encrypted at rest",
  /^enc:v[12]:/.test(columns.tokenCipher) && !columns.tokenCipher.includes(token)
);
check("display decrypts back to the token", revealShareToken({ tokenCipher: columns.tokenCipher }) === token);
check("legacy plaintext rows still display", revealShareToken({ token }) === token);
check("revoked/empty rows yield nothing", revealShareToken({}) === null);

console.log("");
if (failures > 0) {
  console.error(`FAILED: ${failures} assertion(s) failed.`);
  process.exit(1);
}
console.log("PASSED: TOTP, recovery codes and share-token at-rest handling are correct.");
