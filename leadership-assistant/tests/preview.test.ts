import { describe, expect, it } from "vitest";
import { isPreviewMode } from "@/lib/auth/preview";

describe("preview mode (sign-in off)", () => {
  it("is on only with AUTH_DISABLED=true on the sandbox school", () => {
    expect(isPreviewMode({ AUTH_DISABLED: "true", BROMCOM_SCHOOL_ID: "20001" })).toBe(true);
    expect(isPreviewMode({ AUTH_DISABLED: " TRUE ", BROMCOM_SCHOOL_ID: "20001" })).toBe(true);
  });
  it("can never be on for BGA's real school", () => {
    expect(isPreviewMode({ AUTH_DISABLED: "true", BROMCOM_SCHOOL_ID: "17579" })).toBe(false);
  });
  it("is off when the school ID is missing or the flag is anything but true", () => {
    expect(isPreviewMode({ AUTH_DISABLED: "true" })).toBe(false);
    expect(isPreviewMode({ AUTH_DISABLED: "1", BROMCOM_SCHOOL_ID: "20001" })).toBe(false);
    expect(isPreviewMode({ BROMCOM_SCHOOL_ID: "20001" })).toBe(false);
    expect(isPreviewMode({})).toBe(false);
  });
});
