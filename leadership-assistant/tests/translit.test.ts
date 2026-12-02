import { describe, expect, it } from "vitest";
import { hasGeorgian, latinVariants, normalizeName, toLatin } from "@/lib/data/translit";

describe("Georgian to Latin", () => {
  it("uses the national romanisation without apostrophes", () => {
    expect(toLatin("ნინო ბერიძე")).toBe("nino beridze");
    expect(normalizeName("ლუკა წიკლაური")).toBe("luka tsiklauri");
    expect(normalizeName("ჭავჭავაძე")).toBe("chavchavadze");
    expect(normalizeName("შალვა ღლონტი")).toBe("shalva ghlonti");
  });

  it("offers common alternative spellings", () => {
    const v = latinVariants("ხატია");
    expect(v[0]).toBe("khatia");
    expect(v).toContain("xatia");
    expect(latinVariants("ყიფიანი")).toEqual(expect.arrayContaining(["qipiani", "kipiani", "qiphiani"]));
  });

  it("keeps Latin input and limits variants", () => {
    expect(latinVariants("Nino Beridze")).toEqual(["nino beridze"]);
    expect(latinVariants("ხხხხხხხხხხ").length).toBeLessThanOrEqual(8);
    expect(hasGeorgian("Nino")).toBe(false);
    expect(hasGeorgian("ნინო")).toBe(true);
  });
});
