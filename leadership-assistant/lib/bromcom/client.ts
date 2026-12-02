/**
 * Bromcom v2 API client. READ-ONLY: this file is the only place that talks to Bromcom
 * and it only ever sends GET. tests/bromcom-get-only.test.ts fails if that changes.
 */
import type { BromcomConfig } from "./config";

export type BromcomRow = Record<string, unknown>;

export interface CallLogEntry {
  endpoint: string;
  filter: string;
  page: number;
  rows: number;
  durationMs: number;
  status: number | null;
  attempt: number;
  error?: string;
}

export type CallLogger = (entry: CallLogEntry) => void | Promise<void>;

export interface ClientOptions {
  fetch?: typeof fetch;
  logger?: CallLogger;
  sleep?: (ms: number) => Promise<void>;
  maxRetries?: number;
  timeoutMs?: number;
}

export interface GetOptions {
  /** SQL-like entityFilter on the endpoint's real column names, e.g. "Column1 = 'x'". */
  filter?: string;
  pageSize?: number;
  /** Stop after this many pages (for inspection). */
  maxPages?: number;
}

export class BromcomError extends Error {
  constructor(
    message: string,
    readonly status: number | null,
    readonly retryable: boolean,
  ) {
    super(message);
  }
}

const ENTITY_NAME = /^[A-Za-z][A-Za-z0-9]*$/;
const DEFAULT_TIMEOUT_MS = 30_000;
const DEFAULT_MAX_RETRIES = 4;

/** Paging goes at the end of the entity filter: "<filter> {page:N} {pagesize:Y}". */
export function buildEntityFilter(filter: string | undefined, page: number, pageSize: number): string {
  const paging = `{page:${page}} {pagesize:${pageSize}}`;
  const f = filter?.trim();
  return f ? `${f} ${paging}` : paging;
}

/**
 * Bromcom's API description documents a bare JSON array; its error responses use an envelope
 * {success, data, errors}. Accept a bare array, an envelope's `data` array, or an object holding
 * exactly one array, and fail loudly on anything else rather than guess.
 */
export function extractRows(body: unknown): BromcomRow[] {
  if (Array.isArray(body)) return body as BromcomRow[];
  if (body && typeof body === "object") {
    const data = (body as Record<string, unknown>).data;
    if (Array.isArray(data)) return data as BromcomRow[];
    const arrays = Object.entries(body as Record<string, unknown>).filter(([, v]) => Array.isArray(v));
    if (arrays.length === 1) return arrays[0][1] as BromcomRow[];
    const keys = Object.keys(body as object).join(", ");
    throw new BromcomError(`Unrecognised Bromcom response shape (keys: ${keys})`, null, false);
  }
  throw new BromcomError(`Unrecognised Bromcom response (type ${typeof body})`, null, false);
}

function backoffMs(attempt: number, retryAfter: string | null): number {
  const ra = retryAfter ? Number(retryAfter) : NaN;
  if (Number.isFinite(ra) && ra >= 0) return Math.min(ra * 1000, 60_000);
  return Math.min(1000 * 2 ** attempt, 30_000) + Math.floor(Math.random() * 250);
}

export class BromcomClient {
  private readonly fetchImpl: typeof fetch;
  private readonly logger?: CallLogger;
  private readonly sleep: (ms: number) => Promise<void>;
  private readonly maxRetries: number;
  private readonly timeoutMs: number;

  constructor(
    private readonly config: BromcomConfig,
    opts: ClientOptions = {},
  ) {
    this.fetchImpl = opts.fetch ?? fetch;
    this.logger = opts.logger;
    this.sleep = opts.sleep ?? ((ms) => new Promise((r) => setTimeout(r, ms)));
    this.maxRetries = opts.maxRetries ?? DEFAULT_MAX_RETRIES;
    this.timeoutMs = opts.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  }

  get schoolId(): string {
    return this.config.schoolId;
  }

  buildUrl(entity: string, entityFilter: string): string {
    if (!ENTITY_NAME.test(entity)) throw new BromcomError(`Invalid entity name: ${entity}`, null, false);
    const base = this.config.baseUrl.replace(/\/+$/, "");
    const path = this.config.apiPath.replace(/^\/+|\/+$/g, "");
    const url = new URL(`${base}/${path ? `${path}/` : ""}${entity}`);
    url.searchParams.set(this.config.schoolIdParam, this.config.schoolId);
    url.searchParams.set("entityFilter", entityFilter);
    return url.toString();
  }

  /** Yields one page at a time. A page with fewer rows than the page size is the last one. */
  async *pages(entity: string, opts: GetOptions = {}): AsyncGenerator<{ page: number; rows: BromcomRow[] }> {
    const pageSize = opts.pageSize ?? this.config.pageSize;
    for (let page = 0; ; page++) {
      const rows = await this.getPage(entity, opts.filter, page, pageSize);
      yield { page, rows };
      if (rows.length < pageSize) return;
      if (opts.maxPages !== undefined && page + 1 >= opts.maxPages) return;
    }
  }

  async getAll(entity: string, opts: GetOptions = {}): Promise<BromcomRow[]> {
    const all: BromcomRow[] = [];
    for await (const { rows } of this.pages(entity, opts)) all.push(...rows);
    return all;
  }

  private async getPage(entity: string, filter: string | undefined, page: number, pageSize: number) {
    const entityFilter = buildEntityFilter(filter, page, pageSize);
    const url = this.buildUrl(entity, entityFilter);
    for (let attempt = 0; ; attempt++) {
      const started = Date.now();
      let status: number | null = null;
      try {
        const res = await this.fetchImpl(url, {
          method: "GET",
          headers: {
            Accept: "application/json",
            [this.config.appIdHeader]: this.config.appId,
            [this.config.appSecretHeader]: this.config.appSecret,
          },
          signal: AbortSignal.timeout(this.timeoutMs),
          cache: "no-store",
        });
        status = res.status;
        if (!res.ok) {
          const text = (await res.text().catch(() => "")).slice(0, 300);
          const retryable = res.status === 429 || res.status >= 500;
          const err = new BromcomError(`Bromcom ${entity} returned HTTP ${res.status}: ${text}`, res.status, retryable);
          (err as BromcomError & { retryAfter?: string | null }).retryAfter = res.headers.get("retry-after");
          throw err;
        }
        const rows = extractRows(await res.json());
        await this.log({ endpoint: entity, filter: entityFilter, page, rows: rows.length, durationMs: Date.now() - started, status, attempt });
        return rows;
      } catch (e) {
        const err = e as Error & { retryable?: boolean; retryAfter?: string | null; name: string };
        const timedOut = err.name === "TimeoutError" || err.name === "AbortError";
        const network = err instanceof TypeError; // fetch network failure
        const retryable = err instanceof BromcomError ? err.retryable : timedOut || network;
        const message = timedOut ? `timeout after ${this.timeoutMs}ms` : err.message;
        await this.log({ endpoint: entity, filter: entityFilter, page, rows: 0, durationMs: Date.now() - started, status, attempt, error: message });
        if (!retryable || attempt >= this.maxRetries) {
          if (err instanceof BromcomError) throw err;
          throw new BromcomError(`Bromcom ${entity} request failed: ${message}`, status, retryable);
        }
        await this.sleep(backoffMs(attempt, err.retryAfter ?? null));
      }
    }
  }

  private async log(entry: CallLogEntry) {
    // Never log headers: the secret lives only there.
    if (this.logger) {
      try {
        await this.logger(entry);
      } catch {
        /* logging must never break a sync */
      }
    }
  }
}
