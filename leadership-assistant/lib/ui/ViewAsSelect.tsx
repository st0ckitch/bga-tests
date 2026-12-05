"use client";

import { IconEye } from "./icons";

/** Admin "view as": picking a name submits the surrounding form (a server action sets the cookie). */
export function ViewAsSelect({ staff, value, roles }: { staff: { id: string; full_name: string }[]; value: string; roles: string[] }) {
  return (
    <label className="flex items-center gap-1.5 text-xs text-muted" title="See the app as another member of staff sees it">
      <IconEye size={14} />
      <span className="hidden xl:inline">View as</span>
      <select
        name="staffId"
        defaultValue={value}
        onChange={(e) => e.currentTarget.form?.requestSubmit()}
        className="h-8 max-w-[200px] rounded-md border border-line bg-white px-2 text-xs text-ink outline-none transition hover:border-navy-300 focus:border-navy-400"
      >
        <option value="">Myself ({roles.join(", ")})</option>
        {staff.map((s) => (
          <option key={s.id} value={s.id}>
            {s.full_name}
          </option>
        ))}
      </select>
    </label>
  );
}
