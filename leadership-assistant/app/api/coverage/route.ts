import { getDb } from "@/db";
import { currentUser } from "@/lib/auth/current";
import { dataCoverage } from "@/lib/data/coverage";

export const dynamic = "force-dynamic";

/** Which dates the copy holds per data area (DECISIONS.md D58), for the period picker. Dates only. */
export async function GET() {
  const user = await currentUser();
  if (!user) return Response.json({ error: "Please sign in." }, { status: 401 });
  return Response.json(await dataCoverage(getDb()), { headers: { "Cache-Control": "no-store" } });
}
