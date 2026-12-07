import type { AdminUser } from "@/lib/auth/admin";
import { Badge } from "@/lib/ui/Badge";
import { IconAlert, IconCheck } from "@/lib/ui/icons";

/** The result of the last change: ?saved= or ?error= on the URL. */
export function Notice({ saved, error }: { saved?: string; error?: string }) {
  if (!saved && !error) return null;
  return (
    <div
      role={error ? "alert" : "status"}
      className={`flex items-start gap-2 rounded-xl border px-4 py-3 text-[13px] ${error ? "border-red-200 bg-red-50 text-red-800" : "border-emerald-200 bg-emerald-50 text-emerald-800"}`}
    >
      {error ? <IconAlert size={16} className="mt-0.5 shrink-0" /> : <IconCheck size={16} className="mt-0.5 shrink-0" />}
      <p>{error ?? saved}</p>
    </div>
  );
}

/** Whether the person can sign in, in a word. */
export function StatusBadge({ u }: { u: AdminUser }) {
  if (u.blockedAt) return <Badge status="failed">Access off</Badge>;
  if (!u.active) return <Badge status="partial">Left Bromcom</Badge>;
  if (!u.lastLoginAt) return <Badge status="neutral">Not signed in yet</Badge>;
  return <Badge status="success">Active</Badge>;
}

