/**
 * Only @bga.ge Google Workspace accounts may sign in, plus the exact addresses named in
 * ALLOWED_EMAILS (pilot exception, DECISIONS D52).
 */
export const ALLOWED_DOMAIN = "bga.ge";

export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

/** The domain of a well-formed address (one "@", something on both sides), else null. */
function domainOf(email: string): string | null {
  const at = email.lastIndexOf("@");
  if (at <= 0 || email.indexOf("@") !== at || at === email.length - 1) return null;
  return email.slice(at + 1);
}

/** Comma-separated exact addresses, normalised; malformed entries are dropped. */
export function parseEmailList(value: string | undefined): Set<string> {
  return new Set(
    (value ?? "")
      .split(",")
      .map((s) => normalizeEmail(s))
      .filter((s) => domainOf(s) !== null),
  );
}

/** Addresses allowed in besides the domain (ALLOWED_EMAILS). Read on every call so a change needs no restart. */
export function extraAllowedEmails(): Set<string> {
  return parseEmailList(process.env.ALLOWED_EMAILS);
}

/**
 * True for an address whose domain is exactly bga.ge (no subdomains, no look-alikes), or for an
 * address named in the extra list.
 */
export function isAllowedEmail(email: string | null | undefined, extra: Set<string> = extraAllowedEmails()): boolean {
  if (!email) return false;
  const e = normalizeEmail(email);
  const domain = domainOf(e);
  if (!domain) return false;
  return domain === ALLOWED_DOMAIN || extra.has(e);
}

export interface GoogleProfileLike {
  email?: string | null;
  email_verified?: boolean | null;
  /** Google Workspace hosted domain; absent for consumer Google accounts. */
  hd?: string | null;
}

/**
 * Google sign-in check. A bga.ge account needs a verified email at exactly @bga.ge AND the hd
 * claim of the bga.ge Workspace, which stops a consumer Google account registered with a bga.ge
 * address. An address named in the extra list needs only Google's verified-email claim, since
 * consumer accounts carry no hd claim.
 */
export function isAllowedGoogleProfile(profile: GoogleProfileLike | null | undefined, extra: Set<string> = extraAllowedEmails()): boolean {
  if (!profile) return false;
  if (profile.email_verified !== true) return false;
  if (!profile.email) return false;
  const e = normalizeEmail(profile.email);
  if (extra.has(e)) return true;
  if (!isAllowedEmail(e, new Set())) return false;
  return (profile.hd ?? "").toLowerCase() === ALLOWED_DOMAIN;
}

/** ADMIN_EMAILS, keeping only addresses that could sign in at all. */
export function parseAdminEmails(value: string | undefined, extra: Set<string> = extraAllowedEmails()): Set<string> {
  return new Set(
    (value ?? "")
      .split(",")
      .map((s) => normalizeEmail(s))
      .filter((s) => isAllowedEmail(s, extra)),
  );
}
