"use client";

import { useSearchParams } from "next/navigation";
import { Suspense, useCallback, useEffect, useRef, useState } from "react";
import { defaultPeriod, periodLabel, samePeriod, type Period } from "@/lib/ai/period";
import { IconCalendar, IconCheck, IconCopy } from "../icons";
import { Composer } from "./Composer";
import { DataChart } from "./DataChart";
import { useExportableChat } from "./ChatExport";
import { DataTable } from "./DataTable";
import { EmptyState } from "./EmptyState";
import { HowFooter } from "./HowFooter";
import { Markdown } from "./Markdown";
import { PeriodPicker } from "./PeriodPicker";
import { ReportCard } from "./ReportCard";
import { Steps } from "./Steps";

type Display =
  | { type: "table"; title: string; columns: string[]; rows: Record<string, unknown>[] }
  | { type: "chart"; title: string; chart: "line" | "bar"; x: string; y: string[]; rows: Record<string, unknown>[] }
  | { type: "report"; title: string; description: string; href: string }
  | { type: "how"; lines: string[] };

interface Turn {
  id: number;
  question: string;
  answer: string;
  display: Display[];
  /** Status lines seen while the answer was being made ("Looking up attendance"). */
  steps: string[];
  /** The chat's period when the question was asked. */
  period: Period | null;
  status?: string;
  error?: string;
  pending?: boolean;
  stopped?: boolean;
}

interface Props {
  suggestions: string[];
  greeting: string;
  access: string;
  /** Today's date in Tbilisi (yyyy-mm-dd), for the period picker. */
  today: string;
}

/**
 * The chat. The URL carries the open chat (/?chat=<id>) so the sidebar, the back button and reloads
 * all agree; /?q=<question> prefills the box (used by the Overview tiles). Each chat has a period
 * (DECISIONS.md D58) chosen in the question box and sent with every question.
 */
export function ChatApp(props: Props) {
  return (
    <Suspense fallback={null}>
      <Chat {...props} />
    </Suspense>
  );
}

function Chat({ suggestions, greeting, access, today }: Props) {
  const params = useSearchParams();
  const chatParam = params.get("chat");
  const prefill = params.get("q");

  const [turns, setTurns] = useState<Turn[]>([]);
  const [input, setInput] = useState(prefill ?? "");
  const [period, setPeriod] = useState<Period>(() => defaultPeriod(today));
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(false);
  const chatIdRef = useRef<string | null>(null);
  /** The open chat once it is saved, for the PDF button (chatIdRef is what requests use). */
  const [openChat, setOpenChat] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const seq = useRef(0);
  const bottom = useRef<HTMLDivElement>(null);
  const stick = useRef(true);

  // A prefilled question: into the box, then out of the URL.
  useEffect(() => {
    if (!prefill) return;
    setInput(prefill);
    window.history.replaceState(null, "", chatParam ? `/?chat=${chatParam}` : "/");
  }, [prefill, chatParam]);

  const reset = useCallback(() => {
    abortRef.current?.abort();
    chatIdRef.current = null;
    setOpenChat(null);
    setTurns([]);
    setPeriod(defaultPeriod(today));
    setBusy(false);
  }, [today]);

  // Keep the chat in step with the URL: open the chat it names, or start afresh when it names none.
  useEffect(() => {
    if (chatParam === chatIdRef.current) return;
    if (!chatParam) {
      reset();
      return;
    }
    let cancelled = false;
    setLoading(true);
    (async () => {
      try {
        const res = await fetch(`/api/chats/${chatParam}`, { cache: "no-store" });
        if (cancelled) return;
        if (!res.ok) {
          reset();
          window.history.replaceState(null, "", "/");
          return;
        }
        const data = (await res.json()) as { chat: { period: Period | null }; turns: { question: string; answer: string; display: Display[]; period: Period | null }[] };
        if (cancelled) return;
        abortRef.current?.abort();
        chatIdRef.current = chatParam;
        setOpenChat(chatParam);
        seq.current = data.turns.length;
        setPeriod(data.chat.period ?? defaultPeriod(today));
        setTurns(data.turns.map((t, i) => ({ id: i, question: t.question, answer: t.answer, display: t.display, period: t.period, steps: [] })));
      } catch {
        if (!cancelled) reset();
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [chatParam, reset, today]);

  // Follow new content only while the reader is near the bottom.
  useEffect(() => {
    const onScroll = () => {
      stick.current = window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 160;
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);
  useEffect(() => {
    if (stick.current) bottom.current?.scrollIntoView({ block: "end" });
  }, [turns]);

  // The chat can be downloaded as a PDF once it has a saved answer (D63).
  useExportableChat(!loading && turns.some((t) => !t.pending && (t.answer || t.display.length > 0)) ? openChat : null, busy);

  async function ask(question: string) {
    const q = question.trim();
    if (!q || busy) return;
    setInput("");
    setBusy(true);
    stick.current = true;
    const id = seq.current++;
    const controller = new AbortController();
    abortRef.current = controller;
    const update = (fn: (t: Turn) => Turn) => setTurns((ts) => ts.map((t) => (t.id === id ? fn(t) : t)));
    setTurns((ts) => [...ts, { id, question: q, answer: "", display: [], steps: [], period, pending: true, status: "Thinking" }]);
    try {
      const res = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ question: q, chatId: chatIdRef.current, period }),
        signal: controller.signal,
      });
      if (!res.ok || !res.body) {
        const err = await res.json().catch(() => ({ error: "Something went wrong." }));
        update((t) => ({ ...t, error: err.error ?? "Something went wrong." }));
        return;
      }
      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buf = "";
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        buf += decoder.decode(value, { stream: true });
        let nl: number;
        while ((nl = buf.indexOf("\n")) >= 0) {
          const line = buf.slice(0, nl).trim();
          buf = buf.slice(nl + 1);
          if (!line) continue;
          const e = JSON.parse(line);
          if (e.type === "meta") {
            if (!chatIdRef.current) {
              chatIdRef.current = e.chatId;
              setOpenChat(e.chatId);
              window.history.replaceState(null, "", `/?chat=${e.chatId}`);
            }
            if (e.period) setPeriod((p) => (samePeriod(p, e.period) ? p : e.period));
          } else if (e.type === "status") update((t) => ({ ...t, status: e.text, steps: t.steps.includes(e.text) ? t.steps : [...t.steps, e.text] }));
          else if (e.type === "text") update((t) => ({ ...t, answer: t.answer + e.delta, status: undefined }));
          else if (e.type === "display") update((t) => ({ ...t, display: [...t.display, e.item] }));
          else if (e.type === "how") update((t) => ({ ...t, display: [...t.display, { type: "how", lines: e.lines }] }));
          else if (e.type === "error") update((t) => ({ ...t, error: e.message }));
        }
      }
    } catch (err) {
      if ((err as Error).name === "AbortError") update((t) => ({ ...t, stopped: true }));
      else update((t) => ({ ...t, error: "The connection was interrupted. Please try again." }));
    } finally {
      update((t) => ({ ...t, pending: false, status: undefined }));
      if (abortRef.current === controller) abortRef.current = null;
      setBusy(false);
      window.dispatchEvent(new Event("bga:chats"));
      window.dispatchEvent(new Event("bga:turn-done"));
    }
  }

  return (
    <div className="mx-auto flex min-h-[calc(100dvh-56px)] w-full max-w-[880px] flex-col px-4 sm:px-6">
      <div className="flex-1 pb-6">
        {loading && <p className="pt-16 text-center text-sm text-muted">Opening chat…</p>}
        {!loading && turns.length === 0 && <EmptyState greeting={greeting} access={access} suggestions={suggestions} period={periodLabel(period, today)} onPick={ask} />}
        {turns.map((t, i) => (
          <TurnView key={t.id} turn={t} periodChange={t.period && (i === 0 ? !samePeriod(t.period, defaultPeriod(today)) : !samePeriod(t.period, turns[i - 1].period)) ? periodLabel(t.period, today) : null} />
        ))}
        <div ref={bottom} />
      </div>
      <Composer value={input} onChange={setInput} onSend={() => ask(input)} onStop={() => abortRef.current?.abort()} busy={busy} autoFocus={!!prefill} tools={<PeriodPicker value={period} onChange={setPeriod} today={today} disabled={busy} />} />
    </div>
  );
}

function TurnView({ turn: t, periodChange }: { turn: Turn; periodChange: string | null }) {
  const [copied, setCopied] = useState(false);
  const how = t.display.find((d): d is Extract<Display, { type: "how" }> => d.type === "how");
  const hasBody = !!(t.answer || t.display.length || t.error || t.stopped || !t.pending);

  async function copy() {
    try {
      await navigator.clipboard.writeText(t.answer);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      /* clipboard not available */
    }
  }

  return (
    <article className="mt-6 animate-fade-up">
      {periodChange && (
        <p className="mb-3 flex items-center justify-center gap-1.5 text-[11.5px] text-muted">
          <IconCalendar size={12} /> Period: {periodChange}
        </p>
      )}
      <div className="flex justify-end">
        <div className="max-w-[85%] rounded-2xl rounded-br-md bg-navy-900 px-4 py-2.5 text-[15px] leading-relaxed whitespace-pre-wrap text-white shadow-card">{t.question}</div>
      </div>
      <div className="mt-3 flex gap-3">
        <div className="mt-0.5 grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-white text-[9.5px] font-bold tracking-wider text-navy-900 ring-1 ring-line" aria-hidden="true">
          BGA
        </div>
        <div className="min-w-0 flex-1">
          <Steps steps={t.steps} status={t.status} pending={!!t.pending} />
          {hasBody && (
            <div className="rounded-2xl rounded-tl-md border border-line bg-white px-4 py-3 shadow-card">
              {t.answer ? <Markdown text={t.answer} /> : !t.pending && !t.error && !t.stopped ? <p className="text-sm text-muted">No answer came back. Please try again.</p> : null}
              {t.display.map((d, k) =>
                d.type === "table" ? (
                  <DataTable key={k} title={d.title} columns={d.columns} rows={d.rows} />
                ) : d.type === "chart" ? (
                  <DataChart key={k} title={d.title} chart={d.chart} x={d.x} y={d.y} rows={d.rows} />
                ) : d.type === "report" ? (
                  <ReportCard key={k} title={d.title} description={d.description} href={d.href} />
                ) : null,
              )}
              {t.stopped && <p className="mt-2 text-sm text-muted">Stopped. If the assistant finished in the background, the full answer is in this chat when you open it again.</p>}
              {t.error && (
                <p role="alert" className="mt-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800">
                  {t.error}
                </p>
              )}
              {how && <HowFooter lines={how.lines} />}
            </div>
          )}
          {t.answer && !t.pending && (
            <div className="mt-1 pl-1">
              <button type="button" onClick={copy} className="flex items-center gap-1 rounded-md px-1.5 py-1 text-[11.5px] text-muted transition hover:bg-white hover:text-ink">
                {copied ? <IconCheck size={13} className="text-emerald-600" /> : <IconCopy size={13} />}
                {copied ? "Copied" : "Copy answer"}
              </button>
            </div>
          )}
        </div>
      </div>
    </article>
  );
}
