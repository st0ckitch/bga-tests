import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { getDb } from "@/db";
import { getUser, recentChanges, roleOptions, staffOptions } from "@/lib/auth/admin";
import { buildScope, storedRoles } from "@/lib/auth/scope";
import { accessSummary } from "@/lib/ui/access";
import { describeChange } from "@/lib/ui/adminChanges";
import { Card } from "@/lib/ui/Card";
import { ConfirmButton } from "@/lib/ui/ConfirmButton";
import { formatTbilisi } from "@/lib/ui/format";
import { IconArrowRight, IconEye } from "@/lib/ui/icons";
import { ROLE_LABELS } from "@/lib/ui/roles";
import { session } from "@/lib/ui/shell/session";
import { TopBar } from "@/lib/ui/shell/TopBar";
import { linkStaffAction, saveRolesAction, setBlockedAction, viewAsAction } from "../actions";
import { Notice, StatusBadge } from "../parts";

export const dynamic = "force-dynamic";

const box = "h-4 w-4 shrink-0 rounded border-line accent-navy-800";
const btn = "flex h-8 items-center gap-1.5 rounded-md bg-navy-900 px-3 text-xs font-medium text-white transition hover:bg-navy-800";
const btn2 = "flex h-8 items-center gap-1.5 rounded-md border border-line bg-white px-3 text-xs font-medium text-ink transition hover:border-navy-300";

function Check({ name, value, checked, label, hint }: { name: string; value?: string; checked: boolean; label: string; hint?: string }) {
  return (
    <label className="flex cursor-pointer items-start gap-2.5 rounded-md px-1 py-1 text-[13px] text-ink hover:bg-surface">
      <input type="checkbox" name={name} value={value ?? "on"} defaultChecked={checked} className={`${box} mt-0.5`} />
      <span>
        {label}
        {hint && <span className="block text-xs text-muted">{hint}</span>}
      </span>
    </label>
  );
}

function Group({ legend, hint, children }: { legend: string; hint: string; children: React.ReactNode }) {
  return (
    <fieldset className="rounded-lg border border-line p-3">
      <legend className="px-1 text-[13px] font-semibold text-ink">{legend}</legend>
      <p className="mb-2 px-1 text-xs text-muted">{hint}</p>
      <div className="grid grid-cols-2 gap-x-3 sm:grid-cols-3">{children}</div>
    </fieldset>
  );
}

export default async function UserPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | undefined>> }) {
  const { user: me } = await session();
  if (!me.isAdmin) redirect("/");
  const { id } = await params;
  const sp = await searchParams;
  if (!/^\d{1,9}$/.test(id)) notFound();
  const db = getDb();
  const u = await getUser(db, Number(id));
  if (!u) notFound();
  const [options, staff, changes, info] = await Promise.all([
    roleOptions(db),
    staffOptions(db, u.staffId),
    recentChanges(db, { userEmail: u.email, limit: 30 }),
    buildScope(db, { staffId: u.staffId, roles: await storedRoles(db, u.email, u.staffId) }),
  ]);
  const has = (role: string) => u.roles.find((r) => r.role === role);
  const ids = (role: string, key: string) => new Set(((has(role)?.scope[key] as string[] | undefined) ?? []).map(String));
  const yg = ids("head_of_section", "yearGroupIds");
  const depts = ids("hod", "departmentIds");
  const subs = ids("hod", "subjectIds");
  const fixed = u.roles.filter((r) => r.role === "admin" || r.role === "teacher" || r.role === "tutor");
  const isMe = u.email === me.email;

  return (
    <>
      <TopBar title={u.name ?? u.staffName ?? u.email} subtitle={u.name ?? u.staffName ? u.email : undefined}>
        <Link href="/admin/users" className={btn2}>
          All users
        </Link>
      </TopBar>
      <main className="mx-auto max-w-6xl space-y-5 px-4 py-6 sm:px-6">
        <Notice saved={sp.saved} error={sp.error} />

        <div className="grid items-start gap-4 lg:grid-cols-[3fr_2fr]">
          <Card title="Leadership roles" subtitle="Each one widens what they can see. Saving replaces their leadership roles with what is ticked here.">
            <form action={saveRolesAction} className="space-y-3">
              <input type="hidden" name="userId" value={u.id} />
              <div className="grid gap-1 sm:grid-cols-2">
                <Check name="principal" checked={!!has("principal")} label={ROLE_LABELS.principal} hint="Whole school" />
                <Check name="slt" checked={!!has("slt")} label={ROLE_LABELS.slt} hint="Whole school" />
              </div>
              <Group legend={ROLE_LABELS.head_of_section} hint="Everything about the students, classes and teachers of these year groups">
                {options.yearGroups.map((y) => (
                  <Check key={y.id} name="yearGroupIds" value={y.id} checked={yg.has(y.id)} label={y.name} />
                ))}
                {!options.yearGroups.length && <p className="col-span-full text-xs text-muted">No year groups in the copy yet.</p>}
              </Group>
              <Group legend={ROLE_LABELS.hod} hint="All classes, students and teachers of these departments or subjects">
                {options.departments.map((d) => (
                  <Check key={`d${d.id}`} name="departmentIds" value={d.id} checked={depts.has(d.id)} label={d.name} hint="Department" />
                ))}
                {options.subjects.map((s) => (
                  <Check key={`s${s.id}`} name="subjectIds" value={s.id} checked={subs.has(s.id)} label={s.name} />
                ))}
                {!options.subjects.length && !options.departments.length && <p className="col-span-full text-xs text-muted">No subjects in the copy yet.</p>}
              </Group>
              <div className="flex flex-wrap items-center gap-3 pt-1">
                <button type="submit" className={btn}>
                  Save roles
                </button>
                <p className="text-xs text-muted">Teacher and tutor come from Bromcom. Admin comes from ADMIN_EMAILS in Railway.</p>
              </div>
            </form>
          </Card>

          <div className="space-y-4">
            <Card title="What they can see">
              <p className="text-[13px] text-ink">{u.active ? accessSummary(info, "they") : "Nothing: they cannot sign in."}</p>
              {fixed.length > 0 && (
                <ul className="mt-2 space-y-0.5 text-xs text-muted">
                  {fixed.map((r) => (
                    <li key={r.role}>
                      {ROLE_LABELS[r.role]}: {r.source === "env" ? "from ADMIN_EMAILS in Railway" : "from Bromcom"}
                    </li>
                  ))}
                </ul>
              )}
              {u.staffId && u.active && (
                <form action={viewAsAction} className="mt-3">
                  <input type="hidden" name="staffId" value={u.staffId} />
                  <button type="submit" className={btn2} title="Open the Assistant as this person sees it">
                    <IconEye size={14} /> View the app as them <IconArrowRight size={12} />
                  </button>
                </form>
              )}
            </Card>

            <Card title="Bromcom staff record" subtitle="Decides which classes and tutor group count as theirs">
              <p className="mb-2 text-[13px] text-ink">
                {u.staffId ? (
                  <>
                    {u.staffName ?? `Record ${u.staffId}`}
                    {u.staffCurrent === false && <span className="text-amber-700"> (has left the school)</span>}
                    <span className="block text-xs text-muted">
                      {u.classesTaught} {u.classesTaught === 1 ? "class" : "classes"}
                      {u.tutorGroups.length ? ` · tutor of ${u.tutorGroups.join(", ")}` : ""}
                    </span>
                  </>
                ) : (
                  <span className="text-amber-700">Not linked. Sign-in links it when exactly one staff record has their address.</span>
                )}
              </p>
              <form action={linkStaffAction} className="flex flex-wrap items-center gap-2">
                <input type="hidden" name="userId" value={u.id} />
                <label htmlFor="staffId" className="sr-only">
                  Staff record
                </label>
                <select
                  id="staffId"
                  name="staffId"
                  defaultValue={u.staffId ?? ""}
                  className="h-8 min-w-0 flex-1 rounded-md border border-line bg-white px-2 text-xs text-ink outline-none transition hover:border-navy-300 focus:border-navy-400"
                >
                  <option value="" disabled>
                    Pick a staff record
                  </option>
                  {staff.map((s) => (
                    <option key={s.id} value={s.id} disabled={!!s.linkedTo && s.linkedTo !== u.email}>
                      {s.name}
                      {s.linkedTo && s.linkedTo !== u.email ? ` (linked to ${s.linkedTo})` : ""}
                      {!s.current ? " (left)" : ""}
                    </option>
                  ))}
                </select>
                <button type="submit" className={btn2}>
                  Link
                </button>
              </form>
            </Card>

            <Card title="Sign-in">
              <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-[13px]">
                <dt className="text-muted">Status</dt>
                <dd>
                  <StatusBadge u={u} />
                </dd>
                <dt className="text-muted">Last sign-in</dt>
                <dd className="text-ink">{u.lastLoginAt ? formatTbilisi(u.lastLoginAt) : "Never"}</dd>
                <dt className="text-muted">In the app since</dt>
                <dd className="text-ink">{formatTbilisi(u.createdAt)}</dd>
                {u.blockedAt && (
                  <>
                    <dt className="text-muted">Access off</dt>
                    <dd className="text-ink">
                      {formatTbilisi(u.blockedAt)} by {u.blockedBy}
                    </dd>
                  </>
                )}
              </dl>
              <form action={setBlockedAction} className="mt-3">
                <input type="hidden" name="userId" value={u.id} />
                <input type="hidden" name="blocked" value={u.blockedAt ? "0" : "1"} />
                {u.blockedAt ? (
                  <button type="submit" className={btn2}>
                    Turn access back on
                  </button>
                ) : isMe || u.envAdmin ? (
                  <p className="text-xs text-muted">{isMe ? "This is you." : "An admin through ADMIN_EMAILS: take them off that list in Railway to remove access."}</p>
                ) : (
                  <ConfirmButton
                    message={`Turn off access for ${u.email}? They are signed out within five minutes and cannot sign in until you turn it back on.`}
                    className="flex h-8 items-center gap-1.5 rounded-md border border-red-200 bg-white px-3 text-xs font-medium text-red-700 transition hover:bg-red-50"
                  >
                    Turn access off
                  </ConfirmButton>
                )}
              </form>
            </Card>
          </div>
        </div>

        <Card title="Changes" subtitle="Everything changed for this person on the Users page" flush>
          <ul className="divide-y divide-line text-[13px]">
            {changes.map((c) => (
              <li key={c.id} className="flex flex-wrap gap-x-4 gap-y-0.5 px-4 py-2">
                <span className="w-36 shrink-0 text-muted">{formatTbilisi(c.at)}</span>
                <span className="flex-1 text-ink">{describeChange(c, options)}</span>
                <span className="text-xs text-muted">{c.adminEmail}</span>
              </li>
            ))}
            {!changes.length && <li className="px-4 py-6 text-center text-muted">No changes yet.</li>}
          </ul>
        </Card>
      </main>
    </>
  );
}
