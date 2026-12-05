"use client";

import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";

/** Assistant answers: markdown without raw HTML (react-markdown escapes HTML by default). */
export function Markdown({ text }: { text: string }) {
  return (
    <div className="space-y-2.5 text-[15px] leading-relaxed text-ink">
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        components={{
          h1: ({ node: _n, ...p }) => <h3 className="text-base font-semibold" {...p} />,
          h2: ({ node: _n, ...p }) => <h3 className="text-base font-semibold" {...p} />,
          h3: ({ node: _n, ...p }) => <h4 className="text-[15px] font-semibold" {...p} />,
          ul: ({ node: _n, ...p }) => <ul className="list-disc space-y-1 pl-5 marker:text-muted" {...p} />,
          ol: ({ node: _n, ...p }) => <ol className="list-decimal space-y-1 pl-5 marker:text-muted" {...p} />,
          table: ({ node: _n, ...p }) => (
            <div className="overflow-x-auto rounded-lg border border-line">
              <table className="w-full border-collapse text-[13px]" {...p} />
            </div>
          ),
          thead: ({ node: _n, ...p }) => <thead className="bg-surface text-muted" {...p} />,
          th: ({ node: _n, ...p }) => <th className="px-3 py-1.5 text-left font-medium whitespace-nowrap" {...p} />,
          td: ({ node: _n, ...p }) => <td className="border-t border-line px-3 py-1.5 align-top" {...p} />,
          a: ({ href, children }) => <span title={href}>{children}</span>,
          code: ({ node: _n, ...p }) => <code className="rounded bg-navy-50 px-1 py-0.5 text-[13px] text-navy-800" {...p} />,
          blockquote: ({ node: _n, ...p }) => <blockquote className="border-l-2 border-navy-200 pl-3 text-muted" {...p} />,
          strong: ({ node: _n, ...p }) => <strong className="font-semibold text-ink" {...p} />,
          hr: () => <hr className="border-line" />,
        }}
      >
        {text}
      </ReactMarkdown>
    </div>
  );
}
