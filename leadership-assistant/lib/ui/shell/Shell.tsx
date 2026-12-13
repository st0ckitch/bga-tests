"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Suspense, useEffect, useState, type ReactNode } from "react";
import { initials } from "../format";
import { IconChat, IconFile, IconGrid, IconLogout, IconSync, IconUsers, IconX } from "../icons";
import { roleLabel } from "../roles";
import { ChatList } from "./ChatList";
import { ShellContext } from "./ShellContext";

export interface ShellUser {
  name: string;
  email: string;
  roles: string[];
  isAdmin: boolean;
}

/** The dashboard frame: a navy sidebar (drawer on small screens) and the page beside it. */
export function Shell({ user, preview, signOut, children }: { user: ShellUser; preview: boolean; signOut: () => Promise<void>; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const pathname = usePathname();

  useEffect(() => setOpen(false), [pathname]);
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  const nav = [
    { href: "/", label: "Assistant", Icon: IconChat, active: pathname === "/" },
    { href: "/overview", label: "Overview", Icon: IconGrid, active: pathname.startsWith("/overview") },
    { href: "/reports", label: "Reports", Icon: IconFile, active: pathname.startsWith("/reports") },
    ...(user.isAdmin
      ? [
          { href: "/admin/sync", label: "Sync status", Icon: IconSync, active: pathname.startsWith("/admin/sync") },
          { href: "/admin/users", label: "Users", Icon: IconUsers, active: pathname.startsWith("/admin/users") },
        ]
      : []),
  ];

  return (
    <ShellContext.Provider value={{ open, setOpen }}>
      <div className="min-h-dvh lg:pl-[280px]">
        {open && <button type="button" aria-label="Close menu" className="fixed inset-0 z-30 bg-navy-950/50 lg:hidden" onClick={() => setOpen(false)} />}
        <aside
          className={`fixed inset-y-0 left-0 z-40 flex w-[280px] flex-col bg-navy-950 text-white transition-transform duration-200 lg:translate-x-0 ${open ? "translate-x-0 shadow-pop" : "-translate-x-full"}`}
          aria-label="Sidebar"
        >
          <div className="flex items-center gap-3 px-5 pt-5 pb-4">
            <div className="grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-white/10 text-[12px] font-bold tracking-wider ring-1 ring-white/15">BGA</div>
            <div className="min-w-0">
              <p className="truncate text-[15px] font-semibold leading-tight">Leadership Assistant</p>
              <p className="truncate text-[11px] text-white/55">British Georgian Academy</p>
            </div>
            <button type="button" className="ml-auto rounded-md p-1 text-white/70 hover:bg-white/10 lg:hidden" onClick={() => setOpen(false)} aria-label="Close menu">
              <IconX />
            </button>
          </div>

          <nav className="space-y-0.5 px-3" aria-label="Main">
            {nav.map(({ href, label, Icon, active }) => (
              <Link
                key={href}
                href={href}
                aria-current={active ? "page" : undefined}
                className={`flex items-center gap-3 rounded-lg px-3 py-2 text-[13.5px] font-medium transition ${active ? "bg-white/12 text-white" : "text-white/70 hover:bg-white/8 hover:text-white"}`}
              >
                <Icon size={17} className={active ? "text-white" : "text-white/60"} />
                {label}
              </Link>
            ))}
          </nav>

          <Suspense fallback={<div className="flex-1" />}>
            <ChatList />
          </Suspense>

          <div className="border-t border-white/10 p-3">
            {preview && <p className="mb-2 rounded-md bg-amber-400/15 px-2 py-1 text-[11px] text-amber-200">Preview: sign-in off, sandbox school</p>}
            <div className="flex items-center gap-3">
              <div className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-navy-500 text-[11px] font-semibold">{initials(user.name || user.email)}</div>
              <div className="min-w-0 flex-1">
                <p className="truncate text-[13px] font-medium" title={user.email}>
                  {user.name || user.email}
                </p>
                <p className="truncate text-[11px] text-white/55">{roleLabel(user.roles)}</p>
              </div>
              {!preview && (
                <form action={signOut}>
                  <button type="submit" className="rounded-md p-1.5 text-white/60 transition hover:bg-white/10 hover:text-white" title="Sign out" aria-label="Sign out">
                    <IconLogout size={16} />
                  </button>
                </form>
              )}
            </div>
          </div>
        </aside>
        {children}
      </div>
    </ShellContext.Provider>
  );
}
