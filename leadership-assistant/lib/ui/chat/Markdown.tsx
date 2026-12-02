"use client";

import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";

/** Assistant answers: markdown without raw HTML (react-markdown escapes HTML by default). */
export function Markdown({ text }: { text: string }) {
  return (
    <div className="space-y-2 text-[15px] leading-relaxed">
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        components={{
          ul: (p) => <ul className="list-disc space-y-1 pl-5" {...p} />,
          ol: (p) => <ol className="list-decimal space-y-1 pl-5" {...p} />,
          table: (p) => (
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-sm" {...p} />
            </div>
          ),
          th: (p) => <th className="border-b border-gray-200 px-2 py-1 text-left font-medium text-gray-600" {...p} />,
          td: (p) => <td className="border-b border-gray-100 px-2 py-1" {...p} />,
          a: ({ href, children }) => <span title={href}>{children}</span>,
          code: (p) => <code className="rounded bg-gray-100 px-1 text-[13px]" {...p} />,
        }}
      >
        {text}
      </ReactMarkdown>
    </div>
  );
}
