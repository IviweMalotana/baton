"use client";

import Link from "next/link";
import { useState } from "react";

/**
 * GitHub connect control. The OAuth redirect is a normal navigation; the local
 * state only exists so the button can read "Connecting…" while it leaves.
 */
export function ConnectGithubButton({ connected }: { connected: boolean }) {
  const [busy, setBusy] = useState(false);

  if (connected) {
    return <span className="badge ok">Connected</span>;
  }

  return (
    <Link
      href="/api/oauth/github/start"
      className="btn"
      onClick={() => setBusy(true)}
      aria-busy={busy}
    >
      {busy ? "Connecting…" : "Connect GitHub"}
    </Link>
  );
}
