"use client";

import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { SCHOOL_TZ } from "../format";
import { IconPlus } from "../icons";

interface ChatSummary {
  id: string;
  title: string;
  updatedAt: string;
}

/** Name of the Tbilisi day a chat was last used on: Today, Yesterday or the date. */
function dayGroup(iso: string, now: Date): string {
  const day = (d: Date) => new Intl.DateTimeFormat("en-GB", { timeZone: SCHOOL_TZ, day: "numeric", month: "short" }).format(d);
  const d = day(new Date(iso));
  if (d === day(now)) return "Today";
  if (d === day(new Date(now.getTime() - 86_400_000))) return "Yesterday";
  return "Earlier";
}

/** Recent chats in the sidebar. Refreshes when the chat app says a turn finished (bga:chats). */
export function ChatList() {
  const [chats, setChats] = useState<ChatSummary[] | null>(null);
  const pathname = usePathname();
  const current = useSearchParams().get("chat");

  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/chats", { cache: "no-store" });
      if (res.ok) setChats(await res.json());
    } catch {
      /* keep what we have */
    }
  }, []);

  useEffect(() => {
    load();
    window.addEventListener("bga:chats", load);
    return () => window.removeEventListener("bga:chats", load);
  }, [load]);

  const now = new Date();
  const groups: { label: string; items: ChatSummary[] }[] = [];
  for (const c of chats ?? []) {
    const label = dayGroup(c.updatedAt, now);
    const g = groups.find((x) => x.label === label);
    if (g) g.items.push(c);
    else groups.push({ label, items: [c] });
  }

  return (
    <div className="mt-5 flex min-h-0 flex-1 flex-col">
      <div className="flex items-center justify-between px-5 pb-1">
        <p className="text-[11px] font-semibold tracking-wider text-white/45 uppercase">Recent chats</p>
        <Link href="/" className="flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[11.5px] text-white/70 transition hover:bg-white/10 hover:text-white" title="Start a new chat">
          <IconPlus size={13} /> New
        </Link>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto px-3 pb-2">
        {chats === null && (
          <div className="space-y-1.5 px-2 pt-2">
            {[0, 1, 2].map((i) => (
              <div key={i} className="h-4 animate-pulse rounded bg-white/10" style={{ width: `${80 - i * 15}%` }} />
            ))}
          </div>
        )}
        {chats?.length === 0 && <p className="px-2 py-2 text-xs text-white/45">Your chats will appear here.</p>}
        {groups.map((g) => (
          <div key={g.label}>
            <p className="px-2 pt-2 pb-1 text-[10.5px] font-medium tracking-wider text-white/35 uppercase">{g.label}</p>
            {g.items.map((c) => {
              const active = pathname === "/" && current === c.id;
              return (
                <Link
                  key={c.id}
                  href={`/?chat=${c.id}`}
                  title={c.title}
                  aria-current={active ? "page" : undefined}
                  className={`block truncate rounded-md px-2 py-1.5 text-[13px] transition ${active ? "bg-white/12 text-white" : "text-white/70 hover:bg-white/8 hover:text-white"}`}
                >
                  {c.title}
                </Link>
              );
            })}
          </div>
        ))}
      </div>
    </div>
  );
}
