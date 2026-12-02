import Link from "next/link";
import { getDb } from "@/db";
import { signOut } from "@/lib/auth";
import { isPreviewMode } from "@/lib/auth/preview";
import { lastSuccessfulSync } from "@/lib/bromcom/sync";
import { formatTbilisi } from "./format";

async function dataUpdated(): Promise<string> {
  try {
    return formatTbilisi(await lastSuccessfulSync(getDb()));
  } catch {
    return "unavailable";
  }
}

export async function AppHeader({ name, isAdmin }: { name: string; isAdmin: boolean }) {
  const updated = await dataUpdated();
  const preview = isPreviewMode();
  return (
    <header className="sticky top-0 z-10 border-b border-gray-200 bg-white/95 backdrop-blur">
      <div className="mx-auto flex max-w-3xl items-center justify-between gap-3 px-4 py-3">
        <div className="min-w-0">
          <Link href="/" className="block truncate font-semibold text-[var(--bga-navy)]">
            BGA Leadership Assistant
          </Link>
          <p className="text-xs text-gray-500">Data updated: {updated}</p>
        </div>
        <nav className="flex shrink-0 items-center gap-3 text-sm">
          {isAdmin && (
            <Link href="/admin/sync" className="text-gray-700 hover:underline">
              Sync status
            </Link>
          )}
          {preview ? (
            <span className="rounded-md bg-amber-100 px-2 py-1 text-xs font-medium text-amber-900">Preview: sign-in off</span>
          ) : (
          <form
            action={async () => {
              "use server";
              await signOut({ redirectTo: "/login" });
            }}
          >
            <button className="rounded-md border border-gray-300 px-2.5 py-1 text-gray-700 hover:bg-gray-50" title={name}>
              Sign out
            </button>
          </form>
          )}
        </nav>
      </div>
    </header>
  );
}
