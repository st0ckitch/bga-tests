/**
 * Fonts for PDF exports (DECISIONS.md D63), kept in assets/fonts. Noto Sans for Latin and Cyrillic,
 * Noto Sans Georgian for Georgian, DejaVu Sans for the symbols the other two lack (arrows, ≥, ✓).
 * These match the app's own font list, which falls back to Noto Sans and Noto Sans Georgian.
 * pdfmake uses one font per piece of text, so text is split into runs, each in the first font that
 * has its characters. A character no font has (most emoji) is dropped rather than drawn as a box.
 */
import fs from "node:fs";
import path from "node:path";
import { create, type Font } from "fontkit";

export const FONT_DIR = path.join(process.cwd(), "assets", "fonts");

/** pdfmake font families: file names for normal, bold, italics, bold italics. */
const FILES = {
  NotoSans: ["NotoSans-Regular.ttf", "NotoSans-Bold.ttf", "NotoSans-Italic.ttf", "NotoSans-Bold.ttf"],
  NotoSansGeorgian: ["NotoSansGeorgian-Regular.ttf", "NotoSansGeorgian-Bold.ttf", "NotoSansGeorgian-Regular.ttf", "NotoSansGeorgian-Bold.ttf"],
  DejaVuSans: ["DejaVuSans.ttf", "DejaVuSans-Bold.ttf", "DejaVuSans.ttf", "DejaVuSans-Bold.ttf"],
} as const;

export type Family = keyof typeof FILES;
export const BASE_FONT: Family = "NotoSans";
/** The order fonts are tried in for a character. */
const ORDER: Family[] = ["NotoSans", "NotoSansGeorgian", "DejaVuSans"];

type FontFiles = { normal: Buffer; bold: Buffer; italics: Buffer; bolditalics: Buffer };
let loaded: { families: Record<Family, FontFiles>; faces: Record<Family, Font> } | null = null;

function load() {
  if (loaded) return loaded;
  const cache = new Map<string, Buffer>();
  const read = (name: string) => {
    let b = cache.get(name);
    if (!b) cache.set(name, (b = fs.readFileSync(path.join(FONT_DIR, name))));
    return b;
  };
  const families = {} as Record<Family, FontFiles>;
  const faces = {} as Record<Family, Font>;
  for (const f of ORDER) {
    const [normal, bold, italics, bolditalics] = FILES[f].map(read);
    families[f] = { normal, bold, italics, bolditalics };
    faces[f] = create(normal);
  }
  loaded = { families, faces };
  return loaded;
}

/** The font definitions for pdfmake, as buffers (no file paths, so pdfmake needs no file access). */
export function pdfFonts(): Record<Family, FontFiles> {
  return load().families;
}

/** Emoji the assistant might use, as characters the fonts have. */
const EMOJI: [RegExp, string][] = [
  [/[✅✔☑]/gu, "✓"],
  [/[❌✖❎]/gu, "✗"],
  [/[🔴🟠🟡🟢🔵🟣⚫⚪]/gu, "●"],
  [/⬆/gu, "↑"],
  [/⬇/gu, "↓"],
  [/➡/gu, "→"],
  [/⬅/gu, "←"],
];

/** Emoji swapped for plain symbols; variation selectors and joiners dropped. */
export function plainSymbols(s: string): string {
  let out = s;
  for (const [re, to] of EMOJI) out = out.replace(re, to);
  return out.replace(/[\uFE0E\uFE0F\u200D]/g, "");
}

const pick = new Map<number, Family | null>();
function familyFor(cp: number): Family | null {
  let f = pick.get(cp);
  if (f === undefined) {
    const { faces } = load();
    f = ORDER.find((name) => faces[name].hasGlyphForCodePoint(cp)) ?? null;
    pick.set(cp, f);
  }
  return f;
}

function has(family: Family, cp: number): boolean {
  return load().faces[family].hasGlyphForCodePoint(cp);
}

export interface Run {
  text: string;
  font: Family;
}

/**
 * Text split into runs by font. Spaces, digits and punctuation stay in the run they follow when
 * its font has them, so a Georgian sentence is one run, not one per word.
 */
export function fontRuns(text: string): Run[] {
  const out: Run[] = [];
  for (const ch of plainSymbols(text)) {
    const cp = ch.codePointAt(0)!;
    if (ch === "\n" || ch === "\t") {
      if (out.length) out[out.length - 1].text += ch;
      else out.push({ text: ch, font: BASE_FONT });
      continue;
    }
    const last = out[out.length - 1];
    if (last && /[\s\p{P}\p{S}\p{N}]/u.test(ch) && has(last.font, cp)) {
      last.text += ch;
      continue;
    }
    const font = familyFor(cp);
    if (!font) continue;
    if (last && last.font === font) last.text += ch;
    else out.push({ text: ch, font });
  }
  return out;
}

const advance = new Map<string, number>();
/** Width of one character in a font, in em. */
function em(font: Family, cp: number): number {
  const key = `${font}:${cp}`;
  let w = advance.get(key);
  if (w === undefined) {
    const face = load().faces[font];
    advance.set(key, (w = face.glyphForCodePoint(cp).advanceWidth / face.unitsPerEm));
  }
  return w;
}

/** About how wide text is at a font size, in points (regular weight, no kerning): for layout decisions. */
export function measure(text: string, fontSize: number): number {
  let total = 0;
  for (const run of fontRuns(text)) for (const ch of run.text) total += em(run.font, ch.codePointAt(0)!);
  return total * fontSize;
}
