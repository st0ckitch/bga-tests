import { BromcomClient, type CallLogger, type ClientOptions } from "@/lib/bromcom/client";
import type { BromcomConfig } from "@/lib/bromcom/config";

export const TEST_CONFIG: BromcomConfig = {
  baseUrl: "https://api.bromcomcloud.com/",
  apiPath: "v2-test-path",
  appIdHeader: "X-Test-App-Id",
  appSecretHeader: "X-Test-App-Secret",
  appId: "app-id-123",
  appSecret: "TOP-SECRET-VALUE",
  schoolId: "20001",
  schoolIdParam: "schoolId",
  pageSize: 100000,
};

export interface RecordedCall {
  url: URL;
  init: RequestInit;
}

/**
 * A fake Bromcom server. `data[entity]` is the full row set; paging is read from the entityFilter
 * suffix "{page:N} {pagesize:Y}". Column names in tests are fixtures, not real Bromcom columns.
 */
export function fakeFetch(data: Record<string, Record<string, unknown>[]>, calls: RecordedCall[] = []) {
  const impl = async (input: string | URL | Request, init: RequestInit = {}) => {
    const url = new URL(String(input));
    calls.push({ url, init });
    const entity = url.pathname.split("/").pop()!;
    const filter = url.searchParams.get("entityFilter") ?? "";
    const m = /\{page:(\d+)\} \{pagesize:(\d+)\}$/.exec(filter);
    if (!m) return new Response("bad filter", { status: 400 });
    const page = Number(m[1]);
    const size = Number(m[2]);
    const rows = data[entity];
    if (!rows) return new Response("not found", { status: 404 });
    return Response.json(rows.slice(page * size, (page + 1) * size));
  };
  return impl as typeof fetch;
}

export function fakeClient(
  data: Record<string, Record<string, unknown>[]>,
  opts: { logger?: CallLogger; calls?: RecordedCall[]; pageSize?: number; schoolId?: string } & ClientOptions = {},
) {
  return new BromcomClient(
    { ...TEST_CONFIG, pageSize: opts.pageSize ?? TEST_CONFIG.pageSize, schoolId: opts.schoolId ?? TEST_CONFIG.schoolId },
    { fetch: fakeFetch(data, opts.calls), logger: opts.logger, sleep: async () => {} },
  );
}
