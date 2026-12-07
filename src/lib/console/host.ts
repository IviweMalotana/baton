import { env } from "../env";

/**
 * The console hostname.
 *
 * Defaults to the platform admin address. `CONSOLE_HOST=""` keeps the console
 * at `/console` only; another value supports a staged move. The middleware and
 * the console links both read this so they cannot disagree.
 */
export const DEFAULT_CONSOLE_HOST = "admin.bedifferentpackaging.com";

export function consoleHost(): string {
  return env.CONSOLE_HOST.trim().toLowerCase();
}

/** Normalise a request host (strip port, lowercase) before comparison. */
export function requestHost(host: string | null | undefined): string {
  return (host ?? "").split(":")[0].trim().toLowerCase();
}

/** True when this request is being served on the console host. */
export function isConsoleHost(host: string | null | undefined): boolean {
  const target = consoleHost();
  return target !== "" && requestHost(host) === target;
}
