/** Only @bga.ge Google Workspace accounts may sign in. */
export const ALLOWED_DOMAIN = "bga.ge";

export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

/** True only for an address whose domain is exactly bga.ge (no subdomains, no look-alikes). */
export function isAllowedEmail(email: string | null | undefined): boolean {
  if (!email) return false;
  const e = normalizeEmail(email);
  const at = e.lastIndexOf("@");
  if (at <= 0 || e.indexOf("@") !== at) return false;
  return e.slice(at + 1) === ALLOWED_DOMAIN;
}

export interface GoogleProfileLike {
  email?: string | null;
  email_verified?: boolean | null;
  /** Google Workspace hosted domain; absent for consumer Google accounts. */
  hd?: string | null;
}

/**
 * Google sign-in check: verified email at exactly @bga.ge AND the account belongs to the bga.ge
 * Workspace (hd claim). The hd check stops a consumer Google account registered with a bga.ge address.
 */
export function isAllowedGoogleProfile(profile: GoogleProfileLike | null | undefined): boolean {
  if (!profile) return false;
  if (profile.email_verified !== true) return false;
  if (!isAllowedEmail(profile.email)) return false;
  return (profile.hd ?? "").toLowerCase() === ALLOWED_DOMAIN;
}

export function parseAdminEmails(value: string | undefined): Set<string> {
  return new Set(
    (value ?? "")
      .split(",")
      .map((s) => normalizeEmail(s))
      .filter((s) => isAllowedEmail(s)),
  );
}
