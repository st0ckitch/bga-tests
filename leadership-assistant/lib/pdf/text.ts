/**
 * Page size, colours and text helpers for PDF exports (DECISIONS.md D63). The colours are the
 * app's own tokens (app/globals.css), so a printed chat looks like the chat on screen.
 */
import type { ContentText, Style } from "pdfmake/interfaces";
import { fontRuns } from "./fonts";

export const COLOR = {
  ink: "#0f172a",
  muted: "#64748b",
  line: "#e3e8ef",
  surface: "#f3f5f8",
  navy50: "#f2f5fa",
  navy100: "#e3e9f3",
  navy200: "#c5d1e6",
  navy700: "#253d68",
  navy800: "#1b3157",
  navy900: "#12284c",
  /** Chart ink, as in the app's chart (lib/ui/chat/DataChart.tsx). */
  axis: "#666666",
  baseline: "#c2c2c2",
  grid: "#e7e7e7",
  label: "#475569",
} as const;

/** A4 in points, and the page margins (left, top, right, bottom). */
export const PAGE = { width: 595.28, height: 841.89, margins: [48, 64, 48, 60] as [number, number, number, number] };
export const CONTENT_WIDTH = PAGE.width - PAGE.margins[0] - PAGE.margins[2];

export type InlineStyle = Pick<Style, "bold" | "italics" | "decoration" | "background" | "color" | "fontSize">;

/**
 * Very long words (a pasted link, an id) with invisible break points every 20 characters, so they
 * wrap inside a table cell or the question box instead of running off the page. Noto Sans and
 * DejaVu Sans draw the zero-width space as nothing.
 */
export function breakable(value: string): string {
  return value.replace(/\S{31,}/gu, (word) => (word.match(/.{1,20}/gu) ?? [word]).join("\u200B"));
}

/** Text as inline pieces, each in a font that has its characters (lib/pdf/fonts.ts). */
export function inline(value: string, style: InlineStyle = {}): ContentText[] {
  return fontRuns(breakable(value)).map((r) => ({ text: r.text, font: r.font, ...style }));
}

/** A paragraph of plain text with paragraph-level style (size, colour, margin). */
export function para(value: string, style: Omit<ContentText, "text"> = {}): ContentText {
  return { ...style, text: inline(value) };
}
