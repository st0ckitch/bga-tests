import { describe, expect, it } from "vitest";
import { isAllowedEmail, isAllowedGoogleProfile, parseAdminEmails, parseEmailList } from "@/lib/auth/domain";
import { isAuthorizedCron } from "@/lib/cron";

const none = new Set<string>();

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
    expect(isAllowedEmail(email as string | null, none)).toBe(ok);
  });

  const good = { email: "teacher@bga.ge", email_verified: true, hd: "bga.ge" };
  it("accepts a verified bga.ge Workspace profile", () => {
    expect(isAllowedGoogleProfile(good, none)).toBe(true);
  });
  it("rejects a non-@bga.ge Google account", () => {
    expect(isAllowedGoogleProfile({ email: "x@gmail.com", email_verified: true }, none)).toBe(false);
    expect(isAllowedGoogleProfile({ email: "x@gmail.com", email_verified: true, hd: "bga.ge" }, none)).toBe(false);
  });
  it("rejects an unverified email", () => {
    expect(isAllowedGoogleProfile({ ...good, email_verified: false }, none)).toBe(false);
    expect(isAllowedGoogleProfile({ ...good, email_verified: undefined }, none)).toBe(false);
  });
  it("rejects a consumer Google account registered with a bga.ge address (no hd claim)", () => {
    expect(isAllowedGoogleProfile({ email: "x@bga.ge", email_verified: true }, none)).toBe(false);
    expect(isAllowedGoogleProfile({ email: "x@bga.ge", email_verified: true, hd: "other.org" }, none)).toBe(false);
  });
  it("rejects a missing profile", () => {
    expect(isAllowedGoogleProfile(null, none)).toBe(false);
  });
  it("ADMIN_EMAILS keeps only @bga.ge addresses", () => {
    expect([...parseAdminEmails("A@bga.ge, b@gmail.com,,c@bga.ge", none)]).toEqual(["a@bga.ge", "c@bga.ge"]);
  });
});

describe("ALLOWED_EMAILS names outside accounts for the pilot (D52)", () => {
  const extra = parseEmailList(" Pilot@gmail.com ,not-an-address,, lead@bga.ge");
  it("parses exact addresses and drops malformed entries", () => {
    expect([...extra]).toEqual(["pilot@gmail.com", "lead@bga.ge"]);
    expect([...parseEmailList(undefined)]).toEqual([]);
  });
  it("lets a named address in, and nobody else outside bga.ge", () => {
    expect(isAllowedEmail("pilot@gmail.com", extra)).toBe(true);
    expect(isAllowedEmail("PILOT@gmail.com", extra)).toBe(true);
    expect(isAllowedEmail("other@gmail.com", extra)).toBe(false);
    expect(isAllowedEmail("teacher@bga.ge", extra)).toBe(true);
  });
  it("needs only a verified email for a named consumer account (no hd claim)", () => {
    expect(isAllowedGoogleProfile({ email: "Pilot@gmail.com", email_verified: true }, extra)).toBe(true);
    expect(isAllowedGoogleProfile({ email: "pilot@gmail.com", email_verified: false }, extra)).toBe(false);
    expect(isAllowedGoogleProfile({ email: "other@gmail.com", email_verified: true }, extra)).toBe(false);
  });
  it("still requires the hd claim for bga.ge accounts not named", () => {
    expect(isAllowedGoogleProfile({ email: "x@bga.ge", email_verified: true }, extra)).toBe(false);
    expect(isAllowedGoogleProfile({ email: "x@bga.ge", email_verified: true, hd: "bga.ge" }, extra)).toBe(true);
  });
  it("ADMIN_EMAILS may grant admin to a named address", () => {
    expect([...parseAdminEmails("pilot@gmail.com, other@gmail.com, a@bga.ge", extra)]).toEqual(["pilot@gmail.com", "a@bga.ge"]);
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
