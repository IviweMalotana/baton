"use server";

import { redirect } from "next/navigation";
import { destroySession } from "@/lib/auth";

/**
 * Console sign-out. The console has its own login page, so this must not rely
 * on the host rewrite that maps `/login` to it.
 */
export async function logoutConsole(): Promise<void> {
  destroySession();
  redirect("/console/login");
}
