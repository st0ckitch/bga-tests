import { describe, expect, it } from "vitest";
import { isAllowedEmail, isAllowedGoogleProfile, parseAdminEmails } from "@/lib/auth/domain";
import { isAuthorizedCron } from "@/lib/cron";

describe("only @bga.ge accounts can log in", () => {
  it.each([
    ["teacher@bga.ge", true],
    ["Teacher@BGA.GE", true],
    [" teacher@bga.ge ", true],
    ["someone@gmail.com", false],
    ["someone@bga.ge.evil.com", false],
    ["someone@evil-bga.ge", false],
    ["someone@sub.bga.ge", false],
    ["someone@bga.ge@gmail.com", false],
    ["bga.ge", false],
    ["@bga.ge", false],
    ["", false],
    [null, false],
  ])("%s -> %s", (email, ok) => {
    expect(isAllowedEmail(email as string | null)).toBe(ok);
  });

  const good = { email: "teacher@bga.ge", email_verified: true, hd: "bga.ge" };
  it("accepts a verified bga.ge Workspace profile", () => {
    expect(isAllowedGoogleProfile(good)).toBe(true);
  });
  it("rejects a non-@bga.ge Google account", () => {
    expect(isAllowedGoogleProfile({ email: "x@gmail.com", email_verified: true })).toBe(false);
    expect(isAllowedGoogleProfile({ email: "x@gmail.com", email_verified: true, hd: "bga.ge" })).toBe(false);
  });
  it("rejects an unverified email", () => {
    expect(isAllowedGoogleProfile({ ...good, email_verified: false })).toBe(false);
    expect(isAllowedGoogleProfile({ ...good, email_verified: undefined })).toBe(false);
  });
  it("rejects a consumer Google account registered with a bga.ge address (no hd claim)", () => {
    expect(isAllowedGoogleProfile({ email: "x@bga.ge", email_verified: true })).toBe(false);
    expect(isAllowedGoogleProfile({ email: "x@bga.ge", email_verified: true, hd: "other.org" })).toBe(false);
  });
  it("rejects a missing profile", () => {
    expect(isAllowedGoogleProfile(null)).toBe(false);
  });
  it("ADMIN_EMAILS keeps only @bga.ge addresses", () => {
    expect([...parseAdminEmails("A@bga.ge, b@gmail.com,,c@bga.ge")]).toEqual(["a@bga.ge", "c@bga.ge"]);
  });
});

describe("cron secret", () => {
  const secret = "a-long-cron-secret-value";
  it("accepts the exact bearer header", () => {
    expect(isAuthorizedCron(`Bearer ${secret}`, secret)).toBe(true);
  });
  it("rejects anything else", () => {
    expect(isAuthorizedCron(null, secret)).toBe(false);
    expect(isAuthorizedCron(secret, secret)).toBe(false);
    expect(isAuthorizedCron(`Bearer ${secret}x`, secret)).toBe(false);
    expect(isAuthorizedCron("Bearer ", "")).toBe(false);
    expect(isAuthorizedCron("Bearer short", "short")).toBe(false); // too-short secrets are refused
  });
});
