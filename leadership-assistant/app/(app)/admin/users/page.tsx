import Link from "next/link";
import { redirect } from "next/navigation";
import { getDb } from "@/db";
import { listUsers, recentChanges, roleOptions, type AdminUser } from "@/lib/auth/admin";
import { describeChange, roleText } from "@/lib/ui/adminChanges";
import { Card } from "@/lib/ui/Card";
import { formatRelativeTbilisi, formatTbilisi } from "@/lib/ui/format";
import { IconPlus } from "@/lib/ui/icons";
import { ROLE_ORDER } from "@/lib/ui/roles";
import { session } from "@/lib/ui/shell/session";
import { TopBar } from "@/lib/ui/shell/TopBar";
import { addUserAction } from "./actions";
import { Notice, StatusBadge } from "./parts";

export const dynamic = "force-dynamic";

const LEADER = new Set(["principal", "slt", "head_of_section", "hod", "admin"]);
const FILTERS = {
  all: { label: "Everyone", test: () => true },
  leaders: { label: "Leadership roles", test: (u: AdminUser) => u.roles.some((r) => LEADER.has(r.role)) },
  unlinked: { label: "Not linked to Bromcom", test: (u: AdminUser) => !u.staffId },
  off: { label: "No access", test: (u: AdminUser) => !u.active },
} as const;
type Filter = keyof typeof FILTERS;

/** Leaders first, then by name; people with no access last. */
function rank(u: AdminUser): number {
  if (!u.active) return 99;
  const r = u.roles.map((x) => ROLE_ORDER.indexOf(x.role)).filter((i) => i >= 0);
  return r.length ? Math.min(...r) : 50;
}

const th = "px-3 py-2 text-left font-medium whitespace-nowrap";
const td = "px-3 py-2.5 align-top";

export default async function UsersPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const { user } = await session();
  if (!user.isAdmin) redirect("/");
  const sp = await searchParams;
  const filter: Filter = (sp.show && sp.show in FILTERS ? sp.show : "all") as Filter;
  const db = getDb();
  const now = new Date();
  const [users, options, changes] = await Promise.all([listUsers(db), roleOptions(db), recentChanges(db, { limit: 15 })]);
  const shown = users.filter(FILTERS[filter].test).sort((a, b) => rank(a) - rank(b) || (a.name ?? a.email).localeCompare(b.name ?? b.email));
  const byEmail = new Map(users.map((u) => [u.email, u]));

  return (
    <>
      <TopBar title="Users" subtitle="Who can sign in, what they can see, and the leadership roles an admin gives" />
      <main className="mx-auto max-w-6xl space-y-5 px-4 py-6 sm:px-6">
        <Notice saved={sp.saved} error={sp.error} />

        <div className="grid gap-4 lg:grid-cols-[2fr_3fr]">
          <Card title="Add a person" subtitle="Before their first sign-in, so a role is ready when they arrive">
            <form action={addUserAction} className="flex flex-wrap items-center gap-2">
              <label htmlFor="email" className="sr-only">
                Work email
              </label>
              <input
                id="email"
                name="email"
                type="email"
                required
                placeholder="name@bga.ge"
                autoComplete="off"
                className="h-9 min-w-0 flex-1 rounded-md border border-line bg-white px-3 text-[13px] text-ink outline-none transition placeholder:text-muted/70 hover:border-navy-300 focus:border-navy-400"
              />
              <button type="submit" className="flex h-9 items-center gap-1.5 rounded-md bg-navy-900 px-3 text-xs font-medium text-white transition hover:bg-navy-800">
                <IconPlus size={14} /> Add
              </button>
            </form>
          </Card>
          <Card title="How access works">
            <ul className="list-disc space-y-1 pl-4 text-[13px] leading-relaxed text-muted">
              <li>Anyone with a @bga.ge Google account can sign in. They see the classes they teach and their tutor group, from Bromcom.</li>
              <li>Leadership roles given here widen that: principal and senior leadership see the whole school; heads of department and section see their subjects or year groups.</li>
              <li>Admins are set in ADMIN_EMAILS in Railway, so nobody can make an admin from this page.</li>
            </ul>
          </Card>
        </div>

        <Card
          title="People"
          subtitle={`${users.length} in the app`}
          flush
          action={
            <nav className="flex flex-wrap gap-1" aria-label="Filter">
              {(Object.keys(FILTERS) as Filter[]).map((k) => {
                const n = users.filter(FILTERS[k].test).length;
                const on = k === filter;
                return (
                  <Link
                    key={k}
                    href={k === "all" ? "/admin/users" : `/admin/users?show=${k}`}
                    aria-current={on ? "page" : undefined}
                    className={`rounded-md px-2 py-1 font-medium transition ${on ? "bg-navy-900 text-white" : "text-muted hover:bg-navy-50 hover:text-ink"}`}
                  >
                    {FILTERS[k].label} <span className="tabular-nums opacity-70">{n}</span>
                  </Link>
                );
              })}
            </nav>
          }
        >
          <div className="overflow-x-auto">
            <table className="w-full text-[13px]">
              <thead className="bg-surface text-muted">
                <tr>
                  <th className={th}>Person</th>
                  <th className={th}>Bromcom staff record</th>
                  <th className={th}>Roles</th>
                  <th className={th}>Last sign-in</th>
                  <th className={th}>Status</th>
                </tr>
              </thead>
              <tbody>
                {shown.map((u) => (
                  <tr key={u.id} className="border-t border-line transition hover:bg-surface/60">
                    <td className={td}>
                      <Link href={`/admin/users/${u.id}`} className="font-medium text-navy-800 hover:underline">
                        {u.name ?? u.staffName ?? u.email}
                      </Link>
                      {(u.name ?? u.staffName) && <p className="text-xs text-muted">{u.email}</p>}
                    </td>
                    <td className={td}>
                      {u.staffId ? (
                        <>
                          <span className="text-ink">{u.staffName ?? `Record ${u.staffId}`}</span>
                          <p className="text-xs text-muted">
                            {u.classesTaught} {u.classesTaught === 1 ? "class" : "classes"}
                            {u.tutorGroups.length ? ` · tutor of ${u.tutorGroups.join(", ")}` : ""}
                          </p>
                        </>
                      ) : (
                        <span className="text-amber-700">Not linked</span>
                      )}
                    </td>
                    <td className={`${td} max-w-xs`}>
                      {u.roles.length ? (
                        <ul className="space-y-0.5">
                          {[...u.roles]
                            .sort((a, b) => ROLE_ORDER.indexOf(a.role) - ROLE_ORDER.indexOf(b.role))
                            .map((r) => (
                              <li key={r.role} className={LEADER.has(r.role) ? "text-ink" : "text-muted"}>
                                {roleText(r.role, r.scope, options)}
                              </li>
                            ))}
                        </ul>
                      ) : (
                        <span className="text-muted">None</span>
                      )}
                    </td>
                    <td className={`${td} whitespace-nowrap`} title={u.lastLoginAt ? formatTbilisi(u.lastLoginAt) : undefined}>
                      {u.lastLoginAt ? formatRelativeTbilisi(u.lastLoginAt, now) : <span className="text-muted">Never</span>}
                    </td>
                    <td className={td}>
                      <StatusBadge u={u} />
                    </td>
                  </tr>
                ))}
                {!shown.length && (
                  <tr>
                    <td colSpan={5} className="px-3 py-6 text-center text-muted">
                      Nobody here.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </Card>

        <Card title="Recent changes" subtitle="Everything changed on this page, newest first" flush>
          <div className="overflow-x-auto">
            <table className="w-full text-[13px]">
              <thead className="bg-surface text-muted">
                <tr>
                  <th className={th}>When</th>
                  <th className={th}>Person</th>
                  <th className={th}>Change</th>
                  <th className={th}>By</th>
                </tr>
              </thead>
              <tbody>
                {changes.map((c) => {
                  const who = byEmail.get(c.userEmail);
                  return (
                    <tr key={c.id} className="border-t border-line">
                      <td className={`${td} whitespace-nowrap`}>{formatTbilisi(c.at)}</td>
                      <td className={td}>
                        {who ? (
                          <Link href={`/admin/users/${who.id}`} className="text-navy-800 hover:underline">
                            {who.name ?? who.staffName ?? c.userEmail}
                          </Link>
                        ) : (
                          c.userEmail
                        )}
                      </td>
                      <td className={td}>{describeChange(c, options)}</td>
                      <td className={`${td} text-muted`}>{c.adminEmail}</td>
                    </tr>
                  );
                })}
                {!changes.length && (
                  <tr>
                    <td colSpan={4} className="px-3 py-6 text-center text-muted">
                      No changes yet.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </Card>
      </main>
    </>
  );
}
