import { BromcomClient, type CallLogger } from "./client";
import { loadBromcomConfig } from "./config";

export { BromcomClient } from "./client";
export type { BromcomRow, CallLogger, CallLogEntry } from "./client";

/** Client configured from env variables. Throws BromcomConfigError if anything is missing. */
export function createBromcomClient(logger?: CallLogger): BromcomClient {
  return new BromcomClient(loadBromcomConfig(), { logger });
}
