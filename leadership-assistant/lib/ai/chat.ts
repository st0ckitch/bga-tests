/**
 * One question -> one streamed answer (spec section 5).
 * 1. Load the user's scope (done by the caller) and the chat history.
 * 2. Send Claude the system prompt, the scope summary and the tool list.
 * 3. Run Claude's tool calls on the server with the user's scope, loop until it answers.
 * 4. Stream the answer; add tables/charts and the "How I got this" line from the actual tool calls.
 *
 * History: earlier turns are replayed as plain text (question, answer, a note of the data used),
 * never with their thinking blocks, so the conversation prefix is stable and append-only within a
 * turn (DECISIONS.md D41).
 */
import Anthropic from "@anthropic-ai/sdk";
import { and, asc, desc, eq, gte, sql } from "drizzle-orm";
import type { Db } from "@/db";
import { auditLog, chats, chatTurns } from "@/db/schema";
import type { ScopeInfo } from "@/lib/auth/scope";
import { tbilisiInstant } from "@/lib/bromcom/schedule";
import type { SyncDeps } from "@/lib/bromcom/sync";
import { coverageLine, dataCoverage } from "@/lib/data/coverage";
import { registerLine, registerSummary } from "@/lib/data/registers";
import { costUsd, type Usage } from "./cost";
import { freshnessLine, TurnFreshness } from "./freshness";
import { defaultPeriod, periodContext, samePeriod, type Period } from "./period";
import { RULES, userContext } from "./prompt";
import { DATA_TOOLS, executeTool, flatColumns, TOOL_DEFINITIONS, type DisplayItem, type StoredResult, type ToolContext } from "./tools";

export type ChatEvent =
  | { type: "meta"; chatId: string; period: Period }
  | { type: "status"; text: string }
  | { type: "text"; delta: string }
  | { type: "display"; item: DisplayItem }
  | { type: "how"; lines: string[] }
  | { type: "done"; turnId: number }
  | { type: "error"; message: string };

export interface ModelStream {
  onText(cb: (delta: string) => void): void;
  final(): Promise<Anthropic.Beta.BetaMessage>;
}
export type StreamFn = (params: Anthropic.Beta.MessageCreateParamsStreaming) => ModelStream;

export interface TurnInput {
  db: Db;
  email: string;
  viewAs?: string | null;
  info: ScopeInfo;
  question: string;
  chatId?: string | null;
  /** The period the chat is about (DECISIONS.md D58). Absent: the chat's own, or the current school year for a new chat. */
  period?: Period | null;
  today: string;
  emit: (e: ChatEvent) => void;
  stream?: StreamFn;
  now?: Date;
  /** Bromcom access for on-demand refresh (DECISIONS D55). Absent or null: answer from the copy as it is. */
  syncDeps?: SyncDeps | null;
  /** Tests: see every tool result and display item of the turn. */
  inspect?: (ctx: ToolContext) => void;
}

const MODEL = () => process.env.ANTHROPIC_MODEL?.trim() || "claude-opus-5-5";
const EFFORT = () => (process.env.ANTHROPIC_EFFORT?.trim() || "medium") as "low" | "medium" | "high";
const MAX_ITERATIONS = 10;
const HISTORY_TURNS = 8;

let client: Anthropic | undefined;
export const defaultStream: StreamFn = (params) => {
  client ??= new Anthropic();
  const s = client.beta.messages.stream(params);
  return { onText: (cb) => void s.on("text", cb), final: () => s.finalMessage() };
};

const STATUS: Record<string, string> = {
  get_my_context: "Checking your classes",
  find_student: "Finding the student",
  find_class: "Finding the class",
  find_staff: "Finding the staff member",
  get_attendance: "Looking up attendance",
  get_assessment_results: "Looking up marks",
  get_missing_marks: "Checking missing marks",
  get_missing_registers: "Checking registers",
  get_behaviour: "Looking up behaviour",
  get_timetable: "Looking up the timetable",
  get_cover: "Looking up cover",
  get_student_profile: "Building the student profile",
  get_students_at_risk: "Checking students at risk",
  run_query: "Running a custom query",
  refresh_data: "Fetching the latest data from Bromcom",
  show_table: "Preparing a table",
  create_chart: "Preparing a chart",
  create_report: "Preparing a PDF report",
};

/** Per-user hourly question limit and a daily cost cap for the whole app (spec section 8). */
export async function checkLimits(db: Db, email: string, now = new Date()): Promise<string | null> {
  const perHour = Number(process.env.RATE_LIMIT_PER_HOUR ?? 60);
  const cap = Number(process.env.DAILY_COST_CAP_USD ?? 25);
  const [{ n }] = (await db
    .select({ n: sql<number>`count(*)::int` })
    .from(auditLog)
    // Refused attempts and PDF downloads (lib/pdf/export.ts) are logged too but are not questions.
    .where(and(eq(auditLog.userEmail, email), gte(auditLog.at, new Date(now.getTime() - 3600_000)), sql`${auditLog.outcome} not in ('limited', 'exported')`))) as { n: number }[];
  if (n >= perHour) return `You have reached the limit of ${perHour} questions per hour. Please try again a little later.`;
  const [{ c }] = (await db
    .select({ c: sql<number>`coalesce(sum(${auditLog.costUsd}), 0)::float8` })
    .from(auditLog)
    .where(gte(auditLog.at, tbilisiInstant(now, 0, 0)))) as { c: number }[];
  if (c >= cap) return "The assistant has reached today's usage limit. Please try again tomorrow or contact the admin.";
  return null;
}

type Chat = typeof chats.$inferSelect & { period: Period };

/**
 * The chat this question belongs to, with its period: a new chat takes the period sent (or this
 * school year); an existing chat keeps its own unless the question comes with a different one.
 */
async function loadOrCreateChat(db: Db, email: string, chatId: string | null | undefined, question: string, period: Period | null | undefined, today: string): Promise<Chat> {
  if (chatId) {
    const [c] = await db.select().from(chats).where(and(eq(chats.id, chatId), eq(chats.ownerEmail, email)));
    if (c) {
      if (period && !samePeriod(period, c.period)) {
        await db.update(chats).set({ period }).where(eq(chats.id, c.id));
        return { ...c, period };
      }
      return { ...c, period: c.period ?? period ?? defaultPeriod(today) };
    }
  }
  const [c] = await db
    .insert(chats)
    .values({ ownerEmail: email, title: question.replace(/\s+/g, " ").slice(0, 80), period: period ?? defaultPeriod(today) })
    .returning();
  return c as Chat;
}

/** Earlier turns as plain text. A turn asked under another period says so, so its figures are not mistaken for the current period's. */
async function history(db: Db, chatId: string, period: Period): Promise<Anthropic.Beta.BetaMessageParam[]> {
  const turns = await db.select().from(chatTurns).where(eq(chatTurns.chatId, chatId)).orderBy(desc(chatTurns.id)).limit(HISTORY_TURNS);
  const out: Anthropic.Beta.BetaMessageParam[] = [];
  for (const t of turns.reverse()) {
    out.push({ role: "user", content: t.question });
    const notes = [...(t.period && !samePeriod(t.period, period) ? [`Selected period at the time: ${t.period.from} to ${t.period.to}`] : []), ...(t.dataNote ? [t.dataNote] : [])];
    const note = notes.length ? `\n\n[${notes.join("; ")}]` : "";
    out.push({ role: "assistant", content: `${t.answer || "(no answer)"}${note}` });
  }
  return out;
}

const SOURCE_NAMES: Record<string, string> = {
  "school.attendance_marks": "lesson attendance",
  "school.results": "assessment results",
  "school.assessments": "marksheets",
  "school.grade_sets": "grade sets",
  "school.grade_set_grades": "grade sets",
  "school.class_students": "class lists",
  "school.lessons": "timetable",
  "school.behaviour_events": "behaviour events",
  "school.cover_lessons": "cover",
  "school.staff_absences": "staff absences",
  "school.result_comments": "report comments",
  "scoped views (run_query)": "custom query",
};

const FILTER_LABELS: Record<string, string> = {
  classId: "class",
  studentId: "student",
  staffId: "teacher",
  teacherId: "teacher",
  yearGroupId: "year group",
  tutorGroupId: "tutor group",
  subjectId: "subject",
  assessmentName: "assessment",
  groupBy: "by",
  kind: "type",
};

async function nameLookup(db: Db, results: StoredResult[]): Promise<Map<string, string>> {
  const ids = { classes: new Set<string>(), students: new Set<string>(), staff: new Set<string>(), year_groups: new Set<string>(), tutor_groups: new Set<string>(), subjects: new Set<string>() };
  for (const r of results) {
    const f = r.meta.filters;
    if (f.classId) ids.classes.add(String(f.classId));
    if (f.studentId) ids.students.add(String(f.studentId));
    if (f.staffId) ids.staff.add(String(f.staffId));
    if (f.teacherId) ids.staff.add(String(f.teacherId));
    if (f.yearGroupId) ids.year_groups.add(String(f.yearGroupId));
    if (f.tutorGroupId) ids.tutor_groups.add(String(f.tutorGroupId));
    if (f.subjectId) ids.subjects.add(String(f.subjectId));
  }
  const names = new Map<string, string>();
  for (const [table, set] of Object.entries(ids)) {
    if (!set.size) continue;
    const col = table === "students" || table === "staff" ? "full_name" : "name";
    const rows = (await db.execute(
      sql`select id, ${sql.raw(col)} as name from ${sql.raw(`school.${table}`)} where id in (select jsonb_array_elements_text(${JSON.stringify([...set])}::jsonb))`,
    )) as unknown as { id: string; name: string }[];
    for (const r of rows) names.set(`${table}:${r.id}`, r.name);
  }
  return names;
}

function fmtDate(d: string): string {
  return new Date(`${d}T12:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
}

/** "How I got this": one line per data lookup, built from what the tools actually ran. */
export async function howLines(db: Db, results: StoredResult[]): Promise<string[]> {
  const used = results.filter((r) => DATA_TOOLS.has(r.tool));
  const names = await nameLookup(db, used);
  const table: Record<string, string> = { classId: "classes", studentId: "students", staffId: "staff", teacherId: "staff", yearGroupId: "year_groups", tutorGroupId: "tutor_groups", subjectId: "subjects" };
  const lines = used.map((r) => {
    const src = [...new Set(r.meta.source.map((s) => SOURCE_NAMES[s] ?? s))].join(" + ");
    const filters = Object.entries(r.meta.filters)
      .filter(([k, v]) => v !== undefined && v !== null && v !== "" && k !== "sql" && k !== "today")
      .map(([k, v]) => {
        const label = FILTER_LABELS[k] ?? k.replace(/([A-Z])/g, " $1").toLowerCase();
        const name = table[k] ? names.get(`${table[k]}:${v}`) : undefined;
        return `${label}: ${name ?? v}`;
      });
    const range = r.meta.dateRange ? `${fmtDate(r.meta.dateRange.from)} to ${fmtDate(r.meta.dateRange.to)}` : null;
    return [src, ...filters, range, `${r.rows.length} row${r.rows.length === 1 ? "" : "s"}`].filter(Boolean).join(" · ");
  });
  return [...new Set(lines)];
}

function humanTitle(tool: string): string {
  return (STATUS[tool] ?? tool).replace(/^(Looking up|Checking|Building|Finding|Running) /, "").replace(/^the /, "").replace(/^./, (c) => c.toUpperCase());
}

/** Someone with no role sees nothing: not linked to a staff record with classes or a tutor group, and no stored role. */
export function hasAccess(info: ScopeInfo): boolean {
  return info.scope.all === true || info.roles.length > 0;
}

const GEORGIAN_SCRIPT = /[\u10A0-\u10FF]/;

/** Fixed answer for a user with no role, in the language of the question. */
export function noRoleMessage(question: string): string {
  return GEORGIAN_SCRIPT.test(question)
    ? "თქვენი ანგარიში შესულია, მაგრამ მას ჯერ როლი არ აქვს, ამიტომ ასისტენტს სკოლის მონაცემების ჩვენება არ შეუძლია. სთხოვეთ ასისტენტის ადმინისტრატორს, რომ თქვენს ანგარიშს როლი მიანიჭოს."
    : "Your account is signed in, but it has no role yet, so the assistant cannot show you any school data. Ask the assistant's admin to give your account a role.";
}

export async function runTurn(input: TurnInput): Promise<{ chatId: string; turnId: number | null; answer: string }> {
  const { db, email, info, question, emit } = input;
  const started = Date.now();
  const stream = input.stream ?? defaultStream;
  const model = MODEL();
  const usage: Usage = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 };
  const toolLog: { name: string; input: unknown; rows?: number; error?: string }[] = [];

  const audit = async (outcome: string, chatId: string | null, error?: string, servedModel = model) =>
    db.insert(auditLog).values({
      userEmail: email,
      viewAs: input.viewAs ?? null,
      chatId,
      question,
      tools: toolLog,
      model: servedModel,
      inputTokens: usage.input,
      outputTokens: usage.output,
      cacheReadTokens: usage.cacheRead,
      cacheWriteTokens: usage.cacheWrite,
      costUsd: costUsd(servedModel, usage),
      durationMs: Date.now() - started,
      outcome,
      error: error ?? null,
    });

  const limited = await checkLimits(db, email, input.now);
  if (limited) {
    emit({ type: "error", message: limited });
    await audit("limited", input.chatId ?? null, limited);
    return { chatId: input.chatId ?? "", turnId: null, answer: "" };
  }
  // Nothing to show and no point asking the model; the model would otherwise explain a count of 0.
  if (!hasAccess(info)) {
    const message = noRoleMessage(question);
    emit({ type: "error", message });
    await audit("no_role", input.chatId ?? null, message);
    return { chatId: input.chatId ?? "", turnId: null, answer: "" };
  }

  const chat = await loadOrCreateChat(db, email, input.chatId, question, input.period, input.today);
  const period = chat.period;
  emit({ type: "meta", chatId: chat.id, period });

  const messages: Anthropic.Beta.BetaMessageParam[] = [...(await history(db, chat.id, period)), { role: "user", content: question }];
  const freshness = new TurnFreshness(db, input.syncDeps ?? null, (text) => emit({ type: "status", text }), () => input.now ?? new Date());
  const ctx: ToolContext = { db, info, today: input.today, results: [], display: [], freshness };
  const system: Anthropic.Beta.BetaTextBlockParam[] = [
    { type: "text", text: RULES, cache_control: { type: "ephemeral" } },
    {
      type: "text",
      text: userContext(info, input.today, email, {
        period: periodContext(period, input.today),
        coverage: coverageLine(await dataCoverage(db)),
        freshness: await freshnessLine(db),
        registers: (await registersFor(db, info, period, input.today)) ?? undefined,
      }),
    },
  ];

  let answer = "";
  let servedModel = model;
  let outcome = "answered";
  try {
    for (let i = 0; ; i++) {
      if (i >= MAX_ITERATIONS) throw new Error("The question needed too many lookups. Please ask something narrower.");
      const s = stream({
        model,
        max_tokens: 16000,
        betas: ["server-side-fallback-2026-07-01"],
        fallbacks: "default",
        output_config: { effort: EFFORT() },
        cache_control: { type: "ephemeral" },
        system,
        tools: TOOL_DEFINITIONS,
        messages,
        stream: true,
      });
      s.onText((delta) => {
        answer += delta;
        emit({ type: "text", delta });
      });
      const msg = await s.final();
      servedModel = msg.model;
      usage.input += msg.usage.input_tokens;
      usage.output += msg.usage.output_tokens;
      usage.cacheRead += msg.usage.cache_read_input_tokens ?? 0;
      usage.cacheWrite += msg.usage.cache_creation_input_tokens ?? 0;

      if (msg.stop_reason === "refusal") {
        outcome = "refused";
        if (!answer.trim()) {
          answer = "I can't help with that request.";
          emit({ type: "text", delta: answer });
        }
        break;
      }
      const toolUses = msg.content.filter((b): b is Anthropic.Beta.BetaToolUseBlock => b.type === "tool_use");
      if (msg.stop_reason === "pause_turn") {
        messages.push({ role: "assistant", content: msg.content });
        continue;
      }
      if (!toolUses.length) break;
      if (msg.stop_reason === "max_tokens") throw new Error("The answer was cut off. Please ask a narrower question.");

      messages.push({ role: "assistant", content: msg.content });
      for (const t of toolUses) emit({ type: "status", text: STATUS[t.name] ?? "Looking it up" });
      const outcomes = await Promise.all(toolUses.map((t) => executeTool(ctx, t.name, t.input)));
      const toolResults: Anthropic.Beta.BetaToolResultBlockParam[] = toolUses.map((t, k) => {
        toolLog.push({ name: t.name, input: t.input, rows: outcomes[k].rows, error: outcomes[k].error });
        return { type: "tool_result", tool_use_id: t.id, content: outcomes[k].content, ...(outcomes[k].isError ? { is_error: true } : {}) };
      });
      messages.push({ role: "user", content: toolResults });
      if (answer && !answer.endsWith("\n")) {
        answer += "\n\n";
        emit({ type: "text", delta: "\n\n" });
      }
    }

    // A long result the model did not show: show it as a table (spec: more than 5 rows -> table).
    if (!ctx.display.length) {
      const big = [...ctx.results].reverse().find((r) => DATA_TOOLS.has(r.tool) && r.rows.length > 5);
      if (big) ctx.display.push({ type: "table", resultId: big.id, title: humanTitle(big.tool), columns: flatColumns(big.rows), rows: big.rows });
    }
    input.inspect?.(ctx);
    for (const item of ctx.display) emit({ type: "display", item });
    const how = await howLines(db, ctx.results);
    const asOf = Object.entries(freshness.describe());
    if (asOf.length) how.push(`Data as of: ${asOf.map(([area, when]) => `${area} ${when}`).join(" · ")}`);
    if (how.length) emit({ type: "how", lines: how });

    const dataNote = toolLog.length
      ? `Data used: ${toolLog.map((t) => `${t.name}(${JSON.stringify(t.input)})${t.error ? ` -> ${t.error}` : ` -> ${t.rows ?? 0} rows`}`).join("; ")}`
      : "";
    const [turn] = await db
      .insert(chatTurns)
      .values({ chatId: chat.id, question, answer: answer.trim(), display: [...ctx.display, ...(how.length ? [{ type: "how", lines: how }] : [])], dataNote, period })
      .returning({ id: chatTurns.id });
    await db.update(chats).set({ updatedAt: new Date() }).where(eq(chats.id, chat.id));
    await audit(outcome, chat.id, undefined, servedModel);
    emit({ type: "done", turnId: turn.id });
    return { chatId: chat.id, turnId: turn.id, answer: answer.trim() };
  } catch (e) {
    const message =
      e instanceof Anthropic.RateLimitError
        ? "The AI service is busy. Please try again in a minute."
        : e instanceof Anthropic.APIError
          ? "The AI service returned an error. Please try again."
          : (e as Error).message;
    console.error("[chat] turn failed", e);
    emit({ type: "error", message });
    await audit("error", chat.id, (e as Error).message, servedModel);
    return { chatId: chat.id, turnId: null, answer: answer.trim() };
  }
}

export async function listChats(db: Db, email: string) {
  return db.select({ id: chats.id, title: chats.title, period: chats.period, updatedAt: chats.updatedAt }).from(chats).where(eq(chats.ownerEmail, email)).orderBy(desc(chats.updatedAt)).limit(30);
}

export async function loadChat(db: Db, email: string, chatId: string) {
  const [c] = await db.select().from(chats).where(and(eq(chats.id, chatId), eq(chats.ownerEmail, email)));
  if (!c) return null;
  const turns = await db.select().from(chatTurns).where(eq(chatTurns.chatId, chatId)).orderBy(asc(chatTurns.id));
  return { chat: c, turns };
}

/** The register completeness line for the chat's period (D60); a failure never blocks a question. */
async function registersFor(db: Db, info: ScopeInfo, period: Period, today: string): Promise<string | null> {
  try {
    return registerLine(await registerSummary(db, info.scope, { range: { from: period.from, to: period.to }, today }));
  } catch (e) {
    console.error("[chat] register summary failed", e);
    return null;
  }
}
