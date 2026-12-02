import { timingSafeEqual } from "node:crypto";

/** Cron routes accept only "Authorization: Bearer <CRON_SECRET>" (what Vercel Cron sends). */
export function isAuthorizedCron(authorization: string | null, secret: string | undefined): boolean {
  if (!secret || secret.length < 16 || !authorization) return false;
  const expected = Buffer.from(`Bearer ${secret}`);
  const got = Buffer.from(authorization);
  return got.length === expected.length && timingSafeEqual(got, expected);
}
