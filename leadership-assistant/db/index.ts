import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import * as schema from "./schema";

export type Db = ReturnType<typeof createDb>;

export function createDb(url: string) {
  if (!url) throw new Error("DATABASE_URL is not set");
  // prepare:false keeps it compatible with transaction poolers (Supabase/Neon pooled URLs).
  const client = postgres(url, { max: 5, prepare: false, onnotice: () => {} });
  return Object.assign(drizzle(client, { schema }), { $client: client });
}

let cached: Db | undefined;

/** Shared app connection (server only). */
export function getDb(): Db {
  if (!cached) cached = createDb(process.env.DATABASE_URL ?? "");
  return cached;
}
