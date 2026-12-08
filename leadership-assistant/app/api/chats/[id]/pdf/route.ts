import { getDb } from "@/db";
import { currentUser } from "@/lib/auth/current";
import { attachmentHeader, exportChatPdf } from "@/lib/pdf/export";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** The chat as a PDF file to share (DECISIONS.md D63): owner only, recorded in the audit log. */
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await currentUser();
  if (!user) return Response.json({ error: "Please sign in." }, { status: 401 });
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) return Response.json({ error: "Not found" }, { status: 404 });
  const result = await exportChatPdf(getDb(), user, id);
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
