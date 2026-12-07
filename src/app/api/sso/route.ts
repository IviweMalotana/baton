import { redirect } from "next/navigation";
import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { createSession } from "@/lib/auth";
import { env } from "@/lib/env";
import { safeNext } from "@/lib/safe-next";
import { verifySsoTicket } from "@/lib/console/sso";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/**
 * Baton's side of the console single sign-on.
 *
 * The ticket says which platform admin is arriving. We find or create that
 * user, make sure they belong to the owner workspace, open a normal Baton
 * session and send them into the app. No password is involved.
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

export async function GET(request: Request) {
  const url = new URL(request.url);
  const ticket = verifySsoTicket({
    secret: env.CONSOLE_SSO_SECRET,
    ticket: url.searchParams.get("ticket"),
    product: "baton",
  });
  if (!ticket) {
    return NextResponse.json({ error: "invalid or expired ticket" }, { status: 401 });
  }

  const company = await ownerCompany();

  let user = await db.user.findUnique({ where: { email: ticket.email } });
  if (!user) {
    user = await db.user.create({
      data: {
        email: ticket.email,
        name: ticket.name ?? null,
        isPlatformAdmin: true,
      },
    });
  } else if (!user.isPlatformAdmin) {
    user = await db.user.update({
      where: { id: user.id },
      data: { isPlatformAdmin: true },
    });
  }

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

  // The platform owner should land in one workspace, not an ambiguous first
  // membership. Keep only the owner company for the single-login identity.
  await db.membership.deleteMany({
    where: { userId: user.id, companyId: { not: company.id } },
  });

  await createSession({ userId: user.id, email: user.email });
  redirect(safeNext(url.searchParams.get("next")));
}
