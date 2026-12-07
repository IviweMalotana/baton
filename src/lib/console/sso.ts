import { createHmac, timingSafeEqual } from "node:crypto";

/**
 * The console's single sign-on ticket.
 *
 * The console is the only login. Each product keeps its own session, so the
 * console mints a short-lived, product-scoped ticket and redirects to that
 * product's SSO endpoint. The endpoint verifies the same secret, finds or
 * provisions the local account, and opens a normal session.
 *
 * The ticket never carries a password or a long-lived token. It expires in
 * two minutes, is scoped to one product, and is only minted for a platform
 * admin with a console session. Keep this contract byte-identical in Baton,
 * Sales Assist and the BDP API.
 */

export type SsoProduct = "baton" | "bdp" | "sales";

export const SSO_PRODUCTS: SsoProduct[] = ["baton", "bdp", "sales"];

const TTL_SECONDS = 120;

export interface SsoTicket {
  v: 1;
  email: string;
  name?: string;
  product: SsoProduct;
  iat: number;
  exp: number;
}

export function isSsoProduct(value: unknown): value is SsoProduct {
  return typeof value === "string" && (SSO_PRODUCTS as string[]).includes(value);
}

function base64url(input: Buffer | string): string {
  return Buffer.from(input).toString("base64url");
}

function sign(secret: string, payload: string): string {
  return createHmac("sha256", secret).update(payload).digest("base64url");
}

export function signSsoTicket(input: {
  secret: string;
  email: string;
  name?: string;
  product: SsoProduct;
  now?: number;
  ttlSeconds?: number;
}): string {
  if (!input.secret) throw new Error("CONSOLE_SSO_SECRET is not set");
  const now = Math.floor((input.now ?? Date.now()) / 1000);
  const ticket: SsoTicket = {
    v: 1,
    email: input.email.trim().toLowerCase(),
    name: input.name,
    product: input.product,
    iat: now,
    exp: now + (input.ttlSeconds ?? TTL_SECONDS),
  };
  const body = base64url(JSON.stringify(ticket));
  return `${body}.${sign(input.secret, body)}`;
}

export interface VerifySsoInput {
  secret: string;
  ticket: string | null | undefined;
  product: SsoProduct;
  now?: number;
}

export function verifySsoTicket(input: VerifySsoInput): SsoTicket | null {
  if (!input.secret || !input.ticket) return null;
  const [body, signature] = input.ticket.split(".");
  if (!body || !signature) return null;

  const expected = sign(input.secret, body);
  const left = Buffer.from(signature);
  const right = Buffer.from(expected);
  if (left.length !== right.length || !timingSafeEqual(left, right)) return null;

  let ticket: SsoTicket;
  try {
    ticket = JSON.parse(Buffer.from(body, "base64url").toString("utf8"));
  } catch {
    return null;
  }

  const now = Math.floor((input.now ?? Date.now()) / 1000);
  if (ticket.v !== 1) return null;
  if (typeof ticket.email !== "string" || !ticket.email) return null;
  if (ticket.product !== input.product) return null;
  if (!Number.isFinite(ticket.exp) || ticket.exp < now) return null;
  if (Number.isFinite(ticket.iat) && ticket.iat > now + 120) return null;

  return ticket;
}
