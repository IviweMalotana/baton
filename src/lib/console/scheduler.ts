/**
 * In-process daily snapshot for the platform console.
 *
 * The console is a page, not a separate scheduler service. This loop runs on
 * the always-on MyLittleBA server and calls the same protected snapshot endpoint a
 * cron would, on boot and then every CONSOLE_SNAPSHOT_INTERVAL_HOURS
 * (default 24). It is skipped on serverless and when the cron secret is unset.
 *
 * It deliberately uses HTTP rather than importing the collector: the
 * instrumentation hook is also compiled for the edge runtime, and pulling
 * Prisma/node:crypto into that bundle breaks the build.
 */
let started = false;

export function startConsoleSnapshotLoop(): void {
  if (started) return;
  if (!process.env.CONSOLE_CRON_SECRET) return;
  if (process.env.VERCEL) return;
  started = true;

  let running = false;
  const run = async () => {
    if (running) return;
    running = true;
    try {
      const base = (
        process.env.APP_URL ?? `http://127.0.0.1:${process.env.PORT ?? "3000"}`
      ).replace(/\/$/, "");
      const response = await fetch(`${base}/api/console/snapshot`, {
        method: "POST",
        headers: {
          authorization: `Bearer ${process.env.CONSOLE_CRON_SECRET}`,
        },
        cache: "no-store",
      });
      if (!response.ok) {
        console.error("[console] snapshot HTTP", response.status);
      }
    } catch (error) {
      console.error("[console] snapshot failed", error);
    } finally {
      running = false;
    }
  };

  const configured = Number(process.env.CONSOLE_SNAPSHOT_INTERVAL_HOURS ?? "24");
  const hours = Number.isFinite(configured) && configured > 0 ? configured : 24;

  // Let the server finish booting before the first capture.
  setTimeout(run, 90_000).unref?.();
  setInterval(run, hours * 60 * 60 * 1000).unref?.();
}
