import { sql } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { cookies } from "next/headers";
import { getDb } from "@/db";
import { suggestionsFor } from "@/lib/ai/suggestions";
import { currentUser, todayTbilisi, VIEW_AS_COOKIE } from "@/lib/auth/current";
import { describeScope } from "@/lib/auth/scope";
import { tbilisiParts } from "@/lib/bromcom/schedule";
import { accessSummary } from "@/lib/ui/access";
import { ChatApp } from "@/lib/ui/chat/ChatApp";
import { ChatExportProvider, ChatPdfButton } from "@/lib/ui/chat/ChatExport";
import { IconEye } from "@/lib/ui/icons";
import { FreshnessMenu } from "@/lib/ui/shell/FreshnessMenu";
import { session } from "@/lib/ui/shell/session";
import { TopBar } from "@/lib/ui/shell/TopBar";
import { ViewAsSelect } from "@/lib/ui/ViewAsSelect";

export const dynamic = "force-dynamic";

async function setViewAs(form: FormData) {
  "use server";
  const user = await currentUser();
  if (!user?.isAdmin) return;
  const v = String(form.get("staffId") ?? "");
  const jar = await cookies();
  if (v && /^[A-Za-z0-9_-]{1,40}$/.test(v)) jar.set(VIEW_AS_COOKIE, v, { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", maxAge: 8 * 3600, path: "/" });
  else jar.delete(VIEW_AS_COOKIE);
  revalidatePath("/", "layout");
}

function greetingFor(now: Date, first: string): string {
  const h = tbilisiParts(now).hour;
  const g = h < 12 ? "Good morning" : h < 18 ? "Good afternoon" : "Good evening";
  return first ? `${g}, ${first}` : g;
}

/** Staff an admin can view the app as: anyone who teaches a class or runs a tutor group. */
async function staffList() {
  return (await getDb().execute(
    sql`select s.id, s.full_name from school.staff s
        where exists (select 1 from school.class_teachers ct where ct.staff_id = s.id) or exists (select 1 from school.tutor_groups t where t.tutor_staff_id = s.id)
        order by s.full_name`,
  )) as unknown as { id: string; full_name: string }[];
}

export default async function HomePage() {
  const { user, info } = await session();
  const staff = user.isAdmin ? await staffList() : [];
  const first = (info.staffName ?? user.name ?? "").split(" ")[0];

  return (
    <ChatExportProvider>
      <TopBar title="Assistant" subtitle="Ask about attendance, marks, behaviour, timetables and cover">
        {user.isAdmin && (
          <form action={setViewAs} className="hidden md:block">
            <ViewAsSelect staff={staff} value={user.viewAs ?? ""} roles={user.roles} />
          </form>
        )}
        <ChatPdfButton />
        <FreshnessMenu isAdmin={user.isAdmin} />
      </TopBar>
      {user.viewAs && (
        <div className="border-b border-amber-200 bg-amber-50 px-4 py-2 text-[13px] text-amber-900 sm:px-6">
          <div className="mx-auto flex max-w-[880px] flex-wrap items-center gap-x-3 gap-y-1">
            <IconEye size={15} className="shrink-0" />
            <span className="min-w-0 flex-1">
              <strong>Viewing as {info.staffName ?? user.viewAs}.</strong> {describeScope(info)}
            </span>
            <form action={setViewAs}>
              <button type="submit" className="rounded-md border border-amber-300 bg-white px-2 py-1 text-xs font-medium transition hover:bg-amber-100">
                Back to myself
              </button>
            </form>
          </div>
        </div>
      )}
      <ChatApp key={user.viewAs ?? "self"} suggestions={suggestionsFor(info.roles)} greeting={greetingFor(new Date(), first)} access={accessSummary(info)} today={todayTbilisi()} />
    </ChatExportProvider>
  );
}
