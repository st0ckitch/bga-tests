/** Chat PDF export (D63): fonts, markdown, charts, the document, the file, and who may download it. */
import { and, eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Db } from "@/db";
import { auditLog, chats, chatTurns } from "@/db/schema";
import { checkLimits } from "@/lib/ai/chat";
import { chartSvg, yTicks } from "@/lib/pdf/chart";
import { chatDocument, pdfFilename, periodText, renderChatPdf, type ChatPdfInput } from "@/lib/pdf/chatPdf";
import { attachmentHeader, exportChatPdf, EXPORTS_PER_HOUR } from "@/lib/pdf/export";
import { fontRuns, plainSymbols } from "@/lib/pdf/fonts";
import { markdownToPdf } from "@/lib/pdf/markdown";
import { columnWidths, dataGrid, MAX_PDF_ROWS } from "@/lib/pdf/table";
import { breakable } from "@/lib/pdf/text";
import { freshTestDb, hasTestDb } from "./helpers/db";

const year = { kind: "year" as const, from: "2026-09-01", to: "2027-08-31" };
const week = { kind: "week" as const, from: "2026-11-30", to: "2026-12-06" };

const sample = (over: Partial<ChatPdfInput> = {}): ChatPdfInput => ({
  title: "Year 9 attendance",
  period: year,
  turns: [
    {
      question: "How was Year 9 attendance?",
      answer: "**93.4%** this term.\n\n| Class | Attendance % |\n|---|---:|\n| 9A | 95.1 |\n| 9B | 92.8 |",
      display: [
        { type: "table", resultId: "r1", title: "Students below 90%", columns: ["student_name", "attendance_pct"], rows: [{ student_name: "Nino Beridze", attendance_pct: 88.5 }] },
        { type: "how", lines: ["Data as of: attendance 7 Dec, 10:31 · people and classes 7 Dec, 03:05", "Attendance for Year 9: 1 row"] },
      ],
      period: year,
      createdAt: new Date("2026-12-07T06:42:00Z"),
    },
  ],
  exportedBy: { name: "Test Teacher", email: "teacher@bga.ge" },
  now: new Date("2026-12-08T06:42:00Z"),
  ...over,
});

/** Every piece of text in a pdfmake content tree. */
function texts(node: unknown): string[] {
  if (typeof node === "string") return [node];
  if (Array.isArray(node)) return node.flatMap(texts);
  if (node && typeof node === "object") {
    const o = node as Record<string, unknown>;
    return ["text", "stack", "columns", "ul", "ol", "table", "body"].flatMap((k) => (k in o ? texts(o[k]) : []));
  }
  return [];
}
const joined = (node: unknown) => texts(node).join("");

describe("fonts", () => {
  it("puts Latin, Georgian and symbols each in a font that has them, keeping spaces with their words", () => {
    expect(fontRuns("Year 9 attendance")).toEqual([{ text: "Year 9 attendance", font: "NotoSans" }]);
    const mixed = fontRuns("Class 9A: ქართული ენა, 95%");
    expect(mixed.map((r) => r.font)).toEqual(["NotoSans", "NotoSansGeorgian"]);
    expect(mixed.map((r) => r.text).join("")).toBe("Class 9A: ქართული ენა, 95%");
    expect(mixed[1].text).toBe("ქართული ენა, 95%");
    expect(fontRuns("☐").map((r) => r.font)).toEqual(["DejaVuSans"]);
  });

  it("turns common emoji into symbols and drops what no font can draw", () => {
    expect(plainSymbols("✅ done ❌ missing ⚠️ check 🟢")).toBe("✓ done ✗ missing ⚠ check ●");
    expect(fontRuns("ok 中").map((r) => r.text).join("")).toBe("ok ");
  });
});

describe("markdown", () => {
  it("draws headings, lists, tables and code like the app, links as text only", () => {
    const out = markdownToPdf("## Summary\n\n- one **bold**\n- two\n\n1. first\n\n| Class | % |\n|---|---:|\n| 9A | 95.1 |\n\nSee [the report](https://evil.example/x) and `code`.");
    const json = JSON.stringify(out);
    expect(json).not.toContain("evil.example");
    expect(joined(out)).toContain("the report");
    const heading = out[0] as { bold?: boolean; text: { bold?: boolean }[] };
    expect(heading.text[0].bold).toBe(true);
    expect(out.find((b) => typeof b === "object" && "ul" in b)).toBeTruthy();
    expect(out.find((b) => typeof b === "object" && "ol" in b)).toMatchObject({ start: 1 });
    const table = out.find((b) => typeof b === "object" && "table" in b) as { table: { headerRows: number; body: { alignment: string }[][] } };
    expect(table.table.headerRows).toBe(1);
    expect(table.table.body[1].map((c) => c.alignment)).toEqual(["left", "right"]);
  });

  it("shows raw HTML as text, never as markup", () => {
    expect(joined(markdownToPdf("<b>hi</b> there"))).toContain("<b>hi</b>");
  });
});

describe("tables", () => {
  it("formats cells as in the app, numbers on the right", () => {
    const t = dataGrid(["student_name", "attendance_pct", "on_roll"], [{ student_name: "Ana", attendance_pct: 91.25, on_roll: true }]);
    expect(joined(t.table.body[0])).toBe("Student nameAttendance pctOn roll");
    expect(joined(t.table.body[1])).toBe("Ana91.3Yes");
    expect((t.table.body[1] as { alignment: string }[]).map((c) => c.alignment)).toEqual(["left", "right", "left"]);
    expect(t.table.headerRows).toBe(1);
  });

  it("keeps rows whole on a page, unless one is too tall for a page", () => {
    const normal = dataGrid(["name", "note"], [{ name: "Ana", note: "Short note" }]);
    expect(normal.table).toMatchObject({ dontBreakRows: true, keepWithHeaderRows: 1 });
    const tall = dataGrid(["name", "note"], [{ name: "Ana", note: "A long behaviour note. ".repeat(400) }]);
    expect(tall.table.dontBreakRows).toBe(false);
    expect(tall.table.keepWithHeaderRows).toBeUndefined();
  });

  it("lets very long words wrap", () => {
    const link = "https://example.org/" + "a".repeat(40);
    expect(breakable(link).split("\u200B")).toHaveLength(3);
    expect(breakable(link).replace(/\u200B/g, "")).toBe(link);
    expect(breakable("Short words stay as they are")).toBe("Short words stay as they are");
  });

  it("gives short columns their full width and lets long ones share the rest", () => {
    const needs = [
      { natural: 60, least: 40 },
      { natural: 20, least: 20 },
      { natural: 600, least: 50 },
      { natural: 400, least: 60 },
    ];
    const w = columnWidths(needs, 400);
    expect(w[0]).toBe(60);
    expect(w[1]).toBe(20);
    expect(w[2]).toBeCloseTo(w[3]);
    expect(w.reduce((a, b) => a + b, 0)).toBeLessThanOrEqual(400);
    // When everything fits, the table still spans the page.
    const fits = columnWidths([{ natural: 30, least: 20 }, { natural: 40, least: 30 }], 400);
    expect(fits.reduce((a, b) => a + b, 0)).toBeCloseTo(400 - 4 * 5);
  });
});

describe("charts", () => {
  const rows = [
    { week: "2026-11-02", y9: 89.4, y10: 88.1 },
    { week: "2026-11-09", y9: 92.7, y10: null },
    { week: "2026-11-16", y9: 93.9, y10: 92.4 },
  ];

  it("draws lines with a gap where a value is missing, bars from zero, and nothing without values", () => {
    const line = chartSvg({ chart: "line", x: "week", y: ["y9", "y10"], rows }, 400, 180)!;
    expect(line).toMatch(/^<svg /);
    expect(line.match(/<polyline/g)).toHaveLength(1);
    expect(line.match(/<circle/g)).toHaveLength(2);
    expect(line).toContain("2 Nov");
    const bar = chartSvg({ chart: "bar", x: "week", y: ["y9"], rows }, 400, 180)!;
    expect(bar.match(/<path/g)).toHaveLength(3);
    expect(chartSvg({ chart: "bar", x: "week", y: ["y9"], rows: [{ week: "a", y9: null }] }, 400, 180)).toBeNull();
  });

  it("escapes labels and sets Georgian in its own font", () => {
    const svg = chartSvg({ chart: "bar", x: "name", y: ["n"], rows: [{ name: "<script>alert(1)</script>", n: 3 }, { name: "ქართული", n: 4 }] }, 400, 180)!;
    expect(svg).not.toContain("<script>");
    expect(svg).toContain("&lt;script&gt;");
    expect(svg).toMatch(/<tspan font-family="NotoSansGeorgian">ქართული<\/tspan>/);
  });

  it("starts bars at zero and zooms lines that sit in a narrow band", () => {
    expect(yTicks([89, 95], "bar")[0]).toBe(0);
    const line = yTicks([89, 95], "line");
    expect(line[0]).toBeGreaterThan(80);
    expect(line[line.length - 1]).toBeGreaterThanOrEqual(95);
    expect(yTicks([-3, 5], "bar")[0]).toBeLessThan(0);
    expect(yTicks([0, 0], "bar")).toContain(0);
  });
});

describe("chat document", () => {
  it("has the title, the period with dates, the questions, answers, tables and the data-as-of line", () => {
    const doc = chatDocument(sample());
    const all = joined(doc.content);
    for (const s of ["Year 9 attendance", "School year 2026/27", "How was Year 9 attendance?", "93.4%", "Students below 90%", "Nino Beridze", "Data as of", "attendance 7 Dec, 10:31", "QUESTION 1", "Test Teacher (teacher@bga.ge)"]) expect(all).toContain(s);
    expect(doc.pageSize).toBe("A4");
    expect(doc.info?.title).toBe("Year 9 attendance");
  });

  it("marks every page as confidential with page numbers, and repeats the title from page 2", () => {
    const doc = chatDocument(sample());
    const footer = (doc.footer as (p: number, n: number) => unknown)(2, 3);
    expect(joined(footer)).toContain("Confidential");
    expect(joined(footer)).toContain("Page 2 of 3");
    const header = doc.header as (p: number) => unknown;
    expect(header(1)).toBeNull();
    expect(joined(header(2))).toContain("Year 9 attendance");
  });

  it("shows the period above a question when it changed during the chat", () => {
    const base = sample().turns[0];
    const doc = chatDocument(sample({ turns: [base, { ...base, question: "And last week?", period: week }] }));
    const all = joined(doc.content);
    expect(all).toContain("Changed during the chat");
    expect(all).toContain("Period: School year 2026/27 (1 Sept 2026 to 31 Aug 2027)");
    expect(all).toContain("Period: Week of 30 Nov to 6 Dec 2026");
    expect(periodText({ kind: "range", from: "2026-11-02", to: "2026-11-20" })).toBe("2 Nov to 20 Nov 2026");
  });

  it("caps long tables with a note and says when an answer was not saved", () => {
    const rows = Array.from({ length: MAX_PDF_ROWS + 20 }, (_, i) => ({ n: i }));
    const base = sample().turns[0];
    const doc = chatDocument(sample({ turns: [{ ...base, answer: "", display: [{ type: "table", title: "Big", columns: ["n"], rows }] }, { ...base, answer: "", display: [] }] }));
    const all = joined(doc.content);
    expect(all).toContain(`Showing the first ${MAX_PDF_ROWS} rows of 520`);
    expect(all).toContain("No answer was saved for this question.");
  });

  it("ignores display items it does not know", () => {
    const base = sample().turns[0];
    expect(() => chatDocument(sample({ turns: [{ ...base, display: [{ type: "mystery" }, null, 3, { type: "table", title: 1 }] }] }))).not.toThrow();
  });

  it("renders a PDF file", async () => {
    const pdf = await renderChatPdf(sample());
    expect(pdf.subarray(0, 5).toString()).toBe("%PDF-");
    expect(pdf.length).toBeGreaterThan(5000);
  }, 20_000);
});

describe("file names", () => {
  it("are made from the title and the date in plain Latin letters, Georgian transliterated", () => {
    const now = new Date("2026-12-08T06:42:00Z");
    expect(pdfFilename("Year 9 attendance: who is below 90%?", now)).toBe("bga-chat-year-9-attendance-who-is-below-90-2026-12-08.pdf");
    expect(pdfFilename("დასწრება მე-9 კლასში", now)).toBe("bga-chat-dastsreba-me-9-klasshi-2026-12-08.pdf");
    expect(pdfFilename("Посещаемость 9A", now)).toBe("bga-chat-9a-2026-12-08.pdf");
    expect(pdfFilename("???", now)).toBe("bga-chat-2026-12-08.pdf");
    const h = attachmentHeader("bga-chat-დასწრება-2026-12-08.pdf");
    expect(h).toMatch(/^attachment; filename="bga-chat-2026-12-08.pdf"; filename\*=UTF-8''bga-chat-%E1%83/);
    expect(attachmentHeader('a"b.pdf')).toContain('filename="ab.pdf"');
  });
});

describe.skipIf(!hasTestDb)("downloading a chat", () => {
  let db: Db;
  let chatId: string;
  const owner = { email: "owner@bga.ge", name: "Owner Teacher", viewAs: null };

  beforeAll(async () => {
    db = await freshTestDb();
    const [c] = await db.insert(chats).values({ ownerEmail: owner.email, title: "Attendance check", period: year }).returning();
    chatId = c.id;
    await db.insert(chatTurns).values({ chatId, question: "How is 9A doing?", answer: "Fine.", display: [], period: year });
  });
  afterAll(() => {
    delete process.env.RATE_LIMIT_PER_HOUR;
  });

  it("gives the owner a PDF and records it in the audit log", async () => {
    const r = await exportChatPdf(db, owner, chatId, new Date("2026-12-08T06:42:00Z"));
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.filename).toBe("bga-chat-attendance-check-2026-12-08.pdf");
    expect(r.pdf.subarray(0, 5).toString()).toBe("%PDF-");
    const rows = await db.select().from(auditLog).where(and(eq(auditLog.userEmail, owner.email), eq(auditLog.outcome, "exported")));
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ chatId, costUsd: 0 });
    expect(rows[0].question).toContain("Attendance check");
  }, 20_000);

  it("gives anyone else nothing, and records nothing", async () => {
    const r = await exportChatPdf(db, { email: "someone.else@bga.ge", name: null, viewAs: null }, chatId);
    expect(r).toEqual({ ok: false, status: 404, error: "Not found" });
    expect(await db.select().from(auditLog).where(eq(auditLog.userEmail, "someone.else@bga.ge"))).toHaveLength(0);
  });

  it("does not count downloads as questions, and limits them per hour", async () => {
    process.env.RATE_LIMIT_PER_HOUR = "1";
    expect(await checkLimits(db, owner.email)).toBeNull();
    await db.insert(auditLog).values(Array.from({ length: EXPORTS_PER_HOUR }, () => ({ userEmail: "busy@bga.ge", question: "Downloaded", outcome: "exported" })));
    const [c] = await db.insert(chats).values({ ownerEmail: "busy@bga.ge", title: "T" }).returning();
    expect(await exportChatPdf(db, { email: "busy@bga.ge", name: null, viewAs: null }, c.id)).toMatchObject({ ok: false, status: 429 });
  });
});
