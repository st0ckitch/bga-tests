import { redirect } from "next/navigation";
import { auth, signIn } from "@/lib/auth";
import { isPreviewMode } from "@/lib/auth/preview";
import { IconChart, IconDatabase, IconShield } from "@/lib/ui/icons";

export const dynamic = "force-dynamic";

const ERRORS: Record<string, string> = {
  AccessDenied: "Only BGA staff accounts (@bga.ge) can sign in.",
  Configuration: "Sign-in is not configured correctly. Please tell the admin.",
  Inactive: "Your account has been switched off. Please tell the admin.",
};

function GoogleMark() {
  return (
    <svg width="18" height="18" viewBox="0 0 48 48" aria-hidden="true">
      <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z" />
      <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z" />
      <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z" />
      <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z" />
    </svg>
  );
}

const POINTS = [
  { Icon: IconChart, text: "Attendance, marks, behaviour, timetables and cover, answered with tables and charts." },
  { Icon: IconShield, text: "Each person sees only what their role allows. Access is decided on the server." },
  { Icon: IconDatabase, text: "Reads a copy of Bromcom and says when it was taken. Never writes to Bromcom." },
];

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  if (isPreviewMode()) redirect("/");
  const { error } = await searchParams;
  const session = await auth();
  if (session?.user?.uid && !error) redirect("/");
  const message = error ? (ERRORS[error] ?? "Sign-in failed. Please try again.") : null;

  return (
    <main className="grid min-h-dvh lg:grid-cols-[1.1fr_1fr]">
      <section className="relative hidden overflow-hidden bg-navy-950 p-12 text-white lg:flex lg:flex-col lg:justify-between">
        <div className="pointer-events-none absolute -top-32 -right-32 h-96 w-96 rounded-full bg-navy-700/40 blur-3xl" aria-hidden="true" />
        <div className="pointer-events-none absolute -bottom-40 -left-20 h-[28rem] w-[28rem] rounded-full bg-navy-600/30 blur-3xl" aria-hidden="true" />
        <div className="relative flex items-center gap-3">
          <div className="grid h-10 w-10 place-items-center rounded-lg bg-white/10 text-[12px] font-bold tracking-wider ring-1 ring-white/15">BGA</div>
          <div>
            <p className="text-[15px] font-semibold leading-tight">Leadership Assistant</p>
            <p className="text-[11px] text-white/55">British Georgian Academy</p>
          </div>
        </div>
        <div className="relative max-w-md">
          <h2 className="text-[34px] leading-tight font-semibold tracking-tight">School data, answered in plain language.</h2>
          <ul className="mt-8 space-y-4 text-[15px] text-white/80">
            {POINTS.map(({ Icon, text }) => (
              <li key={text} className="flex items-start gap-3">
                <span className="mt-0.5 grid h-7 w-7 shrink-0 place-items-center rounded-md bg-white/10">
                  <Icon size={15} />
                </span>
                <span className="leading-relaxed">{text}</span>
              </li>
            ))}
          </ul>
        </div>
        <p className="relative text-xs text-white/45">For BGA staff. Tbilisi, Georgia.</p>
      </section>

      <section className="flex items-center justify-center p-6 sm:p-10">
        <div className="w-full max-w-sm">
          <div className="mb-8 flex items-center gap-3 lg:hidden">
            <div className="grid h-10 w-10 place-items-center rounded-lg bg-navy-950 text-[12px] font-bold tracking-wider text-white">BGA</div>
            <div>
              <p className="text-[15px] font-semibold leading-tight text-ink">Leadership Assistant</p>
              <p className="text-[11px] text-muted">British Georgian Academy</p>
            </div>
          </div>
          <h1 className="text-2xl font-semibold tracking-tight text-ink">Sign in</h1>
          <p className="mt-1.5 text-sm text-muted">Use your BGA Google account (@bga.ge).</p>

          {message && (
            <p role="alert" className="mt-6 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800">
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
            <button
              type="submit"
              className="flex w-full items-center justify-center gap-3 rounded-xl border border-line bg-white px-4 py-3 text-[15px] font-medium text-ink shadow-card transition hover:border-navy-300 hover:shadow-pop"
            >
              <GoogleMark /> Continue with Google
            </button>
          </form>

          <section className="mt-8 rounded-xl border border-line bg-white p-4 text-[13px] leading-relaxed text-muted shadow-card">
            <h2 className="font-semibold text-ink">Privacy</h2>
            <p className="mt-1">
              This app reads a copy of BGA&apos;s Bromcom data (students, staff, classes, timetable, attendance, marks, behaviour and the SEN register) and shows each person
              only the data their role allows. It never changes Bromcom. Medical, safeguarding and finance data are not included, nor SEN notes. Home addresses are kept
              at street level only, without house or flat numbers, and only school leaders see them. Dates of birth are kept as year and month.
            </p>
            <p className="mt-2">
              Questions you ask, the data looked up to answer them and the time are logged for 12 months for security and quality checks. Questions are processed by the
              Claude AI service.
            </p>
            <p className="mt-2">Questions about this app or your data: contact the BGA data protection lead.</p>
          </section>
        </div>
      </section>
    </main>
  );
}
