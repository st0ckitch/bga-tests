import { getDb } from "@/db";
import { loadChat } from "@/lib/ai/chat";
import { currentUser } from "@/lib/auth/current";

export const dynamic = "force-dynamic";

export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await currentUser();
  if (!user) return Response.json({ error: "Please sign in." }, { status: 401 });
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) return Response.json({ error: "Not found" }, { status: 404 });
  const chat = await loadChat(getDb(), user.email, id);
  if (!chat) return Response.json({ error: "Not found" }, { status: 404 });
  return Response.json(chat);
}
