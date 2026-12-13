/**
 * A chat as a PDF to share (DECISIONS.md D63): every question with its answer, the result tables
 * and charts under it and the "Data as of" line, on A4 with the school's name, the chat's period
 * and a confidentiality line on each page. Built on the server with pdfmake from the saved chat,
 * with the fonts in assets/fonts; it never fetches anything from the network or the disk.
 */
import pdfmake from "pdfmake";
import type { Content, ContentStack, ContentText, CustomTableLayout, TableCell, TDocumentDefinitions } from "pdfmake/interfaces";
import { describeDays, samePeriod, schoolYearLabel, type Period } from "@/lib/ai/period";
import { normalizeName } from "@/lib/data/translit";
import { SCHOOL_TZ } from "@/lib/ui/format";
import { chartLegend, chartSvg } from "./chart";
import { BASE_FONT, pdfFonts } from "./fonts";
import { markdownToPdf } from "./markdown";
import { dataGrid, MAX_PDF_ROWS } from "./table";
import { COLOR, CONTENT_WIDTH, inline, PAGE, para } from "./text";

export interface PdfTurn {
  question: string;
  answer: string;
  /** chat_turns.display as stored: tables, charts and the "how" lines. */
  display: unknown[];
  period: Period | null;
  createdAt: Date;
}

export interface ChatPdfInput {
  title: string;
  /** The chat's period now; each turn also has the period it was asked in. */
  period: Period | null;
  turns: PdfTurn[];
  exportedBy: { name: string | null; email: string };
  now: Date;
}

type Table = { type: "table"; title: string; columns: string[]; rows: Record<string, unknown>[] };
type Chart = { type: "chart"; title: string; chart: "line" | "bar"; x: string; y: string[]; rows: Record<string, unknown>[] };
type How = { type: "how"; lines: string[] };

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const strings = (v: unknown): v is string[] => Array.isArray(v) && v.every((s) => typeof s === "string");
const rowsOf = (v: unknown): v is Record<string, unknown>[] => Array.isArray(v) && v.every(isObj);

function isTable(d: unknown): d is Table {
  return isObj(d) && d.type === "table" && typeof d.title === "string" && strings(d.columns) && rowsOf(d.rows);
}
function isChart(d: unknown): d is Chart {
  return isObj(d) && d.type === "chart" && typeof d.title === "string" && (d.chart === "line" || d.chart === "bar") && typeof d.x === "string" && strings(d.y) && rowsOf(d.rows);
}
function isHow(d: unknown): d is How {
  return isObj(d) && d.type === "how" && strings(d.lines);
}

const AS_OF = "Data as of:";
const CHART_HEIGHT = 190;
/** A chart's values are listed under it up to this many points; longer series are left to the chart. */
const MAX_VALUE_ROWS = 40;

const dateTime = (d: Date) => new Intl.DateTimeFormat("en-GB", { timeZone: SCHOOL_TZ, day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" }).format(d);
const dateOnly = (d: Date) => new Intl.DateTimeFormat("en-GB", { timeZone: SCHOOL_TZ, day: "numeric", month: "short", year: "numeric" }).format(d);
const plural = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString("en-GB")} ${n === 1 ? one : many}`;

/** A period with its dates, for a reader who did not see the chat: "School year 2026/27 (1 Sep 2026 to 31 Aug 2027)". */
export function periodText(p: Period): string {
  const days = describeDays(p.from, p.to);
  if (p.kind === "year") return `School year ${schoolYearLabel(Number(p.from.slice(0, 4)))} (${days})`;
  if (p.kind === "week") return `Week of ${days}`;
  return days;
}

/**
 * "bga-chat-attendance-in-year-9-2026-12-08.pdf": the title in plain Latin letters (Georgian
 * transliterated, as in name search) and the date. ASCII only, because some browsers, systems and
 * mail programs turn other characters in a file name into "download" or into junk.
 */
export function pdfFilename(title: string, now: Date): string {
  const day = new Intl.DateTimeFormat("en-CA", { timeZone: SCHOOL_TZ, year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
  const slug = normalizeName(title)
    .replace(/[\s-]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60)
    .replace(/-+$/, "");
  return `bga-chat-${slug ? `${slug}-` : ""}${day}.pdf`;
}

const QUESTION: CustomTableLayout = {
  hLineWidth: () => 0,
  vLineWidth: (i) => (i === 0 ? 2.5 : 0),
  vLineColor: () => COLOR.navy700,
  fillColor: () => COLOR.navy50,
  paddingLeft: () => 10,
  paddingRight: () => 10,
  paddingTop: () => 7,
  paddingBottom: () => 8,
};

const META: CustomTableLayout = {
  hLineWidth: () => 0,
  vLineWidth: () => 0,
  paddingLeft: (i) => (i === 0 ? 0 : 10),
  paddingRight: () => 0,
  paddingTop: () => 1.5,
  paddingBottom: () => 1.5,
};

/**
 * A node with an id. pdfmake keeps the id of any node for the page-break check below; its types
 * only allow one on some nodes.
 */
function keyed<T extends object>(node: T, id: string): T {
  return Object.assign(node, { id });
}

const rule = (color: string = COLOR.line, width = 0.6, margin: [number, number, number, number] = [0, 0, 0, 0]): Content => ({
  canvas: [{ type: "line", x1: 0, y1: 0, x2: CONTENT_WIDTH, y2: 0, lineWidth: width, lineColor: color }],
  margin,
});

/** A small grey caption above a table or chart, kept on the page of what follows it (id + ":next"). */
function caption(id: string, title: string, note: string): ContentText {
  return keyed<ContentText>({ text: [...inline(title, { bold: true, color: COLOR.ink }), ...inline(`   ${note}`, { color: COLOR.muted, fontSize: 7.5 })], fontSize: 9, margin: [0, 8, 0, 4], headlineLevel: 2 }, id);
}

function tableBlock(t: Table, id: string): Content[] {
  const shown = t.rows.slice(0, MAX_PDF_ROWS);
  const out: Content[] = [caption(id, t.title, plural(t.rows.length, "row")), keyed(dataGrid(t.columns, shown), `${id}:next`)];
  if (t.rows.length > shown.length) out.push(para(`Showing the first ${plural(shown.length, "row")} of ${t.rows.length.toLocaleString("en-GB")}. The full table is in the chat in the app.`, { fontSize: 7.5, color: COLOR.muted, margin: [0, 3, 0, 0] }));
  return out;
}

function chartBlock(c: Chart, id: string): Content[] {
  const svg = chartSvg(c, CONTENT_WIDTH, CHART_HEIGHT);
  const legend = chartLegend(c);
  const head = caption(id, c.title, plural(c.rows.length, "point"));
  if (!svg) return [head, keyed(para("The chart has no values to draw.", { fontSize: 8.5, color: COLOR.muted }), `${id}:next`)];
  const figure: Content[] = [];
  if (legend.length)
    figure.push({
      text: legend.flatMap((l, i) => [...inline(`${i ? "      " : ""}■ `, { color: l.color, fontSize: 9 }), ...inline(l.name, { color: COLOR.label })]),
      fontSize: 8,
      margin: [0, 0, 0, 4],
    });
  figure.push({ svg, width: CONTENT_WIDTH });
  if (c.rows.length > MAX_VALUE_ROWS) figure.push(para(`The values of all ${plural(c.rows.length, "point")} are in the chat in the app (Table view).`, { fontSize: 7.5, color: COLOR.muted, margin: [0, 4, 0, 0] }));
  const out: Content[] = [head, keyed<ContentStack>({ stack: figure, unbreakable: true }, `${id}:next`)];
  if (c.rows.length <= MAX_VALUE_ROWS) out.push({ ...dataGrid([c.x, ...c.y], c.rows), margin: [0, 6, 0, 0] });
  return out;
}

function howBlock(h: How): Content[] {
  const asOf = h.lines.find((l) => l.startsWith(AS_OF));
  const rest = h.lines.filter((l) => l !== asOf);
  const out: Content[] = [];
  if (asOf) {
    const parts = asOf
      .slice(AS_OF.length)
      .split(" · ")
      .map((p) => p.trim())
      .filter(Boolean);
    out.push({ text: [...inline("Data as of  ", { bold: true, color: COLOR.navy700 }), ...inline(parts.join("  ·  "))], fontSize: 7.5, color: COLOR.muted, margin: [0, 0, 0, 2] });
  }
  if (rest.length)
    out.push(
      { text: inline(`How I got this (${plural(rest.length, "lookup")})`), fontSize: 7.5, bold: true, color: COLOR.muted, margin: [0, 2, 0, 1] },
      { ul: rest.map((l) => ({ text: inline(l) })), fontSize: 7.5, color: COLOR.muted, markerColor: COLOR.muted },
    );
  return out.length ? [{ stack: [rule(COLOR.line, 0.5, [0, 8, 0, 5]), ...out], unbreakable: true }] : [];
}

function turnBlock(t: PdfTurn, n: number, periodLine: string | null): Content[] {
  const id = `q${n}`;
  const out: Content[] = [];
  const question: Content = {
    table: {
      widths: ["*"],
      body: [
        [
          {
            stack: [
              {
                text: [...inline(`QUESTION ${n}`, { bold: true, color: COLOR.navy700 }), ...inline(`   ${dateTime(t.createdAt)}`, { color: COLOR.muted })],
                fontSize: 7.5,
                characterSpacing: 0.3,
                margin: [0, 0, 0, 3],
                outline: true,
                outlineText: `${n}. ${t.question.replace(/\s+/g, " ").slice(0, 90)}`,
              },
              { text: inline(t.question), fontSize: 10.5 },
            ],
          },
        ],
      ],
    },
    layout: QUESTION,
  };
  // The period line and the question stay together, on the page where the answer starts.
  out.push(
    keyed<ContentStack>(
      {
        stack: [...(periodLine ? [para(`Period: ${periodLine}`, { fontSize: 8, color: COLOR.muted, margin: [0, 0, 0, 5] })] : []), question],
        unbreakable: true,
        headlineLevel: 1,
        margin: [0, 0, 0, 9],
      },
      id,
    ),
  );

  const body: Content[] = t.answer.trim() ? markdownToPdf(t.answer) : [];
  t.display.forEach((d, k) => {
    if (isTable(d)) body.push(...tableBlock(d, `${id}t${k}`));
    else if (isChart(d)) body.push(...chartBlock(d, `${id}c${k}`));
  });
  if (!body.length) body.push(para("No answer was saved for this question.", { italics: true, color: COLOR.muted }));
  // The question is kept on the page where its answer starts.
  body[0] = keyed<ContentStack>({ stack: [body[0]] }, `${id}:next`);
  out.push(...body);

  const how = t.display.find(isHow);
  if (how) out.push(...howBlock(how));
  return out;
}

function coverBlock(input: ChatPdfInput): Content[] {
  const periods = input.turns.map((t) => t.period).filter((p): p is Period => !!p);
  const one = periods.length ? periods.every((p) => samePeriod(p, periods[0])) : false;
  const period = one ? periodText(periods[0]) : periods.length ? "Changed during the chat (shown above each question)" : input.period ? periodText(input.period) : "Not recorded";
  const first = input.turns[0]?.createdAt;
  const last = input.turns[input.turns.length - 1]?.createdAt;
  const asked = first && last ? (dateOnly(first) === dateOnly(last) ? `, asked on ${dateOnly(first)}` : `, asked ${dateOnly(first)} to ${dateOnly(last)}`) : "";
  const by = input.exportedBy.name ? `${input.exportedBy.name} (${input.exportedBy.email})` : input.exportedBy.email;
  const row = (label: string, value: string): TableCell[] => [{ text: inline(label), color: COLOR.muted }, { text: inline(value) }];
  return [
    {
      columns: [
        { text: inline("BGA LEADERSHIP ASSISTANT", { bold: true }), color: COLOR.navy700, characterSpacing: 1.2, fontSize: 8 },
        { text: inline("British Georgian Academy"), alignment: "right", color: COLOR.muted, fontSize: 8 },
      ],
    },
    rule(COLOR.navy900, 1, [0, 6, 0, 14]),
    { text: inline(input.title, { bold: true }), fontSize: 17, lineHeight: 1.15, margin: [0, 0, 0, 8] },
    {
      table: {
        widths: ["auto", "*"],
        body: [
          row("Period", period),
          row("Questions", `${input.turns.length}${asked}`),
          row("Exported", `${dateTime(input.now)} (Tbilisi time) by ${by}`),
        ],
      },
      layout: META,
      fontSize: 8.5,
      margin: [0, 0, 0, 6],
    },
    para("Answers come from the app's copy of Bromcom at the time shown under each answer. Later changes in Bromcom are not in this file.", { fontSize: 7.5, color: COLOR.muted, margin: [0, 0, 0, 0] }),
    rule(COLOR.line, 0.6, [0, 12, 0, 16]),
  ];
}

/** The PDF document for a chat: pure, so it can be tested without rendering. */
export function chatDocument(input: ChatPdfInput): TDocumentDefinitions {
  const content: Content[] = [...coverBlock(input)];
  const varied = input.turns.some((t) => t.period && input.turns[0].period && !samePeriod(t.period, input.turns[0].period));
  input.turns.forEach((t, i) => {
    const prev = input.turns[i - 1];
    const periodLine = t.period && (i === 0 ? varied : !samePeriod(t.period, prev.period)) ? periodText(t.period) : null;
    if (i > 0) content.push(rule(COLOR.line, 0.6, [0, 14, 0, 14]));
    content.push(...turnBlock(t, i + 1, periodLine));
  });
  if (!input.turns.length) content.push(para("This chat has no questions yet.", { color: COLOR.muted }));

  return {
    pageSize: "A4",
    pageMargins: PAGE.margins,
    info: { title: input.title, author: "BGA Leadership Assistant", subject: "Chat export", creator: "BGA Leadership Assistant", producer: "BGA Leadership Assistant" },
    defaultStyle: { font: BASE_FONT, fontSize: 9.5, lineHeight: 1.25, color: COLOR.ink },
    header: (page) =>
      page === 1
        ? null
        : {
            columns: [
              { text: inline("BGA Leadership Assistant", { bold: true }), color: COLOR.navy700, width: "auto" },
              { text: inline(input.title.length > 80 ? `${input.title.slice(0, 79)}…` : input.title), alignment: "right", color: COLOR.muted },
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
    // A question, or a table or chart caption, moves to the next page when what follows it would not
    // start on the same page: it is never left alone at the bottom of a page.
    pageBreakBefore: (node, nodes) => !!node.headlineLevel && !!node.id && !nodes.getFollowingNodesOnPage().some((n) => n.id === `${node.id}:next`),
    content,
  };
}

let ready = false;
function setUp() {
  if (ready) return;
  // Everything a PDF needs is in memory: no URL or file is ever read while rendering.
  pdfmake.setUrlAccessPolicy(() => false);
  pdfmake.setLocalAccessPolicy(() => false);
  pdfmake.setFonts(pdfFonts());
  ready = true;
}

/** Any document of the app as a PDF file (chat exports here, fixed-layout reports in lib/reports). */
export async function renderPdf(doc: TDocumentDefinitions): Promise<Buffer> {
  setUp();
  return pdfmake.createPdf(doc).getBuffer();
}

export function renderChatPdf(input: ChatPdfInput): Promise<Buffer> {
  return renderPdf(chatDocument(input));
}
