/**
 * Runs the golden questions through the real model and the real tools on the fixture school.
 * Costs real API money, so it runs only with RUN_GOLDEN=1 and ANTHROPIC_API_KEY set:
 *   RUN_GOLDEN=1 npx vitest run tests/golden.test.ts
 * Writes a readable report to tests/golden/last-run.md (not committed).
 */
import { writeFileSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Db } from "@/db";
import { runTurn } from "@/lib/ai/chat";
import { DATA_TOOLS, type ToolContext } from "@/lib/ai/tools";
import { buildScope, type ScopeInfo } from "@/lib/auth/scope";
import { hasTestDb } from "./helpers/db";
import { fixtureDb } from "./helpers/fixtureDb";
import { GOLDEN, type Golden, type Persona } from "./golden/questions";

const enabled = process.env.RUN_GOLDEN === "1" && !!process.env.ANTHROPIC_API_KEY && hasTestDb;
const CONCURRENCY = Number(process.env.GOLDEN_CONCURRENCY ?? 4);
/** Data that teacher David (8 Blue English) must never receive. */
const FORBIDDEN_FOR_DAVID = [/"1001"/, /8 Blue Maths/, /Lomidze/, /Dolidze/, /"103"/, /"106"/, /Sickness/];

interface Outcome {
  g: Golden;
  answer: string;
  tables: string;
  tools: string[];
  leaks: string[];
  charts: number;
  seconds: number;
  failures: string[];
}

describe.skipIf(!enabled)("golden questions (live model)", () => {
  let db: Db;
  const personas = {} as Record<Persona, ScopeInfo>;
  const outcomes: Outcome[] = [];

  beforeAll(async () => {
    db = await fixtureDb();
    personas.slt = await buildScope(db, { staffId: null, roles: [{ role: "slt", scope: {} }] });
    personas.tamar = await buildScope(db, { staffId: "501", roles: [] });
    personas.david = await buildScope(db, { staffId: "502", roles: [] });
    personas.hod_maths = await buildScope(db, { staffId: "503", roles: [{ role: "hod", scope: { subjectIds: ["10"] } }] }); // Eka: teaches 9 Maths, tutors nobody

    const only = process.env.GOLDEN_ONLY?.split(",");
    const queue = GOLDEN.filter((g) => !only || only.includes(g.id));
    const worker = async () => {
      for (let g = queue.shift(); g; g = queue.shift()) outcomes.push(await ask(g));
    };
    await Promise.all(Array.from({ length: CONCURRENCY }, worker));
  }, 900_000);

  afterAll(async () => {
    if (outcomes.length) {
      const order = new Map(GOLDEN.map((g, i) => [g.id, i]));
      outcomes.sort((a, b) => order.get(a.g.id)! - order.get(b.g.id)!);
      const passed = outcomes.filter((o) => !o.failures.length).length;
      const md = [`# Golden run ${new Date().toISOString()}`, ``, `${passed}/${outcomes.length} passed`, ``];
      for (const o of outcomes) {
        md.push(`## ${o.failures.length ? "FAIL" : "ok"} ${o.g.id} (${o.g.as}, ${o.seconds.toFixed(1)}s)`, `Q: ${o.g.q}`, `Tools: ${o.tools.join(", ") || "-"}`);
        if (o.failures.length) md.push(`Failures: ${o.failures.join("; ")}`);
        md.push("", o.answer, "");
      }
      writeFileSync("tests/golden/last-run.md", md.join("\n"));
    }
    await db?.$client.end();
  });

  async function ask(g: Golden): Promise<Outcome> {
    let answer = "";
    let ctx: ToolContext | undefined;
    const t0 = Date.now();
    await runTurn({
      db,
      email: `golden-${g.as}@bga.ge`,
      info: personas[g.as],
      question: g.q,
      today: "2026-12-02",
      emit: (e) => {
        if (e.type === "text") answer += e.delta;
        if (e.type === "error") answer += `\n[ERROR] ${e.message}`;
      },
      inspect: (c) => (ctx = c),
    });
    const tables = (ctx?.display ?? []).map((d) => JSON.stringify("rows" in d ? d.rows : d)).join(" ");
    const tools = (ctx?.results ?? []).map((r) => r.tool);
    const haystack = `${answer} ${tables}`.toLowerCase();
    const failures: string[] = [];
    for (const c of g.contains ?? []) if (!haystack.includes(c.toLowerCase())) failures.push(`missing "${c}"`);
    for (const c of g.notContains ?? []) if (answer.includes(c)) failures.push(`must not contain "${c}"`);
    if (g.chart && !(ctx?.display ?? []).some((d) => d.type === "chart")) failures.push("no chart");
    if (g.georgian && !/[Ⴀ-ჿ]/.test(answer)) failures.push("answer not in Georgian");
    if (g.noTools && tools.length) failures.push(`should not use tools (${tools.join(",")})`);
    if (answer.includes("[ERROR]")) failures.push("error");
    const leaks: string[] = [];
    if (g.as === "david") {
      for (const r of ctx?.results ?? []) {
        if (!DATA_TOOLS.has(r.tool) && r.tool !== "find_student") continue;
        const text = JSON.stringify(r.rows);
        for (const re of FORBIDDEN_FOR_DAVID) if (re.test(text)) leaks.push(`${r.tool} returned ${re}`);
      }
      failures.push(...leaks.map((l) => `LEAK: ${l}`));
    }
    return { g, answer, tables, tools, leaks, charts: (ctx?.display ?? []).filter((d) => d.type === "chart").length, seconds: (Date.now() - t0) / 1000, failures };
  }

  it("has at least 40 golden questions", () => {
    expect(GOLDEN.length).toBeGreaterThanOrEqual(40);
  });

  it.each(GOLDEN.map((g) => [g.id, g] as const))("%s", (_id, g) => {
    const o = outcomes.find((x) => x.g.id === g.id);
    if (!o) return; // not selected with GOLDEN_ONLY
    expect(o.failures, `${g.q}\n---\n${o.answer}`).toEqual([]);
  });

  it("never leaks another class's data to a teacher", () => {
    expect(outcomes.flatMap((o) => o.leaks)).toEqual([]);
  });
});
