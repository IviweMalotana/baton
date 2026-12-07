"use server";

import { revalidatePath } from "next/cache";
import { requireUser } from "@/lib/guards";
import { collectAll } from "@/lib/console/collect";

/**
 * Manual refresh from the console page. The scheduled job uses the same
 * collection path through /api/console/snapshot.
 */
export async function refreshConsole(): Promise<void> {
  const user = await requireUser();
  if (!user.isPlatformAdmin) throw new Error("Platform admin only");

  await collectAll();
  revalidatePath("/console");
}
