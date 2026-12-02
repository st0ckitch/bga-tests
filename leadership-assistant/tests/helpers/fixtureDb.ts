import type { Db } from "@/db";
import type { CallLogger } from "@/lib/bromcom/client";
import { ALL_ENTITIES } from "@/lib/bromcom/entities";
import { syncEntities } from "@/lib/bromcom/sync";
import { transform } from "@/lib/bromcom/transform";
import { freshTestDb } from "./db";
import { fakeClient } from "./fakeBromcom";
import { SANDBOX } from "./sandboxFixture";

/** Fresh test database loaded with the fixture school through the real sync + transform. */
export async function fixtureDb(): Promise<Db> {
  const db = await freshTestDb();
  const defs = ALL_ENTITIES.filter((e) => e.entity in SANDBOX);
  await syncEntities({ db, clientFactory: (logger: CallLogger) => fakeClient(SANDBOX, { logger }) }, defs, { mode: "full" });
  const built = await transform(db);
  const failed = built.filter((b) => b.status === "failed");
  if (failed.length) throw new Error(`transform failed: ${JSON.stringify(failed)}`);
  return db;
}
