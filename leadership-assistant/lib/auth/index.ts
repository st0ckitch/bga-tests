/**
 * Auth.js: Google sign-in, @bga.ge Workspace accounts only, JWT sessions with a hard 12-hour limit.
 */
import NextAuth, { type DefaultSession } from "next-auth";
import Google from "next-auth/providers/google";
import { redirect } from "next/navigation";
import { getDb } from "@/db";
import type { Role } from "@/db/schema";
import { ALLOWED_DOMAIN, extraAllowedEmails, isAllowedGoogleProfile } from "./domain";
import { isPreviewMode, PREVIEW_USER } from "./preview";
import { loadSessionUser, upsertUserOnLogin, type SessionUser } from "./users";

export const SESSION_MAX_AGE_S = 12 * 60 * 60;
/** How often an active session re-reads the user's roles and active flag from the database. */
const RECHECK_MS = 5 * 60 * 1000;

declare module "next-auth" {
  interface Session {
    user: { uid: number; roles: Role[]; bromcomStaffId: string | null } & DefaultSession["user"];
  }
}

interface AppToken {
  uid?: number;
  roles?: Role[];
  staffId?: string | null;
  loginAt?: number;
  checkedAt?: number;
}

export const { handlers, auth, signIn, signOut } = NextAuth({
  providers: [
    Google({
      // hd narrows Google's account chooser to bga.ge; left out when ALLOWED_EMAILS names outside
      // accounts (D52). The real check is in the signIn callback either way.
      authorization: { params: { ...(extraAllowedEmails().size ? {} : { hd: ALLOWED_DOMAIN }), prompt: "select_account" } },
    }),
  ],
  session: { strategy: "jwt", maxAge: SESSION_MAX_AGE_S },
  jwt: { maxAge: SESSION_MAX_AGE_S },
  pages: { signIn: "/login", error: "/login" },
  callbacks: {
    async signIn({ account, profile }) {
      if (account?.provider !== "google") return false;
      return isAllowedGoogleProfile(profile);
    },
    async jwt({ token, profile, trigger }) {
      const t = token as typeof token & AppToken;
      const now = Date.now();
      if (trigger === "signIn" && profile?.email) {
        const user = await upsertUserOnLogin(getDb(), { email: profile.email, name: profile.name ?? null });
        if (!user.active) return null;
        return applyUser(t, user, now, now);
      }
      if (!t.uid || !t.loginAt) return null;
      // Absolute 12-hour limit, regardless of activity.
      if (now - t.loginAt > SESSION_MAX_AGE_S * 1000) return null;
      if (!t.checkedAt || now - t.checkedAt > RECHECK_MS) {
        const user = await loadSessionUser(getDb(), t.uid);
        if (!user || !user.active) return null;
        return applyUser(t, user, t.loginAt, now);
      }
      return t;
    },
    async session({ session, token }) {
      const t = token as typeof token & AppToken;
      session.user.uid = t.uid!;
      session.user.roles = t.roles ?? [];
      session.user.bromcomStaffId = t.staffId ?? null;
      return session;
    },
  },
});

function applyUser<T extends AppToken>(t: T, user: SessionUser, loginAt: number, checkedAt: number): T {
  t.uid = user.id;
  t.roles = user.roles;
  t.staffId = user.bromcomStaffId;
  t.loginAt = loginAt;
  t.checkedAt = checkedAt;
  return t;
}

/** Server-side guard for pages: redirects to /login when signed out. */
export async function requireUser() {
  if (isPreviewMode()) return PREVIEW_USER;
  const session = await auth();
  if (!session?.user?.uid) redirect("/login");
  return session.user;
}

export async function requireAdmin() {
  const user = await requireUser();
  if (!user.roles.includes("admin")) redirect("/");
  return user;
}
