import { NextResponse, type NextRequest } from "next/server";
import { isSyncGroup } from "@/lib/bromcom/entities";
import { runSync } from "@/lib/bromcom/run";
import { isAuthorizedCron } from "@/lib/cron";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

/** Vercel Cron: GET /api/cron/sync?group=people[&entity=Students][&mode=full|incremental] */
export async function GET(req: NextRequest) {
  if (!isAuthorizedCron(req.headers.get("authorization"), process.env.CRON_SECRET)) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  const p = req.nextUrl.searchParams;
  const group = p.get("group") ?? "people";
  const mode = p.get("mode") === "incremental" ? "incremental" : "full";
  if (!isSyncGroup(group)) return NextResponse.json({ error: "unknown group" }, { status: 400 });
  try {
    const out = await runSync({ group, entity: p.get("entity") ?? undefined, mode });
    const failed = out.results.filter((r) => r.status === "failed").length;
    return NextResponse.json(out, { status: failed ? 207 : 200 });
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 500 });
  }
}
