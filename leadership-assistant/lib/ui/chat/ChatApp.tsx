"use client";

import { useEffect, useRef, useState } from "react";
import { DataChart } from "./DataChart";
import { DataTable } from "./DataTable";
import { Markdown } from "./Markdown";

type Display =
  | { type: "table"; title: string; columns: string[]; rows: Record<string, unknown>[] }
  | { type: "chart"; title: string; chart: "line" | "bar"; x: string; y: string[]; rows: Record<string, unknown>[] }
  | { type: "how"; lines: string[] };

interface Turn {
  question: string;
  answer: string;
  display: Display[];
  status?: string;
  error?: string;
  pending?: boolean;
}

interface ChatSummary {
  id: string;
  title: string;
  updatedAt: string;
}

export function ChatApp({ suggestions, greeting }: { suggestions: string[]; greeting: string }) {
  const [turns, setTurns] = useState<Turn[]>([]);
  const [chatId, setChatId] = useState<string | null>(null);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [history, setHistory] = useState<ChatSummary[] | null>(null);
  const bottom = useRef<HTMLDivElement>(null);

  useEffect(() => {
    bottom.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [turns]);

  const update = (fn: (t: Turn) => Turn) => setTurns((ts) => [...ts.slice(0, -1), fn(ts[ts.length - 1])]);

  async function ask(question: string) {
    const q = question.trim();
    if (!q || busy) return;
    setInput("");
    setBusy(true);
    setTurns((ts) => [...ts, { question: q, answer: "", display: [], pending: true, status: "Thinking" }]);
    try {
      const res = await fetch("/api/chat", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ question: q, chatId }) });
      if (!res.ok || !res.body) {
        const err = await res.json().catch(() => ({ error: "Something went wrong." }));
        update((t) => ({ ...t, pending: false, error: err.error ?? "Something went wrong." }));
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
          if (e.type === "meta") setChatId(e.chatId);
          else if (e.type === "status") update((t) => ({ ...t, status: e.text }));
          else if (e.type === "text") update((t) => ({ ...t, answer: t.answer + e.delta, status: undefined }));
          else if (e.type === "display") update((t) => ({ ...t, display: [...t.display, e.item] }));
          else if (e.type === "how") update((t) => ({ ...t, display: [...t.display, { type: "how", lines: e.lines }] }));
          else if (e.type === "error") update((t) => ({ ...t, error: e.message, pending: false, status: undefined }));
          else if (e.type === "done") update((t) => ({ ...t, pending: false, status: undefined }));
        }
      }
    } catch {
      update((t) => ({ ...t, error: "The connection was interrupted. Please try again." }));
    } finally {
      update((t) => ({ ...t, pending: false, status: undefined }));
      setBusy(false);
    }
  }

  async function openHistory() {
    const res = await fetch("/api/chats");
    setHistory(res.ok ? await res.json() : []);
  }

  async function openChat(id: string) {
    const res = await fetch(`/api/chats/${id}`);
    if (!res.ok) return;
    const data = (await res.json()) as { turns: { question: string; answer: string; display: Display[] }[] };
    setChatId(id);
    setTurns(data.turns.map((t) => ({ question: t.question, answer: t.answer, display: t.display })));
    setHistory(null);
  }

  function newChat() {
    setChatId(null);
    setTurns([]);
    setHistory(null);
  }

  return (
    <div className="mx-auto flex min-h-[calc(100dvh-60px)] max-w-3xl flex-col px-4">
      <div className="flex items-center justify-end gap-2 pt-3 text-sm">
        <button type="button" onClick={openHistory} className="rounded-md px-2 py-1 text-gray-600 hover:bg-gray-100">
          History
        </button>
        <button type="button" onClick={newChat} className="rounded-md border border-gray-300 px-2 py-1 text-gray-700 hover:bg-gray-50">
          New chat
        </button>
      </div>

      {history && (
        <div className="mt-2 rounded-lg border border-gray-200 bg-white p-2 text-sm shadow-sm">
          <div className="flex items-center justify-between px-1 pb-1">
            <span className="font-medium">Your recent chats</span>
            <button type="button" className="text-gray-500" onClick={() => setHistory(null)}>
              Close
            </button>
          </div>
          {history.length === 0 && <p className="px-1 py-2 text-gray-500">No chats yet.</p>}
          <ul>
            {history.map((c) => (
              <li key={c.id}>
                <button type="button" onClick={() => openChat(c.id)} className="w-full truncate rounded px-1 py-1.5 text-left hover:bg-gray-50">
                  {c.title}
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}

      <div className="flex-1 pb-4">
        {turns.length === 0 && (
          <div className="pt-8">
            <h1 className="text-xl font-semibold">{greeting}</h1>
            <p className="mt-1 text-sm text-gray-600">Ask about attendance, marks, behaviour, timetables or cover, in English or Georgian.</p>
            <div className="mt-5 flex flex-wrap gap-2">
              {suggestions.map((s) => (
                <button key={s} type="button" onClick={() => ask(s)} className="rounded-full border border-gray-300 bg-white px-3 py-1.5 text-left text-sm text-gray-800 hover:border-[var(--bga-navy)]">
                  {s}
                </button>
              ))}
            </div>
          </div>
        )}

        {turns.map((t, i) => (
          <div key={i} className="mt-6">
            <div className="ml-auto w-fit max-w-[85%] rounded-2xl rounded-br-sm bg-[var(--bga-navy)] px-4 py-2 text-[15px] text-white">{t.question}</div>
            <div className="mt-3">
              {t.answer && <Markdown text={t.answer} />}
              {t.status && t.pending && <p className="animate-pulse text-sm text-gray-500">{t.status}…</p>}
              {t.display.map((d, k) =>
                d.type === "table" ? (
                  <DataTable key={k} title={d.title} columns={d.columns} rows={d.rows} />
                ) : d.type === "chart" ? (
                  <DataChart key={k} title={d.title} chart={d.chart} x={d.x} y={d.y} rows={d.rows} />
                ) : (
                  <details key={k} className="mt-3 text-xs text-gray-500">
                    <summary className="cursor-pointer select-none">How I got this</summary>
                    <ul className="mt-1 space-y-0.5 pl-3">
                      {d.lines.map((l, j) => (
                        <li key={j}>{l}</li>
                      ))}
                    </ul>
                  </details>
                ),
              )}
              {t.error && <p className="mt-2 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800">{t.error}</p>}
            </div>
          </div>
        ))}
        <div ref={bottom} />
      </div>

      <form
        className="sticky bottom-0 -mx-4 border-t border-gray-200 bg-[#f6f7f9] px-4 py-3"
        onSubmit={(e) => {
          e.preventDefault();
          ask(input);
        }}
      >
        <div className="flex items-end gap-2">
          <textarea
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                ask(input);
              }
            }}
            rows={1}
            maxLength={2000}
            placeholder="Ask a question…"
            className="max-h-40 min-h-[44px] flex-1 resize-none rounded-xl border border-gray-300 bg-white px-3 py-2.5 text-[15px] outline-none focus:border-[var(--bga-navy)]"
          />
          <button type="submit" disabled={busy || !input.trim()} className="h-[44px] rounded-xl bg-[var(--bga-navy)] px-4 text-sm font-medium text-white disabled:opacity-40">
            Ask
          </button>
        </div>
      </form>
    </div>
  );
}
