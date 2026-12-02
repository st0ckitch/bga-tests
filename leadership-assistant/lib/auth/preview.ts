/**
 * Preview mode: sign-in switched off so the app can be checked before Google sign-in is set up.
 * Only allowed while the app reads the Bromcom SANDBOX school. With BGA's school ID (or any other)
 * it is ignored and sign-in is required, so real student data is never shown without login.
 */
import type { Role } from "@/db/schema";

export const SANDBOX_SCHOOL_ID = "20001";

export function isPreviewMode(env: Record<string, string | undefined> = process.env): boolean {
  return env.AUTH_DISABLED?.trim().toLowerCase() === "true" && env.BROMCOM_SCHOOL_ID?.trim() === SANDBOX_SCHOOL_ID;
}

/** The visitor in preview mode: an admin with no Bromcom link. */
export const PREVIEW_USER: { uid: number; name: string; email: string; image: null; roles: Role[]; bromcomStaffId: null } = {
  uid: 0,
  name: "Preview",
  email: "preview@bga.ge",
  image: null,
  roles: ["admin"],
  bromcomStaffId: null,
};
