

/**
 * The console hostname.
 *
 * Set `CONSOLE_HOST` explicitly per environment. `CONSOLE_HOST=""` keeps the
 * console at `/console` only; there is no built-in production default, so a
 * missing value cannot silently expose a host. The middleware and the console
 * links both read this so they cannot disagree.
 */

export function consoleHost(): string {
  // Read process.env directly so a test (or a staged move) can change the host
  // without rebuilding the env module.
  return (process.env.CONSOLE_HOST ?? "").trim().toLowerCase();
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
