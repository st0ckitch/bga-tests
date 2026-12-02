/**
 * Georgian -> Latin for name search. Names are stored in Latin letters in Bromcom, so Georgian input
 * is transliterated (national romanisation, apostrophes dropped) and matched fuzzily. Letters that
 * people commonly spell two ways also produce variants (ხ kh/x, ყ q/k, თ t/th, ფ p/ph, ც ts/c, ჟ zh/j).
 */
const BASE: Record<string, string> = {
  ა: "a", ბ: "b", გ: "g", დ: "d", ე: "e", ვ: "v", ზ: "z", თ: "t", ი: "i", კ: "k", ლ: "l", მ: "m", ნ: "n", ო: "o",
  პ: "p", ჟ: "zh", რ: "r", ს: "s", ტ: "t", უ: "u", ფ: "p", ქ: "k", ღ: "gh", ყ: "q", შ: "sh", ჩ: "ch", ც: "ts", ძ: "dz",
  წ: "ts", ჭ: "ch", ხ: "kh", ჯ: "j", ჰ: "h",
};
const ALT: Record<string, string[]> = { ხ: ["x"], ყ: ["k"], თ: ["th"], ფ: ["ph"], ც: ["c"], ჟ: ["j"] };
const MAX_VARIANTS = 8;

export function hasGeorgian(s: string): boolean {
  return /[Ⴀ-ჿ]/.test(s);
}

/** Lower-case, Georgian transliterated, accents and punctuation removed, spaces collapsed. */
export function normalizeName(s: string): string {
  return toLatin(s)
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/['’`]/g, "")
    .replace(/[^a-z0-9\s-]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function toLatin(s: string): string {
  return [...s].map((ch) => BASE[ch] ?? ch).join("");
}

/** The standard transliteration first, then common alternative spellings. */
export function latinVariants(s: string): string[] {
  let out = [""];
  for (const ch of s) {
    const options = [BASE[ch] ?? ch, ...(ALT[ch] ?? [])];
    const next: string[] = [];
    for (const prefix of out) for (const o of options) if (next.length < MAX_VARIANTS) next.push(prefix + o);
    out = next;
  }
  return [...new Set(out.map(normalizeName))];
}
