/**
 * The shared frame of fixed-layout reports (DECISIONS.md D64): the page header and footer, the
 * title block, headline tiles, section headings and notes. Reports use the chat export's fonts,
 * colours and tables (lib/pdf), so every PDF from the app looks like one family.
 */
import type { Content, ContentStack, ContentText, ContentUnorderedList, CustomTableLayout, TableCell, TDocumentDefinitions } from "pdfmake/interfaces";
import { BASE_FONT } from "@/lib/pdf/fonts";
import { COLOR, CONTENT_WIDTH, inline, PAGE, para } from "@/lib/pdf/text";
import { SCHOOL_TZ } from "@/lib/ui/format";

export type Tone = "good" | "warn" | "bad" | "neutral";

export interface ReportTile {
  label: string;
  /** Null when there is nothing to show; the note says why. */
  value: string | null;
  note: string;
  tone?: Tone;
}

export interface ReportFrame {
  /** Small capitals above the title: "STUDENT BRIEF". */
  kind: string;
  title: string;
  /** One line under the title: year group and tutor group, or whose classes the report covers. */
  subtitle?: string;
  /** Label and value lines under the title (period, prepared by, data as of). */
  meta: [string, string][];
  content: Content[];
}

const TONE: Record<Tone, string> = { good: "#059669", warn: "#d97706", bad: "#dc2626", neutral: COLOR.navy700 };

export const dateTime = (d: Date) => new Intl.DateTimeFormat("en-GB", { timeZone: SCHOOL_TZ, day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" }).format(d);
export const count = (n: number) => n.toLocaleString("en-GB");
export const plural = (n: number, one: string, many = `${one}s`) => `${count(n)} ${n === 1 ? one : many}`;
export const pct = (v: number | null | undefined) => (v === null || v === undefined ? null : `${v.toFixed(1)}%`);

/** A node with an id, for the keep-with-next rule in reportDocument(). */
export function keyed<T extends object>(node: T, id: string): T {
  return Object.assign(node, { id });
}

export const rule = (color: string = COLOR.line, width = 0.6, margin: [number, number, number, number] = [0, 0, 0, 0]): Content => ({
  canvas: [{ type: "line", x1: 0, y1: 0, x2: CONTENT_WIDTH, y2: 0, lineWidth: width, lineColor: color }],
  margin,
});

const META: CustomTableLayout = {
  hLineWidth: () => 0,
  vLineWidth: () => 0,
  paddingLeft: (i) => (i === 0 ? 0 : 10),
  paddingRight: () => 0,
  paddingTop: () => 1.5,
  paddingBottom: () => 1.5,
};

const TILES: CustomTableLayout = {
  hLineWidth: () => 0,
  vLineWidth: (i, node) => (i === 0 || i === node.table.widths?.length ? 0 : 4),
  vLineColor: () => "#ffffff",
  fillColor: () => COLOR.navy50,
  paddingLeft: () => 9,
  paddingRight: () => 9,
  paddingTop: () => 7,
  paddingBottom: () => 7,
};

/** A row of headline numbers, each with a label above and a line of context below. */
export function tiles(items: ReportTile[]): Content {
  const cellOf = (t: ReportTile): TableCell => ({
    stack: [
      { text: inline(t.label), fontSize: 7.5, color: COLOR.muted, margin: [0, 0, 0, 3] },
      t.value !== null
        ? { text: inline(t.value, { bold: true }), fontSize: 17, lineHeight: 1, color: TONE[t.tone ?? "neutral"], margin: [0, 0, 0, 3] }
        : { text: inline("No data"), fontSize: 10, color: COLOR.muted, margin: [0, 3, 0, 5] },
      { text: inline(t.note), fontSize: 7, color: COLOR.muted, lineHeight: 1.15 },
    ],
  });
  return { table: { widths: items.map(() => "*"), body: [items.map(cellOf)] }, layout: TILES, margin: [0, 0, 0, 4] };
}

/**
 * A section heading with a grey note beside it. It stays on the page of what follows it: give the
 * next node the id `${id}:next` (see follow()).
 */
export function heading(id: string, title: string, note = ""): ContentText {
  return keyed<ContentText>(
    { text: [...inline(title, { bold: true, color: COLOR.ink }), ...(note ? inline(`   ${note}`, { color: COLOR.muted, fontSize: 7.5 }) : [])], fontSize: 10, margin: [0, 12, 0, 5], headlineLevel: 2 },
    id,
  );
}

/** Marks the node that must start on the same page as heading(id). */
export function follow<T extends object>(id: string, node: T): T {
  return keyed(node, `${id}:next`);
}

/** A grey line where a section has nothing to show. */
export const quiet = (text: string): ContentText => para(text, { fontSize: 8.5, color: COLOR.muted });

/** Small print under a table: what was left out, or how to read it. */
export const small = (text: string): ContentText => para(text, { fontSize: 7.5, color: COLOR.muted, margin: [0, 3, 0, 0] });

/** A boxed note the reader must not miss (for example, registers that are mostly missing). */
export function callout(text: string): Content {
  return {
    table: { widths: ["*"], body: [[{ text: inline(text), fontSize: 8, color: "#7c2d12" }]] },
    layout: {
      hLineWidth: () => 0,
      vLineWidth: (i) => (i === 0 ? 2.5 : 0),
      vLineColor: () => "#f59e0b",
      fillColor: () => "#fffbeb",
      paddingLeft: () => 9,
      paddingRight: () => 9,
      paddingTop: () => 6,
      paddingBottom: () => 6,
    },
    margin: [0, 8, 0, 0],
  };
}

/** A bulleted list of short lines. */
export function bullets(lines: string[]): ContentUnorderedList {
  return { ul: lines.map((l) => ({ text: inline(l) })), fontSize: 8.5, markerColor: COLOR.muted };
}

/** The whole document: title block, content, and the app's header and footer on every page. */
export function reportDocument(frame: ReportFrame): TDocumentDefinitions {
  const row = (label: string, value: string): TableCell[] => [{ text: inline(label), color: COLOR.muted }, { text: inline(value) }];
  const top: Content[] = [
    {
      columns: [
        { text: inline(`BGA LEADERSHIP ASSISTANT  ·  ${frame.kind.toUpperCase()}`, { bold: true }), color: COLOR.navy700, characterSpacing: 1.2, fontSize: 8 },
        { text: inline("British Georgian Academy"), alignment: "right", color: COLOR.muted, fontSize: 8, width: "auto" },
      ],
      columnGap: 12,
    },
    rule(COLOR.navy900, 1, [0, 6, 0, 12]),
    { text: inline(frame.title, { bold: true }), fontSize: 17, lineHeight: 1.15, margin: [0, 0, 0, frame.subtitle ? 2 : 8] },
    ...(frame.subtitle ? [para(frame.subtitle, { fontSize: 10, color: COLOR.label, margin: [0, 0, 0, 8] })] : []),
    { table: { widths: ["auto", "*"], body: frame.meta.map(([l, v]) => row(l, v)) }, layout: META, fontSize: 8.5 },
    rule(COLOR.line, 0.6, [0, 10, 0, 12]),
  ];
  const stack: ContentStack = { stack: top };
  return {
    pageSize: "A4",
    pageMargins: PAGE.margins,
    info: { title: `${frame.title}: ${frame.kind}`, author: "BGA Leadership Assistant", subject: frame.kind, creator: "BGA Leadership Assistant", producer: "BGA Leadership Assistant" },
    defaultStyle: { font: BASE_FONT, fontSize: 9, lineHeight: 1.25, color: COLOR.ink },
    header: (page) =>
      page === 1
        ? null
        : {
            columns: [
              { text: inline("BGA Leadership Assistant", { bold: true }), color: COLOR.navy700, width: "auto" },
              { text: inline(`${frame.kind}: ${frame.title.length > 70 ? `${frame.title.slice(0, 69)}…` : frame.title}`), alignment: "right", color: COLOR.muted },
            ],
            columnGap: 12,
            fontSize: 7.5,
            margin: [PAGE.margins[0], 30, PAGE.margins[2], 0],
          },
    footer: (page, pages) => ({
      columns: [
        { text: inline("Confidential: BGA school data. Share only with staff who need it."), color: COLOR.muted },
        { text: inline(`Page ${page} of ${pages}`), alignment: "right", color: COLOR.muted, width: "auto" },
      ],
      columnGap: 12,
      fontSize: 7.5,
      margin: [PAGE.margins[0], 26, PAGE.margins[2], 0],
    }),
    // A heading is never left alone at the bottom of a page.
    pageBreakBefore: (node, nodes) => !!node.headlineLevel && !!node.id && !nodes.getFollowingNodesOnPage().some((n) => n.id === `${node.id}:next`),
    content: [stack, ...frame.content],
  };
}
