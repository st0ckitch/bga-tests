/**
 * Downloading a chat as a PDF (DECISIONS.md D63). Only the chat's owner can download it, like
 * opening it. Each download is written to the audit log (outcome "exported"), so it is on record
 * who took school data out of the app as a file and when; exports do not count towards the
 * question limit, and have their own hourly limit because each one is rendered on the server.
 */
import { and, eq, gte, sql } from "drizzle-orm";
import type { Db } from "@/db";
import { auditLog } from "@/db/schema";
import { loadChat } from "@/lib/ai/chat";
import type { CurrentUser } from "@/lib/auth/current";
import { pdfFilename, renderChatPdf } from "./chatPdf";

export const EXPORTS_PER_HOUR = 30;

export type ExportResult = { ok: true; filename: string; pdf: Buffer } | { ok: false; status: 404 | 429; error: string };

export async function exportChatPdf(db: Db, user: Pick<CurrentUser, "email" | "name" | "viewAs">, chatId: string, now = new Date()): Promise<ExportResult> {
  const found = await loadChat(db, user.email, chatId);
  if (!found) return { ok: false, status: 404, error: "Not found" };

  const [{ n }] = (await db
    .select({ n: sql<number>`count(*)::int` })
    .from(auditLog)
    .where(and(eq(auditLog.userEmail, user.email), eq(auditLog.outcome, "exported"), gte(auditLog.at, new Date(now.getTime() - 3600_000))))) as { n: number }[];
  if (n >= EXPORTS_PER_HOUR) return { ok: false, status: 429, error: `You have downloaded ${EXPORTS_PER_HOUR} PDFs in the last hour. Please try again a little later.` };

  const started = Date.now();
  const pdf = await renderChatPdf({
    title: found.chat.title,
    period: found.chat.period ?? null,
    turns: found.turns.map((t) => ({ question: t.question, answer: t.answer, display: t.display, period: t.period ?? null, createdAt: t.createdAt })),
    exportedBy: { name: user.name, email: user.email },
    now,
  });
  await db.insert(auditLog).values({
    userEmail: user.email,
    viewAs: user.viewAs ?? null,
    chatId,
    question: `Downloaded the chat as a PDF (${found.turns.length} ${found.turns.length === 1 ? "question" : "questions"}): ${found.chat.title}`,
    outcome: "exported",
    durationMs: Date.now() - started,
  });
  return { ok: true, filename: pdfFilename(found.chat.title, now), pdf };
}

/** Content-Disposition for a download: an ASCII name for old browsers and the full name (Georgian too) for the rest. */
export function attachmentHeader(filename: string): string {
  const ascii = filename.replace(/[^\x20-\x7e]+/g, "").replace(/-{2,}/g, "-").replace(/["\\]/g, "") || "bga-chat.pdf";
  return `attachment; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(filename)}`;
}
