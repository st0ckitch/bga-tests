/**
 * Section 8: "No Bromcom write or delete calls in the code. Add a test that fails if the Bromcom
 * client gets any method except GET."
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { BromcomClient } from "@/lib/bromcom/client";
import { fakeFetch, TEST_CONFIG, type RecordedCall } from "./helpers/fakeBromcom";

function filesUnder(dir: string): string[] {
  return readdirSync(dir).flatMap((f) => {
    const p = path.join(dir, f);
    return statSync(p).isDirectory() ? filesUnder(p) : /\.(ts|tsx)$/.test(p) ? [p] : [];
  });
}

describe("Bromcom client is GET-only", () => {
  const files = filesUnder(path.resolve(__dirname, "../lib/bromcom"));

  it("has no HTTP method other than GET anywhere in lib/bromcom", () => {
    expect(files.length).toBeGreaterThan(0);
    for (const f of files) {
      const src = readFileSync(f, "utf8");
      const methods = [...src.matchAll(/method\s*:\s*["'`]?([A-Za-z]+)/g)].map((m) => m[1].toUpperCase());
      for (const m of methods) expect(m, `${f} uses method ${m}`).toBe("GET");
      expect(src, `${f} mentions a write verb`).not.toMatch(/["'`](POST|PUT|PATCH|DELETE)["'`]/i);
    }
  });

  it("exposes no write-style public methods", () => {
    const names = Object.getOwnPropertyNames(BromcomClient.prototype);
    for (const n of names) expect(n).not.toMatch(/^(post|put|patch|delete|create|update|insert|remove|write|save)/i);
  });

  it("sends only GET requests at runtime", async () => {
    const calls: RecordedCall[] = [];
    const client = new BromcomClient({ ...TEST_CONFIG, pageSize: 2 }, { fetch: fakeFetch({ Students: [{ a: 1 }, { a: 2 }, { a: 3 }] }, calls) });
    await client.getAll("Students");
    expect(calls.length).toBe(2);
    for (const c of calls) expect(c.init.method).toBe("GET");
  });
});
