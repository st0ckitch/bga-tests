import { getDb } from "@/db";
import { listChats } from "@/lib/ai/chat";
import { currentUser } from "@/lib/auth/current";

export const dynamic = "force-dynamic";

/** The current user's recent chats. Chats are private to their owner. */
export async function GET() {
  const user = await currentUser();
  if (!user) return Response.json({ error: "Please sign in." }, { status: 401 });
  return Response.json(await listChats(getDb(), user.email));
}
