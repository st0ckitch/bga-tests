import { redirect } from "next/navigation";
import { cache } from "react";
import { requireUser } from "@/lib/auth";
import { currentUser, scopeFor, type CurrentUser } from "@/lib/auth/current";
import type { ScopeInfo } from "@/lib/auth/scope";

/** The signed-in user and their scope, computed once per request and shared by the layout and the page. */
export const session = cache(async (): Promise<{ user: CurrentUser; info: ScopeInfo }> => {
  await requireUser();
  const user = await currentUser();
  // Signed in but switched off (users.active = false): back to the login page with the reason.
  if (!user) redirect("/login?error=Inactive");
  return { user, info: await scopeFor(user) };
});
