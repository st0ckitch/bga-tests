/**
 * Runs once when the server starts. The app runs as a single instance, so any sync job or entity
 * run still marked "running" belongs to a process that no longer exists (stopped by a deploy or a
 * crash). Mark it interrupted so the scheduler does not wait for the 3-hour stale timeout.
 */
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs" || !process.env.DATABASE_URL) return;
  try {
    const { releaseInterruptedJobs } = await import("./lib/bromcom/jobs");
    const { getDb } = await import("./db");
    const n = await releaseInterruptedJobs(getDb());
    if (n) console.info(`[sync-job] marked ${n} interrupted job(s) from a previous process`);
  } catch (e) {
    console.error("[sync-job] could not release interrupted jobs", e);
  }
}
