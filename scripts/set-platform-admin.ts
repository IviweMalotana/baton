import "./load-env";
import { db } from "../src/lib/db";

/**
 * Grant or revoke platform admin for one email.
 *
 *   npx tsx scripts/set-platform-admin.ts you@example.com
 *   npx tsx scripts/set-platform-admin.ts you@example.com --revoke
 */
async function main() {
  const email = (process.argv[2] ?? "").trim().toLowerCase();
  if (!email) throw new Error("usage: set-platform-admin.ts <email> [--revoke]");
  const revoke = process.argv.includes("--revoke");

  const user = await db.user.findUnique({ where: { email }, select: { id: true } });
  if (!user) throw new Error(`no user with email ${email}`);

  await db.user.update({
    where: { id: user.id },
    data: { isPlatformAdmin: !revoke },
  });
  console.log(`${revoke ? "revoked" : "granted"} platform admin for ${email}`);
  await db.$disconnect();
}

main().catch(async (err) => {
  console.error(err);
  await db.$disconnect();
  process.exit(1);
});
