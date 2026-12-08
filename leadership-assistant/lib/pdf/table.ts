/**
 * Data tables in a PDF export (DECISIONS.md D63): the result tables under answers, a chart's
 * values and markdown tables inside answers all use this grid, styled like the app's tables.
 */
import type { CustomTableLayout, ContentTable, ContentText, TableCell } from "pdfmake/interfaces";
import { cell, header } from "@/lib/ui/chat/format";
import { measure } from "./fonts";
import { breakable, COLOR, CONTENT_WIDTH, inline } from "./text";

export type Align = "left" | "right" | "center";

/** Rows above this are left out of a PDF table, with a note (a result table can hold thousands). */
export const MAX_PDF_ROWS = 500;

const PAD_X = 5;
/** A row taller than this (in points, about half a page) may break across pages. */
const MAX_WHOLE_ROW = 330;
/** Bold header text is a little wider than the regular text measure() assumes. */
const HEADER_WEIGHT = 1.07;

const LAYOUT: CustomTableLayout = {
  hLineWidth: (i, node) => (i === 0 || i === 1 || i === node.table.body.length ? 0.6 : 0.4),
  vLineWidth: () => 0,
  hLineColor: (i) => (i === 1 ? COLOR.navy200 : COLOR.line),
  fillColor: (row) => (row === 0 ? COLOR.surface : row % 2 === 0 ? "#fafbfc" : null),
  paddingLeft: () => PAD_X,
  paddingRight: () => PAD_X,
  paddingTop: () => 2.5,
  paddingBottom: () => 2.5,
};

/** Smaller text for tables with many columns, so that most fit across an A4 page. */
export function gridFontSize(columns: number): number {
  return columns <= 4 ? 8.5 : columns <= 6 ? 8 : columns <= 8 ? 7.5 : columns <= 10 ? 7 : 6.5;
}

/** Text widths for one column: the longest cell, and the longest word (the narrowest it can go). */
function columnNeeds(texts: string[], fontSize: number, headerText: string): { natural: number; least: number } {
  let natural = measure(headerText, fontSize) * HEADER_WEIGHT;
  const words = (t: string) => breakable(t).split(/[\s\u200B]+/);
  let least = Math.max(0, ...words(headerText).map((w) => measure(w, fontSize) * HEADER_WEIGHT));
  for (const t of texts) {
    natural = Math.max(natural, measure(t, fontSize));
    for (const w of words(t)) least = Math.max(least, measure(w, fontSize));
  }
  // A little room for kerning and rounding: measure() is an estimate.
  return { natural: natural * 1.02 + 1, least: Math.min(least, natural) * 1.02 + 1 };
}

/**
 * Column widths that fill the page. Short columns (names, dates, numbers) get all the width they
 * need; the long ones (comments, subjects) share what is left equally and wrap, never narrower than
 * their longest word. When everything fits, the spare width is spread across all columns.
 */
export function columnWidths(needs: { natural: number; least: number }[], available: number): number[] {
  const widths = needs.map(() => 0);
  let left = available - needs.length * 2 * PAD_X;
  let open = needs.map((_, i) => i);
  while (open.length) {
    const share = left / open.length;
    const fits = open.filter((i) => needs[i].natural <= share);
    if (!fits.length) break;
    for (const i of fits) {
      widths[i] = needs[i].natural;
      left -= needs[i].natural;
    }
    open = open.filter((i) => !fits.includes(i));
  }
  if (!open.length) return widths.map((w) => w + Math.max(0, left) / needs.length);
  while (open.length) {
    const share = left / open.length;
    const tight = open.filter((i) => needs[i].least > share);
    if (!tight.length) {
      for (const i of open) widths[i] = share;
      break;
    }
    for (const i of tight) {
      widths[i] = needs[i].least;
      left -= needs[i].least;
    }
    open = open.filter((i) => !tight.includes(i));
  }
  return widths;
}

/** A grid of header and body cells across the content width, header repeated on each page. */
export function grid(head: ContentText[][], body: ContentText[][][], align: (Align | null | undefined)[], plain: string[][], available = CONTENT_WIDTH): ContentTable {
  const columns = head.length;
  const fontSize = gridFontSize(columns);
  const needs = [...Array(columns).keys()].map((c) =>
    columnNeeds(
      plain.slice(1).map((r) => r[c] ?? ""),
      fontSize,
      plain[0][c] ?? "",
    ),
  );
  const widths = columnWidths(needs, available);
  // The widest column takes what rounding leaves, so the table always fits.
  const stretch = widths.indexOf(Math.max(...widths));
  // Rows stay whole on a page, except a row too tall to fit on one (a long note), which must break.
  const lineHeight = fontSize * 1.25;
  const tallest = Math.max(0, ...plain.slice(1).map((r) => Math.max(0, ...r.map((t, c) => Math.ceil(measure(t, fontSize) / Math.max(widths[c], 1)) * lineHeight))));
  const keepRows = tallest < MAX_WHOLE_ROW;
  const cellOf = (text: ContentText[], col: number, extra: Partial<ContentText> = {}): TableCell => ({ text: text.length ? text : "", alignment: align[col] ?? "left", ...extra });
  return {
    table: {
      headerRows: 1,
      dontBreakRows: keepRows,
      ...(keepRows ? { keepWithHeaderRows: 1 } : {}),
      widths: widths.map((w, c) => (c === stretch ? "*" : Math.floor(w * 10) / 10)),
      body: [head.map((h, c) => cellOf(h, c, { bold: true, color: COLOR.muted })), ...body.map((r) => r.map((t, c) => cellOf(t, c)))],
    },
    layout: LAYOUT,
    fontSize,
  };
}

/** A result table: its columns, formatted as in the app (header() and cell()), numbers on the right. */
export function dataGrid(columns: string[], rows: Record<string, unknown>[]): ContentTable {
  const numeric = columns.map((c) => rows.some((r) => typeof r[c] === "number"));
  const plain = [columns.map(header), ...rows.map((r) => columns.map((c) => cell(r[c])))];
  return grid(
    plain[0].map((h) => inline(h)),
    plain.slice(1).map((r) => r.map((v) => inline(v))),
    numeric.map((n) => (n ? "right" : "left")),
    plain,
  );
}
