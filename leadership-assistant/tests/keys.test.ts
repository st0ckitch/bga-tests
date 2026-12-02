import { describe, expect, it } from "vitest";
import { columnsOf, detectKeyFields, keyOf, validateKeyFields } from "@/lib/bromcom/keys";

describe("key detection (fixture columns, not real Bromcom names)", () => {
  it("prefers <Singular>Id when unique", () => {
    const rows = [
      { FooId: 1, ThingId: 10, Name: "a" },
      { FooId: 2, ThingId: 11, Name: "b" },
    ];
    expect(detectKeyFields(rows, "Thing")).toEqual(["ThingId"]);
  });
  it("falls back to any unique ...Id column", () => {
    const rows = [
      { GroupId: 1, RowId: 1 },
      { GroupId: 1, RowId: 2 },
    ];
    expect(detectKeyFields(rows, "Nothing")).toEqual(["RowId"]);
  });
  it("finds a composite key from two Id columns", () => {
    const rows = [
      { AId: 1, BId: 1 },
      { AId: 1, BId: 2 },
      { AId: 2, BId: 1 },
    ];
    expect(detectKeyFields(rows, "X")).toEqual(["AId", "BId"]);
  });
  it("returns null when nothing is unique", () => {
    expect(detectKeyFields([{ Name: "a" }, { Name: "a" }], "X")).toBeNull();
    expect(detectKeyFields([], "X")).toBeNull();
  });
  it("skips columns with empty values", () => {
    expect(detectKeyFields([{ XId: null, YId: 1 }, { XId: 2, YId: 2 }], "X")).toEqual(["YId"]);
  });
  it("keyOf joins composite values and rejects empty ones", () => {
    expect(keyOf({ A: 1, B: "x" }, ["A", "B"])).toBe("1|x");
    expect(() => keyOf({ A: 1 }, ["A", "B"])).toThrow(/B/);
  });
  it("validateKeyFields reports the real columns when a configured key is missing", () => {
    expect(validateKeyFields([{ RealId: 1 }], ["GuessedId"])).toMatch(/Real columns: RealId/);
    expect(validateKeyFields([{ RealId: 1 }, { RealId: 1 }], ["RealId"])).toMatch(/not unique/);
    expect(validateKeyFields([{ RealId: 1 }], ["RealId"])).toBeNull();
  });
  it("columnsOf unions keys in first-seen order", () => {
    expect(columnsOf([{ a: 1 }, { b: 1, a: 2 }])).toEqual(["a", "b"]);
  });
});
