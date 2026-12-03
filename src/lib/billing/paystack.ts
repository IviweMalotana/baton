import { createHmac, timingSafeEqual } from "node:crypto";
import { env } from "../env";

/**
 * Minimal Paystack client: initialize a transaction, verify it, and validate
 * webhook signatures. No SDK.
 *
 * Paystack docs:
 * - initialize: POST /transaction/initialize
 * - verify:     GET  /transaction/verify/:reference
 * - webhook:    x-paystack-signature = HMAC-SHA512(raw body, secret key)
 */

const API = "https://api.paystack.co";

export interface PaystackMetadata {
  companyId?: string;
  plan?: string;
  userId?: string;
  [key: string]: unknown;
}

export interface PaystackTransaction {
  id?: number;
  reference: string;
  status: string;
  amount: number;
  currency: string;
  customer?: {
    email?: string;
    customer_code?: string;
  };
  plan?: {
    plan_code?: string;
    name?: string;
  } | null;
  subscription_code?: string | null;
  metadata?: PaystackMetadata | string | null;
}

export interface PaystackEvent {
  event: string;
  data: {
    id?: number | string;
    reference?: string;
    status?: string;
    amount?: number;
    currency?: string;
    customer?: { email?: string; customer_code?: string };
    plan?: { plan_code?: string; name?: string } | null;
    subscription_code?: string | null;
    metadata?: PaystackMetadata | string | null;
    [key: string]: unknown;
  };
}

interface PaystackResponse<T> {
  status: boolean;
  message: string;
  data: T;
}

async function request<T>(
  path: string,
  init: RequestInit,
  secret = env.PAYSTACK_SECRET_KEY
): Promise<T> {
  if (!secret) throw new Error("PAYSTACK_SECRET_KEY is not configured");
  const res = await fetch(`${API}${path}`, {
    ...init,
    headers: {
      Authorization: `Bearer ${secret}`,
      "Content-Type": "application/json",
      ...(init.headers ?? {}),
    },
  });
  const text = await res.text();
  let body: PaystackResponse<T> | null = null;
  try {
    body = JSON.parse(text) as PaystackResponse<T>;
  } catch {
    // handled below
  }
  if (!res.ok || !body?.status) {
    throw new Error(
      `Paystack ${init.method ?? "GET"} ${path} failed: ${res.status} ${
        body?.message ?? text.slice(0, 300)
      }`
    );
  }
  return body.data;
}

export async function initializeTransaction(args: {
  email: string;
  amountMinor: number;
  currency?: string;
  planCode?: string | null;
  callbackUrl: string;
  metadata: PaystackMetadata;
}): Promise<{ authorization_url: string; access_code: string; reference: string }> {
  const payload: Record<string, unknown> = {
    email: args.email,
    amount: args.amountMinor,
    currency: args.currency ?? env.PAYSTACK_CURRENCY,
    callback_url: args.callbackUrl,
    metadata: args.metadata,
  };
  if (args.planCode) payload.plan = args.planCode;
  return request("/transaction/initialize", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

/**
 * Is the configured Paystack key actually accepted? Presence of a value is not
 * proof: a rotated or revoked key still looks configured. Cached for five
 * minutes so a page render does not hammer the API.
 */
export async function verifyPaystackKey(): Promise<"ok" | "invalid" | "unconfigured"> {
  if (!env.PAYSTACK_SECRET_KEY) return "unconfigured";

  const cached = keyStatusCache;
  if (cached && Date.now() - cached.at < 5 * 60_000) return cached.status;

  let status: "ok" | "invalid";
  try {
    const res = await fetch(`${API}/balance`, {
      headers: { Authorization: `Bearer ${env.PAYSTACK_SECRET_KEY}` },
      cache: "no-store",
      signal: AbortSignal.timeout(4000),
    });
    status = res.ok ? "ok" : "invalid";
  } catch {
    status = "invalid";
  }
  keyStatusCache = { at: Date.now(), status };
  return status;
}

let keyStatusCache: { at: number; status: "ok" | "invalid" } | null = null;

export async function verifyTransaction(reference: string): Promise<PaystackTransaction> {
  return request(`/transaction/verify/${encodeURIComponent(reference)}`, {
    method: "GET",
  });
}

/** HMAC-SHA512 of the raw webhook body, as Paystack expects. */
export function paystackSignature(rawBody: Buffer | string, secret: string): string {
  const body = typeof rawBody === "string" ? Buffer.from(rawBody, "utf8") : rawBody;
  return createHmac("sha512", secret).update(body).digest("hex");
}

/** Constant-time comparison of x-paystack-signature. */
export function verifyPaystackSignature(
  rawBody: Buffer | string,
  signature: string | null | undefined,
  secret: string
): boolean {
  if (!signature || !secret) return false;
  const expected = paystackSignature(rawBody, secret);
  const given = Buffer.from(signature.trim());
  const wanted = Buffer.from(expected);
  return given.length === wanted.length && timingSafeEqual(given, wanted);
}

/** Metadata can come back as an object or a JSON string. */
export function parsePaystackMetadata(
  metadata: PaystackMetadata | string | null | undefined
): PaystackMetadata {
  if (!metadata) return {};
  if (typeof metadata === "object") return metadata;
  try {
    const parsed = JSON.parse(metadata);
    return parsed && typeof parsed === "object" ? (parsed as PaystackMetadata) : {};
  } catch {
    return {};
  }
}
