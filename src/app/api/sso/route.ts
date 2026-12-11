import { redirect } from "next/navigation";
import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { createSession } from "@/lib/auth";
import { env } from "@/lib/env";
import { safeNext } from "@/lib/safe-next";
import { verifySsoTicket } from "@/lib/console/sso";
import { auditEvent } from "@/lib/audit";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/**
 * MyLittleBA's side of the console single sign-on.
 *
 * The console is the only login. A ticket is short-lived, product-scoped and
 * single-use: its jti is claimed in the database before any session is created,
 * so a captured ticket cannot be replayed. A ticket never promotes an arbitrary
 * account to platform admin — only a known platform-admin email may arrive this
 * way.
 */
async function ownerCompany() {
  const configured = process.env.CONSOLE_SSO_COMPANY_SLUG?.trim();
  if (configured) {
    const company = await db.company.findUnique({ where: { slug: configured } });
    if (company) return company;
  }
  const oldest = await db.company.findFirst({
    orderBy: { createdAt: "asc" },
  });
  if (oldest) return oldest;
  return db.company.create({
    data: { name: "Platform", slug: "platform" },
  });
}

function platformAdminEmails(): Set<string> {
  return new Set(
    (process.env.PLATFORM_ADMIN_EMAILS ?? "")
      .split(",")
      .map((email) => email.trim().toLowerCase())
      .filter(Boolean)
  );
}

export async function GET(request: Request) {
  const url = new URL(request.url);
  const ticket = verifySsoTicket({
    // Prefer the product-specific secret; fall back to the shared one while the
    // console rolls out per-product secrets.
    secret: env.CONSOLE_SSO_SECRET_MyLittleBA || env.CONSOLE_SSO_SECRET,
    ticket: url.searchParams.get("ticket"),
    product: "MyLittleBA",
  });
  if (!ticket) {
    return NextResponse.json({ error: "invalid or expired ticket" }, { status: 401 });
  }

  // Single use. The insert is the atomic claim: a second redemption of the same
  // jti violates the primary key and is rejected.
  try {
    await db.ssoRedemption.create({
      data: {
        jti: ticket.jti,
        product: ticket.product,
        email: ticket.email,
        expiresAt: new Date(ticket.exp * 1000),
      },
    });
  } catch {
    return NextResponse.json({ error: "ticket already used" }, { status: 401 });
  }
  // Opportunistic cleanup; a failure here must never block a valid sign-in.
  await db.ssoRedemption
    .deleteMany({ where: { expiresAt: { lt: new Date(Date.now() - 60_000) } } })
    .catch(() => undefined);

  const email = ticket.email.toLowerCase();
  const admins = platformAdminEmails();
  const existing = await db.user.findUnique({ where: { email } });

  // Only a known platform-admin identity may arrive through SSO. A leaked
  // ticket therefore cannot mint a new owner for an arbitrary address.
  if (!existing && !admins.has(email)) {
    return NextResponse.json({ error: "not a platform admin" }, { status: 403 });
  }
  if (existing && !existing.isPlatformAdmin && !admins.has(email)) {
    return NextResponse.json({ error: "not a platform admin" }, { status: 403 });
  }

  const user =
    existing ??
    (await db.user.create({
      data: {
        email,
        name: ticket.name ?? null,
        isPlatformAdmin: true,
      },
    }));

  if (!user.isPlatformAdmin) {
    await db.user.update({
      where: { id: user.id },
      data: { isPlatformAdmin: true },
    });
  }

  const company = await ownerCompany();
  const membership = await db.membership.findFirst({
    where: { userId: user.id, companyId: company.id },
  });
  if (membership) {
    if (membership.role !== "OWNER") {
      await db.membership.update({
        where: { id: membership.id },
        data: { role: "OWNER" },
      });
    }
  } else {
    await db.membership.create({
      data: { userId: user.id, companyId: company.id, role: "OWNER" },
    });
  }

  await auditEvent({
    companyId: company.id,
    actorId: user.id,
    actorEmail: user.email,
    action: "sso.redeemed",
    metadata: {
      product: ticket.product,
      jti: ticket.jti,
      ip: request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? null,
      userAgent: request.headers.get("user-agent")?.slice(0, 200) ?? null,
    },
  });

  await createSession({ userId: user.id, email: user.email });
  redirect(safeNext(url.searchParams.get("next")));
}
