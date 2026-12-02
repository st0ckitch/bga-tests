export const dynamic = "force-dynamic";

/** Liveness check for the hosting platform. No data, no auth. */
export function GET() {
  return Response.json({ ok: true });
}
