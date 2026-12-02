import { requireUser } from "@/lib/auth";
import { AppHeader } from "@/lib/ui/AppHeader";

export const dynamic = "force-dynamic";

export default async function HomePage() {
  const user = await requireUser();
  const isAdmin = user.roles.includes("admin");

  return (
    <>
      <AppHeader name={user.name ?? user.email ?? ""} isAdmin={isAdmin} />
      <main className="mx-auto max-w-3xl px-4 py-6">
        <h1 className="text-xl font-semibold">Hello{user.name ? `, ${user.name.split(" ")[0]}` : ""}</h1>
        <p className="mt-1 text-sm text-gray-600">
          Signed in as {user.email}. Roles: {user.roles.length ? user.roles.join(", ") : "none yet"}.
        </p>

        {!user.bromcomStaffId && (
          <p className="mt-4 rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900">
            Your account is not linked to a Bromcom staff record yet, so you cannot see school data. Please ask an admin.
          </p>
        )}

        <section className="mt-6 rounded-lg border border-dashed border-gray-300 bg-white p-6 text-center text-gray-500">
          The chat assistant arrives in phase 3.
        </section>
      </main>
    </>
  );
}
