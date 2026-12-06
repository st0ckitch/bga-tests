"use client";

import { useEffect, useRef, type ReactNode } from "react";
import { IconSend, IconStop } from "../icons";

const MAX = 2000;

/** The question box: grows with the text, Enter sends, Shift+Enter breaks the line, Stop while busy. `tools` sits bottom-left (the period picker). */
export function Composer({ value, onChange, onSend, onStop, busy, autoFocus, tools }: { value: string; onChange: (v: string) => void; onSend: () => void; onStop: () => void; busy: boolean; autoFocus?: boolean; tools?: ReactNode }) {
  const ref = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = "0px";
    el.style.height = `${Math.min(el.scrollHeight, 200)}px`;
  }, [value]);

  useEffect(() => {
    if (autoFocus) ref.current?.focus();
  }, [autoFocus]);

  return (
    <div className="sticky bottom-0 -mx-4 bg-linear-to-t from-surface via-surface/95 to-transparent px-4 pt-5 pb-3 sm:-mx-6 sm:px-6">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          onSend();
        }}
        className="rounded-2xl border border-line bg-white shadow-pop transition focus-within:border-navy-400"
      >
        <textarea
          ref={ref}
          rows={1}
          value={value}
          maxLength={MAX}
          onChange={(e) => onChange(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault();
              onSend();
            }
          }}
          placeholder="Ask about attendance, marks, behaviour, timetables or cover…"
          aria-label="Your question"
          className="block max-h-[200px] w-full resize-none bg-transparent px-4 pt-3.5 pb-1 text-[15px] leading-6 text-ink outline-none placeholder:text-muted/70"
        />
        <div className="flex items-center justify-between gap-3 px-3 pb-2.5">
          <div className="flex min-w-0 items-center gap-3">
            {tools}
            <p className="hidden text-[11px] text-muted md:block">
              <kbd>Enter</kbd> to send, <kbd>Shift</kbd> + <kbd>Enter</kbd> for a new line
            </p>
          </div>
          <div className="ml-auto flex items-center gap-2">
            {value.length > MAX - 500 && (
              <span className="text-[11px] tabular-nums text-muted">
                {value.length}/{MAX}
              </span>
            )}
            {busy ? (
              <button type="button" onClick={onStop} className="flex h-9 items-center gap-1.5 rounded-xl border border-line px-3 text-[13px] font-medium text-ink transition hover:bg-surface">
                <IconStop size={14} /> Stop
              </button>
            ) : (
              <button
                type="submit"
                disabled={!value.trim()}
                aria-label="Send"
                className="grid h-9 w-9 place-items-center rounded-xl bg-navy-900 text-white transition hover:bg-navy-800 disabled:cursor-not-allowed disabled:opacity-35"
              >
                <IconSend size={16} />
              </button>
            )}
          </div>
        </div>
      </form>
      <p className="mt-2 text-center text-[11px] text-muted">Answers come from the app&apos;s copy of Bromcom and say when it was taken. Check important figures in Bromcom.</p>
    </div>
  );
}
