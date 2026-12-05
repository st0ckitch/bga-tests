import { getDb } from "@/db";
import { currentUser } from "@/lib/auth/current";
import { freshnessOverview } from "@/lib/bromcom/refresh";

export const dynamic = "force-dynamic";

/** When the copy of each data area was last taken, for the "Data as of" menu. */
export async function GET() {
  const user = await currentUser();
  if (!user) return Response.json({ error: "Please sign in." }, { status: 401 });
  const f = await freshnessOverview(getDb());
  return Response.json({ areas: f.areas, full: f.full, now: new Date().toISOString() }, { headers: { "Cache-Control": "no-store" } });
}
