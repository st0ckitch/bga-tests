import { getDb } from "@/db";
import { currentUser, scopeFor } from "@/lib/auth/current";
import { BadInputError, findStudents } from "@/lib/data";

export const dynamic = "force-dynamic";

/** Student search for the Reports page: on-roll students the person may see, by name (Georgian or Latin). */
export async function GET(req: Request) {
  const user = await currentUser();
  if (!user) return Response.json({ error: "Please sign in." }, { status: 401 });
  const q = (new URL(req.url).searchParams.get("q") ?? "").slice(0, 80);
  try {
    const found = await findStudents(getDb(), (await scopeFor(user)).scope, q, 8);
    return Response.json({ students: found.rows.map((r) => ({ id: r.id, name: r.name, detail: r.detail })), note: found.meta.note ?? null }, { headers: { "Cache-Control": "no-store" } });
  } catch (e) {
    if (e instanceof BadInputError) return Response.json({ students: [], note: null }, { headers: { "Cache-Control": "no-store" } });
    throw e;
  }
}
