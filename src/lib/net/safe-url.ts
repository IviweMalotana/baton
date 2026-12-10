import type dnsType from "node:dns/promises";
import type netType from "node:net";

/**
 * Server-side URL safety.
 *
 * Tenant admins configure the app/preview URLs that the browser worker visits,
 * and the worker holds database and provider credentials. Without a check, a
 * configured URL can point the worker at cloud metadata, loopback or another
 * internal service (SSRF).
 *
 * Node built-ins are loaded through `process.getBuiltinModule` rather than a
 * static import: this module ends up in the server bundle, and static `node:`
 * imports are not externalised by the webpack layer Next uses here.
 */

type DnsModule = typeof dnsType;
type NetModule = typeof netType;

function builtin<T>(name: string): T {
  const proc = process as unknown as {
    getBuiltinModule?: (id: string) => unknown;
  };
  if (typeof proc.getBuiltinModule !== "function") {
    throw new Error("Node built-in modules are unavailable in this runtime");
  }
  return proc.getBuiltinModule(name) as T;
}

const dns = () => builtin<DnsModule>("node:dns/promises");
const net = () => builtin<NetModule>("node:net");

function isPrivateIpv4(address: string): boolean {
  const parts = address.split(".").map(Number);
  if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) {
    return true; // malformed: treat as unsafe
  }
  const [a, b] = parts;
  if (a === 0 || a === 10 || a === 127) return true;
  if (a === 169 && b === 254) return true; // link-local + cloud metadata
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  if (a === 100 && b >= 64 && b <= 127) return true; // carrier-grade NAT
  if (a === 192 && b === 0) return true;
  if (a === 198 && (b === 18 || b === 19)) return true;
  if (a >= 224) return true; // multicast and reserved
  return false;
}

function isPrivateAddress(address: string): boolean {
  const netmod = net();
  if (netmod.isIPv4(address)) return isPrivateIpv4(address);
  if (!netmod.isIPv6(address)) return true;
  const lower = address.toLowerCase();
  if (lower === "::" || lower === "::1") return true;
  if (lower.startsWith("fe80") || lower.startsWith("fc") || lower.startsWith("fd")) return true;
  // IPv4-mapped IPv6 (::ffff:127.0.0.1) — check the embedded address.
  const mapped = lower.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/);
  if (mapped) return isPrivateIpv4(mapped[1]);
  if (lower.startsWith("::ffff:")) {
    const hex = lower.slice("::ffff:".length);
    if (/^[0-9a-f]{1,4}:[0-9a-f]{1,4}$/.test(hex)) {
      const [hi, lo] = hex.split(":").map((part) => parseInt(part, 16));
      const ipv4 = `${(hi >> 8) & 255}.${hi & 255}.${(lo >> 8) & 255}.${lo & 255}`;
      return isPrivateIpv4(ipv4);
    }
  }
  return false;
}

export class UnsafeUrlError extends Error {}

const BLOCKED_HOSTS = new Set(["localhost", "metadata.google.internal", "metadata"]);

/**
 * Validate a URL and resolve it. Throws {@link UnsafeUrlError} for non-http(s)
 * schemes, credentials in the URL, localhost names, and private/loopback/
 * link-local/metadata addresses.
 *
 * DNS is resolved at call time; callers should re-check after redirects.
 */
export async function assertPublicHttpUrl(raw: string): Promise<URL> {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new UnsafeUrlError("not a valid URL");
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new UnsafeUrlError("only http(s) URLs are allowed");
  }
  if (url.username || url.password) {
    throw new UnsafeUrlError("credentials in the URL are not allowed");
  }
  const host = url.hostname.toLowerCase().replace(/\.$/, "");
  if (
    !host ||
    BLOCKED_HOSTS.has(host) ||
    host.endsWith(".localhost") ||
    host.endsWith(".internal") ||
    host.endsWith(".local")
  ) {
    throw new UnsafeUrlError(`host ${host} is not allowed`);
  }
  // A literal IP can be checked without DNS.
  if (net().isIP(host)) {
    if (isPrivateAddress(host)) throw new UnsafeUrlError(`address ${host} is private`);
    return url;
  }
  let addresses: Array<{ address: string }>;
  try {
    addresses = await dns().lookup(host, { all: true, verbatim: true });
  } catch {
    throw new UnsafeUrlError(`could not resolve ${host}`);
  }
  if (addresses.length === 0) throw new UnsafeUrlError(`could not resolve ${host}`);
  for (const entry of addresses) {
    if (isPrivateAddress(entry.address)) {
      throw new UnsafeUrlError(`${host} resolves to a private address`);
    }
  }
  return url;
}

/** True when the URL is a plain public http(s) URL. Never throws. */
export async function isPublicHttpUrl(raw: string): Promise<boolean> {
  try {
    await assertPublicHttpUrl(raw);
    return true;
  } catch {
    return false;
  }
}

/** Cheap, DNS-free check for a hostname used in a preview template. */
export function isUnsafeHostname(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/\.$/, "");
  if (!host) return true;
  if (BLOCKED_HOSTS.has(host) || host.endsWith(".localhost") || host.endsWith(".internal") || host.endsWith(".local")) {
    return true;
  }
  try {
    if (net().isIP(host)) return isPrivateAddress(host);
  } catch {
    return true; // no Node runtime (e.g. edge build): fail closed
  }
  return false;
}
