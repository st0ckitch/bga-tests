"use client";

import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { IconAlert, IconDownload, Spinner } from "../icons";

/**
 * Downloading the open chat as a PDF (DECISIONS.md D63). The button sits in the page's top bar and
 * the chat lives below it, so the chat says through this context which chat can be downloaded.
 */
type Exportable = { chatId: string; busy: boolean } | null;

const ExportContext = createContext<{ chat: Exportable; setChat: (c: Exportable) => void } | null>(null);

export function ChatExportProvider({ children }: { children: ReactNode }) {
  const [chat, setChat] = useState<Exportable>(null);
  return <ExportContext.Provider value={{ chat, setChat }}>{children}</ExportContext.Provider>;
}

/** The chat reports the saved chat that is open (null when none has an answer yet) and whether it is answering. */
export function useExportableChat(chatId: string | null, busy: boolean) {
  const setChat = useContext(ExportContext)?.setChat;
  useEffect(() => {
    setChat?.(chatId ? { chatId, busy } : null);
  }, [setChat, chatId, busy]);
  useEffect(() => () => setChat?.(null), [setChat]);
}

/** The file name the server chose (Content-Disposition), Georgian letters included. */
function filenameOf(res: Response): string {
  const header = res.headers.get("Content-Disposition") ?? "";
  const full = /filename\*=UTF-8''([^;]+)/i.exec(header);
  if (full) {
    try {
      return decodeURIComponent(full[1]);
    } catch {
      /* fall back to the plain name */
    }
  }
  return /filename="([^"]+)"/i.exec(header)?.[1] ?? "bga-chat.pdf";
}

export function ChatPdfButton() {
  const chat = useContext(ExportContext)?.chat ?? null;
  const [working, setWorking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);

  useEffect(() => () => clearTimeout(timer.current), []);
  useEffect(() => setError(null), [chat?.chatId]);

  if (!chat) return null;

  async function download() {
    if (!chat || chat.busy || working) return;
    setWorking(true);
    setError(null);
    clearTimeout(timer.current);
    try {
      const res = await fetch(`/api/chats/${chat.chatId}/pdf`, { cache: "no-store" });
      if (!res.ok) {
        const body = (await res.json().catch(() => null)) as { error?: string } | null;
        throw new Error(res.status === 401 ? "Please sign in again, then try once more." : (body?.error ?? "The PDF could not be made. Please try again."));
      }
      const url = URL.createObjectURL(await res.blob());
      const a = document.createElement("a");
      a.href = url;
      a.download = filenameOf(res);
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 30_000);
    } catch (e) {
      setError(e instanceof Error && e.message !== "Failed to fetch" ? e.message : "The connection was interrupted. Please try again.");
      timer.current = setTimeout(() => setError(null), 8000);
    } finally {
      setWorking(false);
    }
  }

  const label = working ? "Preparing PDF…" : error ? "Try again" : "Download PDF";
  return (
    <div className="relative">
      <button
        type="button"
        onClick={download}
        disabled={chat.busy || working}
        aria-busy={working}
        aria-label={label}
        title={chat.busy ? "Available when the answer is finished" : "Download this chat as a PDF to share with colleagues"}
        className="flex h-8 items-center gap-1.5 rounded-md border border-line bg-white px-2.5 text-xs text-muted transition hover:border-navy-300 hover:text-ink disabled:cursor-not-allowed disabled:opacity-60 disabled:hover:border-line disabled:hover:text-muted"
      >
        {working ? <Spinner size={13} /> : error ? <IconAlert size={13} className="text-red-600" /> : <IconDownload size={13} />}
        <span className="hidden sm:inline">{label}</span>
        <span className="sm:hidden">PDF</span>
      </button>
      {error && (
        <p role="alert" className="absolute right-0 z-30 mt-1.5 w-[260px] animate-fade-up rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-800 shadow-pop">
          {error}
        </p>
      )}
    </div>
  );
}
