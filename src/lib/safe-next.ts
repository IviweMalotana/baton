/**
 * Only allow a same-site relative path after sign-in. Keeps the console's
 * host-rewrite login on `/console` without turning `next` into an open redirect.
 */
export function safeNext(raw: FormDataEntryValue | string | null): string {
  const value = String(raw ?? "");
  if (!value.startsWith("/") || value.startsWith("//") || value.includes("\\")) {
    return "/dashboard";
  }
  return value;
}
