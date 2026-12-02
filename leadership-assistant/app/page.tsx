import { sql } from "drizzle-orm";
import { cookies } from "next/headers";
import { revalidatePath } from "next/cache";
import { getDb } from "@/db";
import { suggestionsFor } from "@/lib/ai/suggestions";
import { requireUser } from "@/lib/auth";
import { currentUser, scopeFor, VIEW_AS_COOKIE } from "@/lib/auth/current";
import { describeScope } from "@/lib/auth/scope";
import { AppHeader } from "@/lib/ui/AppHeader";
import { ChatApp } from "@/lib/ui/chat/ChatApp";

export const dynamic = "force-dynamic";

async function setViewAs(form: FormData) {
  "use server";
  const user = await currentUser();
  if (!user?.isAdmin) return;
  const v = String(form.get("staffId") ?? "");
  const jar = await cookies();
  if (v && /^[A-Za-z0-9_-]{1,40}$/.test(v)) jar.set(VIEW_AS_COOKIE, v, { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", maxAge: 8 * 3600, path: "/" });
  else jar.delete(VIEW_AS_COOKIE);
  revalidatePath("/");
}

export default async function HomePage() {
  const sessionUser = await requireUser();
  const user = (await currentUser())!;
  const info = await scopeFor(user);
  const staff = user.isAdmin
    ? ((await getDb().execute(sql`select s.id, s.full_name from school.staff s where exists (select 1 from school.class_teachers ct where ct.staff_id = s.id) or exists (select 1 from school.tutor_groups t where t.tutor_staff_id = s.id) order by s.full_name`)) as unknown as { id: string; full_name: string }[])
    : [];
  const first = (info.staffName ?? user.name ?? "").split(" ")[0];

  return (
    <>
      <AppHeader name={sessionUser.name ?? sessionUser.email ?? ""} isAdmin={user.isAdmin} />
      {user.isAdmin && (
        <div className="border-b border-amber-200 bg-amber-50">
          <form action={setViewAs} className="mx-auto flex max-w-3xl flex-wrap items-center gap-2 px-4 py-2 text-sm">
            <label htmlFor="viewAs" className="text-amber-900">
              View as:
            </label>
            <select id="viewAs" name="staffId" defaultValue={user.viewAs ?? ""} className="max-w-[60vw] rounded border border-amber-300 bg-white px-2 py-1">
              <option value="">Myself ({user.roles.join(", ")})</option>
              {staff.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.full_name}
                </option>
              ))}
            </select>
            <button className="rounded bg-amber-700 px-2 py-1 text-white">Apply</button>
            <span className="w-full text-xs text-amber-800">{describeScope(info)}</span>
          </form>
        </div>
      )}
      <ChatApp key={user.viewAs ?? "self"} suggestions={suggestionsFor(info.roles)} greeting={first ? `Hello, ${first}` : "Hello"} />
    </>
  );
}
