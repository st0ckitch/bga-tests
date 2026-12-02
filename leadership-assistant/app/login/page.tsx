import { redirect } from "next/navigation";
import { auth, signIn } from "@/lib/auth";
import { isPreviewMode } from "@/lib/auth/preview";

export const dynamic = "force-dynamic";

const ERRORS: Record<string, string> = {
  AccessDenied: "Only BGA staff accounts (@bga.ge) can sign in.",
  Configuration: "Sign-in is not configured correctly. Please tell the admin.",
};

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  if (isPreviewMode()) redirect("/");
  const session = await auth();
  if (session?.user?.uid) redirect("/");
  const { error } = await searchParams;
  const message = error ? (ERRORS[error] ?? "Sign-in failed. Please try again.") : null;

  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col justify-center px-4 py-10">
      <h1 className="text-2xl font-semibold text-[var(--bga-navy)]">BGA Leadership Assistant</h1>
      <p className="mt-2 text-gray-600">Ask questions about attendance, marks, behaviour and timetables in plain English or Georgian.</p>

      {message && (
        <p role="alert" className="mt-6 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800">
          {message}
        </p>
      )}

      <form
        className="mt-6"
        action={async () => {
          "use server";
          await signIn("google", { redirectTo: "/" });
        }}
      >
        <button className="w-full rounded-lg bg-[var(--bga-navy)] px-4 py-3 font-medium text-white hover:opacity-90">
          Sign in with Google (@bga.ge)
        </button>
      </form>

      <section className="mt-8 rounded-lg border border-gray-200 bg-white p-4 text-sm text-gray-600">
        <h2 className="font-medium text-gray-900">Privacy</h2>
        <p className="mt-1">
          This app reads a copy of BGA&apos;s Bromcom data (students, staff, classes, timetable, attendance, marks and
          behaviour) and shows each person only the data their role allows. It never changes Bromcom. SEN, medical,
          safeguarding and finance data are not included.
        </p>
        <p className="mt-2">
          Questions you ask, the data looked up to answer them and the time are logged for 12 months for security and
          quality checks. Questions are processed by the Claude AI service.
        </p>
        <p className="mt-2">Questions about this app or your data: contact the BGA data protection lead.</p>
      </section>
    </main>
  );
}
