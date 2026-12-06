import { z } from "zod";
import { getDb } from "@/db";
import { runTurn, type ChatEvent } from "@/lib/ai/chat";
import { checkPeriod, PeriodShape } from "@/lib/ai/period";
import { currentUser, scopeFor, todayTbilisi } from "@/lib/auth/current";
import { productionDeps } from "@/lib/bromcom/run";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 120;

const Body = z.object({ question: z.string().trim().min(1).max(2000), chatId: z.string().uuid().nullish(), period: PeriodShape.nullish() });

/** Bromcom access for on-demand refresh; without it (no Bromcom settings) answers come from the copy as it is. */
function syncDeps() {
  try {
    return productionDeps();
  } catch (e) {
    console.error("[chat] Bromcom is not configured; answering from the copy as it is", e);
    return null;
  }
}

/** POST {question, chatId?, period?} -> newline-delimited JSON events (ChatEvent). */
export async function POST(req: Request) {
  const user = await currentUser();
  if (!user) return Response.json({ error: "Please sign in." }, { status: 401 });
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "Please type a question." }, { status: 400 });
  const today = todayTbilisi();
  const period = parsed.data.period ?? null;
  const badPeriod = period && checkPeriod(period, today);
  if (badPeriod) return Response.json({ error: badPeriod }, { status: 400 });

  const info = await scopeFor(user);
  const encoder = new TextEncoder();
  const body = new ReadableStream<Uint8Array>({
    async start(controller) {
      // The reader may have gone (Stop button, closed tab): the turn still finishes and is saved.
      const emit = (e: ChatEvent) => {
        try {
          controller.enqueue(encoder.encode(JSON.stringify(e) + "\n"));
        } catch {
          /* stream cancelled by the client */
        }
      };
      try {
        await runTurn({ db: getDb(), email: user.email, viewAs: user.viewAs, info, question: parsed.data.question, chatId: parsed.data.chatId, period, today, emit, syncDeps: syncDeps() });
      } catch (e) {
        console.error("[chat] route failed", e);
        emit({ type: "error", message: "Something went wrong. Please try again." });
      } finally {
        try {
          controller.close();
        } catch {
          /* already closed */
        }
      }
    },
  });
  return new Response(body, { headers: { "Content-Type": "application/x-ndjson; charset=utf-8", "Cache-Control": "no-store", "X-Accel-Buffering": "no" } });
}
