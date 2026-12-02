import { describe, expect, it, vi } from "vitest";
import { BromcomClient, BromcomError, buildEntityFilter, extractRows, type CallLogEntry } from "@/lib/bromcom/client";
import { BromcomConfigError, loadBromcomConfig } from "@/lib/bromcom/config";
import { fakeClient, fakeFetch, TEST_CONFIG, type RecordedCall } from "./helpers/fakeBromcom";

const rows = (n: number) => Array.from({ length: n }, (_, i) => ({ RowNo: i + 1 }));

describe("buildEntityFilter", () => {
  it("appends paging at the end of the filter", () => {
    expect(buildEntityFilter("Column1 = 'x' AND Column2 <> 'y'", 2, 500)).toBe("Column1 = 'x' AND Column2 <> 'y' {page:2} {pagesize:500}");
  });
  it("uses paging alone when there is no filter", () => {
    expect(buildEntityFilter(undefined, 0, 100000)).toBe("{page:0} {pagesize:100000}");
    expect(buildEntityFilter("   ", 0, 10)).toBe("{page:0} {pagesize:10}");
  });
});

describe("URL and headers", () => {
  it("puts schoolId and entityFilter in the query and credentials only in headers", async () => {
    const calls: RecordedCall[] = [];
    const client = fakeClient({ Students: rows(1) }, { calls });
    await client.getAll("Students", { filter: "CONVERT(DATE,Column1) = '2026-11-30'" });
    const { url, init } = calls[0];
    expect(url.origin + url.pathname).toBe("https://api.bromcomcloud.com/v2-test-path/Students");
    expect(url.searchParams.get("schoolId")).toBe("20001");
    expect(url.searchParams.get("entityFilter")).toBe("CONVERT(DATE,Column1) = '2026-11-30' {page:0} {pagesize:100000}");
    expect(url.toString()).not.toContain("TOP-SECRET-VALUE");
    expect(url.toString()).not.toContain("app-id-123");
    const headers = init.headers as Record<string, string>;
    expect(headers["X-Test-App-Id"]).toBe("app-id-123");
    expect(headers["X-Test-App-Secret"]).toBe("TOP-SECRET-VALUE");
  });

  it("rejects entity names that could change the path", () => {
    const client = fakeClient({});
    expect(() => client.buildUrl("../Finance", "")).toThrow(BromcomError);
    expect(() => client.buildUrl("Students?x=1", "")).toThrow(BromcomError);
  });
});

describe("paging", () => {
  it("stops at the first page with fewer rows than the page size", async () => {
    const calls: RecordedCall[] = [];
    const client = fakeClient({ Students: rows(25) }, { calls, pageSize: 10 });
    const all = await client.getAll("Students");
    expect(all).toHaveLength(25);
    expect(calls.map((c) => c.url.searchParams.get("entityFilter"))).toEqual([
      "{page:0} {pagesize:10}",
      "{page:1} {pagesize:10}",
      "{page:2} {pagesize:10}",
    ]);
  });

  it("requests one extra empty page when the total is an exact multiple of the page size", async () => {
    const calls: RecordedCall[] = [];
    const all = await fakeClient({ Students: rows(20) }, { calls, pageSize: 10 }).getAll("Students");
    expect(all).toHaveLength(20);
    expect(calls).toHaveLength(3);
  });

  it("respects maxPages", async () => {
    const calls: RecordedCall[] = [];
    await fakeClient({ Students: rows(50) }, { calls, pageSize: 10 }).getAll("Students", { maxPages: 1 });
    expect(calls).toHaveLength(1);
  });
});

describe("retries and logging", () => {
  function scripted(responses: (() => Response | Promise<Response>)[]) {
    let i = 0;
    return vi.fn(async () => responses[Math.min(i++, responses.length - 1)]()) as unknown as typeof fetch;
  }

  it("retries 429 and 5xx with backoff, then succeeds", async () => {
    const sleeps: number[] = [];
    const f = scripted([
      () => new Response("slow down", { status: 429, headers: { "retry-after": "2" } }),
      () => new Response("oops", { status: 503 }),
      () => Response.json([{ A: 1 }]),
    ]);
    const log: CallLogEntry[] = [];
    const client = new BromcomClient(TEST_CONFIG, { fetch: f, sleep: async (ms) => void sleeps.push(ms), logger: (e) => void log.push(e) });
    expect(await client.getAll("Students")).toEqual([{ A: 1 }]);
    expect(f).toHaveBeenCalledTimes(3);
    expect(sleeps[0]).toBe(2000); // Retry-After honoured
    expect(sleeps[1]).toBeGreaterThanOrEqual(2000); // exponential: 1000 * 2^1
    expect(log.map((l) => [l.status, l.attempt, l.rows])).toEqual([
      [429, 0, 0],
      [503, 1, 0],
      [200, 2, 1],
    ]);
  });

  it("gives up after maxRetries", async () => {
    const f = scripted([() => new Response("down", { status: 500 })]);
    const client = new BromcomClient(TEST_CONFIG, { fetch: f, sleep: async () => {}, maxRetries: 2 });
    await expect(client.getAll("Students")).rejects.toMatchObject({ status: 500 });
    expect(f).toHaveBeenCalledTimes(3);
  });

  it("does not retry other 4xx errors", async () => {
    const f = scripted([() => new Response("forbidden", { status: 403 })]);
    const client = new BromcomClient(TEST_CONFIG, { fetch: f, sleep: async () => {} });
    await expect(client.getAll("Students")).rejects.toMatchObject({ status: 403, retryable: false });
    expect(f).toHaveBeenCalledTimes(1);
  });

  it("times out after the configured time and retries", async () => {
    let n = 0;
    const f = (async (_u: unknown, init: RequestInit) => {
      if (n++ === 0) {
        return new Promise<Response>((_, reject) => init.signal!.addEventListener("abort", () => reject(init.signal!.reason)));
      }
      return Response.json([]);
    }) as typeof fetch;
    const log: CallLogEntry[] = [];
    const client = new BromcomClient(TEST_CONFIG, { fetch: f, sleep: async () => {}, timeoutMs: 20, logger: (e) => void log.push(e) });
    expect(await client.getAll("Students")).toEqual([]);
    expect(log[0].error).toBe("timeout after 20ms");
  });

  it("never puts the secret in log entries", async () => {
    const log: CallLogEntry[] = [];
    const f = scripted([() => new Response("err", { status: 500 }), () => Response.json([{ A: 1 }])]);
    const client = new BromcomClient(TEST_CONFIG, { fetch: f, sleep: async () => {}, logger: (e) => void log.push(e) });
    await client.getAll("Students", { filter: "A = 1" });
    expect(JSON.stringify(log)).not.toContain("TOP-SECRET-VALUE");
    expect(log[0]).toMatchObject({ endpoint: "Students", filter: "A = 1 {page:0} {pagesize:100000}" });
  });

  it("a failing logger does not break the call", async () => {
    const client = new BromcomClient(TEST_CONFIG, {
      fetch: fakeFetch({ Students: rows(1) }),
      logger: () => {
        throw new Error("db down");
      },
    });
    expect(await client.getAll("Students")).toHaveLength(1);
  });
});

describe("extractRows", () => {
  it("accepts a bare array or an object with exactly one array", () => {
    expect(extractRows([{ a: 1 }])).toEqual([{ a: 1 }]);
    expect(extractRows({ data: [{ a: 1 }], total: 1 })).toEqual([{ a: 1 }]);
  });
  it("fails loudly on unknown shapes", () => {
    expect(() => extractRows({ a: [], b: [] })).toThrow(/keys: a, b/);
    expect(() => extractRows("nope")).toThrow(BromcomError);
  });
});

describe("loadBromcomConfig", () => {
  const full = {
    BROMCOM_API_PATH: "v2",
    BROMCOM_APP_ID_HEADER: "h1",
    BROMCOM_APP_SECRET_HEADER: "h2",
    BROMCOM_APP_ID: "id",
    BROMCOM_APP_SECRET: "secret",
    BROMCOM_SCHOOL_ID: "20001",
  };
  it("loads from env with defaults", () => {
    const c = loadBromcomConfig(full);
    expect(c).toMatchObject({ baseUrl: "https://api.bromcomcloud.com/", schoolId: "20001", schoolIdParam: "schoolId", pageSize: 100000 });
  });
  it("switching to BGA is an env change only", () => {
    expect(loadBromcomConfig({ ...full, BROMCOM_SCHOOL_ID: "17579" }).schoolId).toBe("17579");
  });
  it("lists every missing variable and never the secret value", () => {
    try {
      loadBromcomConfig({ BROMCOM_APP_SECRET: "shh-123" });
      expect.unreachable();
    } catch (e) {
      expect(e).toBeInstanceOf(BromcomConfigError);
      const msg = (e as Error).message;
      expect(msg).toContain("BROMCOM_API_PATH");
      expect(msg).toContain("BROMCOM_APP_ID_HEADER");
      expect(msg).not.toContain("shh-123");
    }
  });
});
