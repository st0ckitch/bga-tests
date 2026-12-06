/** Phase 3 without the live model: scope building, tool access, and the chat loop with a scripted model. */
import type Anthropic from "@anthropic-ai/sdk";
import { sql } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { Db } from "@/db";
import { auditLog, syncJobs } from "@/db/schema";
import { checkLimits, loadChat, runTurn, type ChatEvent, type StreamFn } from "@/lib/ai/chat";
import { executeTool, TOOL_DEFINITIONS, type ToolContext } from "@/lib/ai/tools";
import { buildScope, describeScope, type ScopeInfo } from "@/lib/auth/scope";
import { hasTestDb } from "./helpers/db";
import { fakeClient } from "./helpers/fakeBromcom";
import { fixtureDb } from "./helpers/fixtureDb";
import { FULL_FIXTURE } from "./refresh.test";

type Block = Anthropic.Beta.BetaContentBlock;
const msg = (content: Block[], stop: string): Anthropic.Beta.BetaMessage =>
  ({ id: "m", type: "message", role: "assistant", model: "claude-opus-5-5", content, stop_reason: stop, usage: { input_tokens: 100, output_tokens: 50, cache_read_input_tokens: 1000, cache_creation_input_tokens: 0 } }) as unknown as Anthropic.Beta.BetaMessage;
const text = (t: string) => ({ type: "text", text: t, citations: null }) as unknown as Block;
const toolUse = (id: string, name: string, input: unknown) => ({ type: "tool_use", id, name, input }) as unknown as Block;

/** A fake model that replays scripted responses and records each request. */
function scripted(responses: Anthropic.Beta.BetaMessage[], requests: Anthropic.Beta.MessageCreateParamsStreaming[] = []): StreamFn {
  let i = 0;
  return (params) => {
    requests.push(structuredClone(params));
    const m = responses[i++];
    const cbs: ((d: string) => void)[] = [];
    return {
      onText: (cb) => void cbs.push(cb),
      final: async () => {
        for (const b of m.content) if (b.type === "text") cbs.forEach((cb) => cb(b.text));
        return m;
      },
    };
  };
}

describe("tool definitions", () => {
  it("are valid, unique and stable", () => {
    const names = TOOL_DEFINITIONS.map((t) => t.name);
    expect(new Set(names).size).toBe(names.length);
    expect(names).toEqual(expect.arrayContaining(["find_student", "find_class", "find_staff", "get_my_context", "get_attendance", "get_assessment_results", "get_missing_marks", "get_missing_registers", "get_behaviour", "get_timetable", "get_cover", "get_student_profile", "get_students_at_risk", "run_query", "create_chart", "show_table"]));
    for (const t of TOOL_DEFINITIONS) {
      expect(t.input_schema.type).toBe("object");
      expect(t.input_schema).not.toHaveProperty("$schema");
      expect(JSON.stringify(t.input_schema)).not.toMatch(/scope|classIds|staffIds/i);
    }
  });
});

describe.skipIf(!hasTestDb)("phase 3 with the fixture school", () => {
  let db: Db;
  let tamar: ScopeInfo, david: ScopeInfo, hod: ScopeInfo, section: ScopeInfo, slt: ScopeInfo, nobody: ScopeInfo;
  const ctx = (info: ScopeInfo): ToolContext => ({ db, info, today: "2026-12-02", results: [], display: [] });

  beforeAll(async () => {
    db = await fixtureDb();
    tamar = await buildScope(db, { staffId: "501", roles: [] });
    david = await buildScope(db, { staffId: "502", roles: [] });
    hod = await buildScope(db, { staffId: "503", roles: [{ role: "hod", scope: { subjectIds: ["10"] } }] });
    section = await buildScope(db, { staffId: null, roles: [{ role: "head_of_section", scope: { yearGroupIds: ["9"] } }] });
    slt = await buildScope(db, { staffId: null, roles: [{ role: "slt", scope: {} }] });
    nobody = await buildScope(db, { staffId: null, roles: [] });
  });
  afterAll(async () => {
    await db?.$client.end();
  });
  beforeEach(async () => {
    await db.execute(sql`truncate chats, chat_turns, audit_log, sync_jobs cascade`);
  });

  describe("scope from roles and data", () => {
    it("teacher and tutor roles come from Bromcom data", () => {
      expect(tamar.roles.sort()).toEqual(["teacher", "tutor"]);
      expect(tamar.scope).toEqual({ classIds: ["1001"], studentIds: expect.arrayContaining(["101", "102"]), staffIds: ["501"] });
      expect(david.scope).toEqual({ classIds: ["1002"], studentIds: [], staffIds: ["502"] });
    });
    it("a HoD sees every class and teacher of their subjects", () => {
      expect(hod.roles).toEqual(expect.arrayContaining(["hod", "teacher"]));
      if (hod.scope.all) throw new Error("not whole school");
      expect(hod.scope.classIds.sort()).toEqual(["1001", "1003"]);
      expect(hod.scope.staffIds.sort()).toEqual(["501", "503"]);
    });
    it("a head of section sees their year groups", () => {
      if (section.scope.all) throw new Error("not whole school");
      expect(section.scope.classIds).toEqual(["1003"]);
      expect(section.scope.studentIds).toEqual(["104"]);
    });
    it("SLT see the whole school; an unlinked user sees nothing", () => {
      expect(slt.scope).toEqual({ all: true });
      expect(nobody.scope).toEqual({ classIds: [], studentIds: [], staffIds: [] });
      expect(describeScope(nobody)).toMatch(/none/);
      expect(describeScope(tamar)).toMatch(/8 Blue Maths/);
    });
  });

  describe("tools enforce scope whatever the input says", () => {
    it.each([
      ["get_attendance", { from: "2026-11-01", to: "2026-11-30", class_id: "1001" }],
      ["get_attendance", { from: "2026-11-01", to: "2026-11-30", student_id: "103" }],
      ["get_assessment_results", { class_id: "1001" }],
      ["get_missing_marks", { class_id: "1001" }],
      ["get_missing_registers", { from: "2026-11-01", to: "2026-11-30", teacher_id: "501" }],
      ["get_behaviour", { from: "2026-11-01", to: "2026-11-30", class_id: "1001" }],
      ["get_timetable", { from: "2026-11-01", to: "2026-11-30", staff_id: "501" }],
      ["get_cover", { from: "2026-11-01", to: "2026-11-30", staff_id: "501", include_absences: true }],
      ["get_student_profile", { student_id: "103", from: "2026-11-01", to: "2026-11-30" }],
    ])("%s %j -> no_access for David", async (name, input) => {
      const out = await executeTool(ctx(david), name, input);
      expect(out).toMatchObject({ isError: true, error: "no_access" });
      expect(out.content).not.toMatch(/Lomidze|77\.8/);
    });

    it("ignores unknown fields such as a scope in the input", async () => {
      const c = ctx(david);
      const out = await executeTool(c, "get_attendance", { from: "2026-11-01", to: "2026-11-30", group_by: "class", scope: { all: true }, classIds: ["1001"] });
      expect(out.isError).toBe(false);
      expect(c.results[0].rows.map((r) => r.label)).toEqual(["8 Blue English"]);
    });

    it("rejects invalid input and unknown tools with clear errors", async () => {
      expect(await executeTool(ctx(slt), "get_attendance", { from: "Nov 1", to: "2026-11-30" })).toMatchObject({ error: "invalid_input" });
      expect(await executeTool(ctx(slt), "delete_everything", {})).toMatchObject({ error: "unknown_tool" });
      expect(await executeTool(ctx(slt), "show_table", { result_id: "r9", title: "x" })).toMatchObject({ error: "bad_input" });
    });

    it("show_table and create_chart use stored results", async () => {
      const c = ctx(slt);
      await executeTool(c, "get_attendance", { from: "2026-11-01", to: "2026-11-30", group_by: "week" });
      expect(await executeTool(c, "create_chart", { result_id: "r1", chart: "line", title: "By week", x: "key", y: ["attendancePct"] })).toMatchObject({ isError: false });
      expect(await executeTool(c, "create_chart", { result_id: "r1", chart: "line", title: "x", x: "nope", y: ["attendancePct"] })).toMatchObject({ error: "bad_input" });
      expect(c.display).toHaveLength(1);
    });
  });

  describe("chat loop", () => {
    it("a user with no role gets a plain message, in the language of the question, and the model is not called", async () => {
      const requests: Anthropic.Beta.MessageCreateParamsStreaming[] = [];
      const events: ChatEvent[] = [];
      const out = await runTurn({ db, email: "new@bga.ge", info: nobody, question: "How many students are there?", today: "2026-12-02", emit: (e) => events.push(e), stream: scripted([], requests) });
      expect(requests).toHaveLength(0);
      expect(out.turnId).toBeNull();
      expect(events).toEqual([{ type: "error", message: expect.stringMatching(/no role yet/) }]);
      const [row] = await db.select().from(auditLog);
      expect(row).toMatchObject({ userEmail: "new@bga.ge", outcome: "no_role", costUsd: 0 });

      const georgian: ChatEvent[] = [];
      await runTurn({ db, email: "new@bga.ge", info: nobody, question: "რამდენი მოსწავლეა სკოლაში?", today: "2026-12-02", emit: (e) => georgian.push(e), stream: scripted([], requests) });
      expect(requests).toHaveLength(0);
      expect(georgian).toEqual([{ type: "error", message: expect.stringMatching(/როლი/) }]);
    });

    it("runs tools, streams the answer, adds the How-I-got-this line, saves and audits", async () => {
      const requests: Anthropic.Beta.MessageCreateParamsStreaming[] = [];
      const events: ChatEvent[] = [];
      const out = await runTurn({
        db,
        email: "t@bga.ge",
        info: slt,
        question: "Attendance for 8 Blue Maths in November?",
        today: "2026-12-02",
        emit: (e) => events.push(e),
        stream: scripted(
          [
            msg([toolUse("a", "get_attendance", { from: "2026-11-01", to: "2026-11-30", class_id: "1001", group_by: "student" })], "tool_use"),
            msg([text("Attendance was 77.8%.")], "end_turn"),
          ],
          requests,
        ),
      });
      expect(out.answer).toBe("Attendance was 77.8%.");
      expect(events.map((e) => e.type)).toEqual(["meta", "status", "text", "how", "done"]);
      const how = events.find((e) => e.type === "how") as { lines: string[] };
      expect(how.lines).toEqual(["lesson attendance · class: 8 Blue Maths · by: student · 1 Nov 2026 to 30 Nov 2026 · 3 rows", "Data as of: attendance never synced"]);
      // The model is told when the copy was taken, in the tool result and in the system prompt.
      expect(JSON.parse((requests[1].messages.at(-1)!.content as { content: string }[])[0].content).how.data_as_of).toEqual({ attendance: "never synced" });
      expect((requests[0].system as { text: string }[])[1].text).toMatch(/Copy of Bromcom taken \(Tbilisi time\): attendance never/);
      // Request shape: cached rules, tools, model, fallback, effort.
      expect(requests[0]).toMatchObject({ model: "claude-opus-5-5", fallbacks: "default", betas: ["server-side-fallback-2026-07-01"], output_config: { effort: "medium" } });
      expect((requests[0].system as { cache_control?: unknown }[])[0].cache_control).toEqual({ type: "ephemeral" });
      // Second request appends the assistant tool call and the tool result: append-only within the turn.
      expect(requests[1].messages.slice(0, 1)).toEqual(requests[0].messages);
      const [a] = await db.select().from(auditLog);
      expect(a).toMatchObject({ userEmail: "t@bga.ge", outcome: "answered", inputTokens: 200, outputTokens: 100, cacheReadTokens: 2000 });
      expect(a.tools).toEqual([{ name: "get_attendance", input: expect.any(Object), rows: 3 }]);
      expect(a.costUsd).toBeGreaterThan(0);
    });

    it("refresh_data fetches from Bromcom, tells the model to look again, and the answer says when the data was taken", async () => {
      await db.insert(syncJobs).values({ job: "behaviour", status: "success", startedAt: new Date("2026-12-02T05:00:00Z"), finishedAt: new Date("2026-12-02T05:01:00Z") });
      const now = new Date("2026-12-02T09:05:00Z"); // 13:05 in Tbilisi
      const events: ChatEvent[] = [];
      const requests: Anthropic.Beta.MessageCreateParamsStreaming[] = [];
      const out = await runTurn({
        db, email: "t@bga.ge", info: slt, question: "Emin has an event today, check again", today: "2026-12-02", now, emit: (e) => events.push(e),
        syncDeps: { db, clientFactory: (logger) => fakeClient(FULL_FIXTURE, { logger }) },
        stream: scripted(
          [
            msg([toolUse("a", "refresh_data", { areas: ["behaviour"] })], "tool_use"),
            msg([toolUse("b", "get_behaviour", { from: "2026-11-01", to: "2026-12-02", list_events: true })], "tool_use"),
            msg([text("Fetched just now: 5 events.")], "end_turn"),
          ],
          requests,
        ),
      });
      expect(out.answer).toBe("Fetched just now: 5 events.");
      expect(events.filter((e) => e.type === "status").map((e) => (e as { text: string }).text)).toEqual(["Fetching the latest data from Bromcom", "Refreshing behaviour from Bromcom", "Looking up behaviour"]);
      const result = (k: number) => JSON.parse((requests[k].messages.at(-1)!.content as { content: string }[])[0].content);
      expect(result(1)).toMatchObject({ refreshed: ["behaviour"], data_as_of: { behaviour: "2 Dec, 13:05 (refreshed now)" }, note: expect.stringMatching(/run the lookup again/) });
      expect(result(2).how.data_as_of).toEqual({ behaviour: "2 Dec, 13:05 (refreshed now)" });
      const how = events.find((e) => e.type === "how") as { lines: string[] };
      expect(how.lines.at(-1)).toBe("Data as of: behaviour 2 Dec, 13:05 (refreshed now)");
      const jobs = await db.select().from(syncJobs).orderBy(syncJobs.id);
      expect(jobs.map((j) => [j.job, j.status])).toEqual([
        ["behaviour", "success"],
        ["behaviour", "success"],
      ]);
      // Less than a minute later the copy is current: no second fetch, and the model is told so.
      const again: Anthropic.Beta.MessageCreateParamsStreaming[] = [];
      await runTurn({
        db, email: "t@bga.ge", info: slt, question: "check once more", today: "2026-12-02", now: new Date(now.getTime() + 30_000), emit: () => {},
        syncDeps: { db, clientFactory: (logger) => fakeClient(FULL_FIXTURE, { logger }) },
        stream: scripted([msg([toolUse("a", "refresh_data", { areas: ["behaviour", "attendance"] })], "tool_use"), msg([text("Still 5.")], "end_turn")], again),
      });
      const second = JSON.parse((again[1].messages.at(-1)!.content as { content: string }[])[0].content);
      expect(second.refreshed).toEqual(["attendance"]);
      expect(second.data_as_of.behaviour).toBe("2 Dec, 13:05");
      expect(second.note).toMatch(/Fetched attendance from Bromcom just now/);
    });

    it("follow-ups replay earlier turns as text with a note of the data used", async () => {
      const first = await runTurn({ db, email: "t@bga.ge", info: slt, question: "Q1", today: "2026-12-02", emit: () => {}, stream: scripted([msg([toolUse("a", "find_class", { name: "8 Blue Maths" })], "tool_use"), msg([text("A1")], "end_turn")]) });
      const requests: Anthropic.Beta.MessageCreateParamsStreaming[] = [];
      await runTurn({ db, email: "t@bga.ge", info: slt, question: "and for Year 9?", chatId: first.chatId, today: "2026-12-02", emit: () => {}, stream: scripted([msg([text("A2")], "end_turn")], requests) });
      expect(requests[0].messages).toEqual([
        { role: "user", content: "Q1" },
        { role: "assistant", content: expect.stringMatching(/^A1\n\n\[Data used: find_class\(\{"name":"8 Blue Maths"\}\) -> 3 rows\]$/) },
        { role: "user", content: "and for Year 9?" },
      ]);
    });

    it("each chat has a period: sent with the question, stored, told to the model, kept for follow-ups (D58)", async () => {
      const year2526 = { kind: "year" as const, from: "2025-09-01", to: "2026-08-31" };
      const requests: Anthropic.Beta.MessageCreateParamsStreaming[] = [];
      const events: ChatEvent[] = [];
      const first = await runTurn({ db, email: "t@bga.ge", info: slt, question: "Attendance of 8A?", period: year2526, today: "2026-12-02", emit: (e) => events.push(e), stream: scripted([msg([text("A1")], "end_turn")], requests) });
      expect(events[0]).toEqual({ type: "meta", chatId: first.chatId, period: year2526 });
      const context = (requests[0].system as { text: string }[])[1].text;
      expect(context).toMatch(/Selected period: school year 2025\/26, 1 Sept 2025 to 31 Aug 2026 \(2025-09-01 to 2026-08-31\)\. Use these dates for every lookup/);
      expect(context).toMatch(/Data in the copy: lesson attendance 2026-10-30 to 2026-11-04; AM\/PM session attendance 2025-09-08 to 2026-11-02; behaviour /);
      const loaded = await loadChat(db, "t@bga.ge", first.chatId);
      expect(loaded?.chat.period).toEqual(year2526);
      expect(loaded?.turns[0].period).toEqual(year2526);

      // A follow-up without a period keeps the chat's; one with a new period changes it and the earlier turn says which period it was about.
      const again: Anthropic.Beta.MessageCreateParamsStreaming[] = [];
      await runTurn({ db, email: "t@bga.ge", info: slt, question: "and by week?", chatId: first.chatId, today: "2026-12-02", emit: () => {}, stream: scripted([msg([text("A2")], "end_turn")], again) });
      expect((again[0].system as { text: string }[])[1].text).toMatch(/Selected period: school year 2025\/26/);
      expect(again[0].messages[1]).toEqual({ role: "assistant", content: "A1" });
      const week = { kind: "week" as const, from: "2026-11-23", to: "2026-11-29" };
      const changed: Anthropic.Beta.MessageCreateParamsStreaming[] = [];
      await runTurn({ db, email: "t@bga.ge", info: slt, question: "same for this week", chatId: first.chatId, period: week, today: "2026-12-02", emit: () => {}, stream: scripted([msg([text("A3")], "end_turn")], changed) });
      expect((changed[0].system as { text: string }[])[1].text).toMatch(/Selected period: the week of 23 Nov to 29 Nov 2026 \(2026-11-23 to 2026-11-29\)/);
      expect(changed[0].messages[1]).toEqual({ role: "assistant", content: "A1\n\n[Selected period at the time: 2025-09-01 to 2026-08-31]" });
      expect((await loadChat(db, "t@bga.ge", first.chatId))?.chat.period).toEqual(week);

      // A new chat without a period is about this school year.
      const plain: Anthropic.Beta.MessageCreateParamsStreaming[] = [];
      const second = await runTurn({ db, email: "t@bga.ge", info: slt, question: "Q", today: "2026-12-02", emit: () => {}, stream: scripted([msg([text("A")], "end_turn")], plain) });
      expect((plain[0].system as { text: string }[])[1].text).toMatch(/Selected period: this school year 2026\/27, 1 Sept 2026 to 31 Aug 2027 \(2026-09-01 to 2027-08-31, so far to today\)/);
      expect((await loadChat(db, "t@bga.ge", second.chatId))?.chat.period).toEqual({ kind: "year", from: "2026-09-01", to: "2027-08-31" });
    });

    it("chats are private to their owner", async () => {
      const r = await runTurn({ db, email: "owner@bga.ge", info: slt, question: "Q", today: "2026-12-02", emit: () => {}, stream: scripted([msg([text("A")], "end_turn")]) });
      expect(await loadChat(db, "owner@bga.ge", r.chatId)).not.toBeNull();
      expect(await loadChat(db, "someone.else@bga.ge", r.chatId)).toBeNull();
      // Someone else's chat id starts a new chat instead of reading the old one.
      const other = await runTurn({ db, email: "someone.else@bga.ge", info: slt, question: "Q2", chatId: r.chatId, today: "2026-12-02", emit: () => {}, stream: scripted([msg([text("A")], "end_turn")]) });
      expect(other.chatId).not.toBe(r.chatId);
    });

    it("auto-shows results over 5 rows as a table", async () => {
      const events: ChatEvent[] = [];
      await runTurn({
        db, email: "t@bga.ge", info: slt, question: "lessons", today: "2026-12-02", emit: (e) => events.push(e),
        stream: scripted([msg([toolUse("a", "get_timetable", { from: "2026-11-01", to: "2026-11-30" })], "tool_use"), msg([text("Here they are.")], "end_turn")]),
      });
      const d = events.find((e) => e.type === "display") as { item: { type: string; rows: unknown[] } };
      expect(d.item.type).toBe("table");
      expect(d.item.rows).toHaveLength(7);
    });

    it("handles a refusal and limits", async () => {
      const events: ChatEvent[] = [];
      const r = await runTurn({ db, email: "t@bga.ge", info: slt, question: "x", today: "2026-12-02", emit: (e) => events.push(e), stream: scripted([msg([], "refusal")]) });
      expect(r.answer).toMatch(/can't help/);
      process.env.RATE_LIMIT_PER_HOUR = "1";
      expect(await checkLimits(db, "t@bga.ge")).toMatch(/limit of 1 questions per hour/);
      const blocked = await runTurn({ db, email: "t@bga.ge", info: slt, question: "y", today: "2026-12-02", emit: () => {}, stream: scripted([]) });
      expect(blocked.turnId).toBeNull();
      delete process.env.RATE_LIMIT_PER_HOUR;
      process.env.DAILY_COST_CAP_USD = "0";
      expect(await checkLimits(db, "new@bga.ge")).toMatch(/usage limit/);
      delete process.env.DAILY_COST_CAP_USD;
    });
  });
});
