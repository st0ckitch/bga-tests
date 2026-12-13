"use client";

import { useState } from "react";
import { downloadFile } from "../download";
import { IconAlert, IconDownload, IconFile, Spinner } from "../icons";

/**
 * A PDF report offered in an answer or on the Reports page (DECISIONS.md D64): what it is, what it
 * covers, and a button that makes the file on the server and downloads it. Only same-origin report
 * links are accepted, since the link comes from a saved chat.
 */
export function ReportCard({ title, description, href }: { title: string; description: string; href: string }) {
  const [working, setWorking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const safe = href.startsWith("/api/reports/pdf?");

  async function download() {
    if (working || !safe) return;
    setWorking(true);
    setError(null);
    try {
      await downloadFile(href, "bga-report.pdf");
    } catch (e) {
      setError(e instanceof Error ? e.message : "The PDF could not be made. Please try again.");
    } finally {
      setWorking(false);
    }
  }

  return (
    <div className="mt-3 rounded-xl border border-line bg-navy-50/60 p-3">
      <div className="flex flex-wrap items-center gap-3">
        <div className="grid h-10 w-10 shrink-0 place-items-center rounded-lg bg-white text-navy-700 ring-1 ring-line" aria-hidden="true">
          <IconFile size={18} />
        </div>
        <div className="min-w-0 flex-1 basis-48">
          <p className="truncate text-[13.5px] font-semibold text-ink">{title}</p>
          <p className="text-xs leading-snug text-muted">{description}</p>
        </div>
        <button
          type="button"
          onClick={download}
          disabled={working || !safe}
          aria-busy={working}
          className="flex h-9 shrink-0 items-center gap-1.5 rounded-lg bg-navy-900 px-3 text-[13px] font-medium text-white transition hover:bg-navy-800 disabled:cursor-not-allowed disabled:opacity-60"
        >
          {working ? <Spinner size={14} /> : <IconDownload size={14} />}
          {working ? "Preparing PDF…" : "Download PDF"}
        </button>
      </div>
      {error && (
        <p role="alert" className="mt-2 flex items-start gap-1.5 rounded-lg border border-red-200 bg-red-50 px-2.5 py-1.5 text-xs text-red-800">
          <IconAlert size={13} className="mt-0.5 shrink-0" /> {error}
        </p>
      )}
      <p className="mt-2 text-[11px] leading-snug text-muted">A4 PDF, made from the latest copy of Bromcom when you download it, with what you may see. Downloads are recorded.</p>
    </div>
  );
}
