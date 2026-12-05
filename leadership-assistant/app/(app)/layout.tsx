import type { ReactNode } from "react";
import { signOut } from "@/lib/auth";
import { isPreviewMode } from "@/lib/auth/preview";
import { session } from "@/lib/ui/shell/session";
import { Shell } from "@/lib/ui/shell/Shell";

export const dynamic = "force-dynamic";

/** Every signed-in page sits inside the dashboard shell. The login page is outside this group. */
export default async function AppLayout({ children }: { children: ReactNode }) {
  const { user, info } = await session();
  async function signOutAction() {
    "use server";
    await signOut({ redirectTo: "/login" });
  }
  // The footer names the account that is signed in. While an admin views as someone else, the amber
  // bar on the Assistant page names that person; the footer keeps the admin's own name and roles.
  const viewing = !!user.viewAs;
  const name = (viewing ? user.name : (info.staffName ?? user.name)) ?? "";
  const roles = viewing ? user.roles : info.roles;
  return (
    <Shell user={{ name, email: user.email, roles, isAdmin: user.isAdmin }} preview={isPreviewMode()} signOut={signOutAction}>
      {children}
    </Shell>
  );
}
