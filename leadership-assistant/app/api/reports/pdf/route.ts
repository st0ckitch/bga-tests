import { getDb } from "@/db";
import { currentUser, scopeFor, todayTbilisi } from "@/lib/auth/current";
import { BadInputError } from "@/lib/data";
import { attachmentHeader } from "@/lib/pdf/export";
import { exportReport, specFromQuery } from "@/lib/reports";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/**
 * A fixed-layout report as a PDF file (DECISIONS.md D64): ?kind=student_brief&student=&from=&to= or
 * ?kind=weekly_attendance&week=. Made for the person asking, with their scope, and recorded in the
 * audit log.
 */
export async function GET(req: Request) {
  const user = await currentUser();
  if (!user) return Response.json({ error: "Please sign in." }, { status: 401 });
  const today = todayTbilisi();
  let spec;
  try {
    spec = specFromQuery(new URL(req.url).searchParams, today);
  } catch (e) {
    if (e instanceof BadInputError) return Response.json({ error: e.message }, { status: 400 });
    throw e;
  }
  const result = await exportReport(getDb(), user, await scopeFor(user), spec, today);
  if (!result.ok) return Response.json({ error: result.error }, { status: result.status });
  return new Response(new Uint8Array(result.pdf), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": attachmentHeader(result.filename),
      "Content-Length": String(result.pdf.length),
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
