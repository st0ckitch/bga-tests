/**
 * An answer's markdown as PDF content (DECISIONS.md D63), parsed with the same GFM rules as the
 * app's renderer (lib/ui/chat/Markdown.tsx) and drawn the same way: headings one size down,
 * links as plain text, raw HTML as text.
 */
import type { List, ListItem, Nodes, PhrasingContent, Root, RootContent, Table } from "mdast";
import type { Content, ContentText, CustomTableLayout } from "pdfmake/interfaces";
import remarkGfm from "remark-gfm";
import remarkParse from "remark-parse";
import { unified } from "unified";
import { grid } from "./table";
import { COLOR, inline, type InlineStyle } from "./text";

const parser = unified().use(remarkParse).use(remarkGfm);

const GAP = 5;

const QUOTE: CustomTableLayout = {
  hLineWidth: () => 0,
  vLineWidth: (i) => (i === 0 ? 2 : 0),
  vLineColor: () => COLOR.navy200,
  paddingLeft: () => 8,
  paddingRight: () => 0,
  paddingTop: () => 1,
  paddingBottom: () => 1,
};

const CODE: CustomTableLayout = {
  hLineWidth: () => 0,
  vLineWidth: () => 0,
  fillColor: () => COLOR.navy50,
  paddingLeft: () => 7,
  paddingRight: () => 7,
  paddingTop: () => 5,
  paddingBottom: () => 5,
};

/** Plain text of a node, for widths and fallbacks. */
function plainText(n: Nodes): string {
  if ("value" in n && typeof n.value === "string") return n.value;
  if ("children" in n) return (n.children as Nodes[]).map(plainText).join("");
  return "";
}

function phrasing(nodes: PhrasingContent[], style: InlineStyle = {}): ContentText[] {
  const out: ContentText[] = [];
  for (const n of nodes) {
    switch (n.type) {
      case "text":
      case "html":
        out.push(...inline(n.value, style));
        break;
      case "strong":
        out.push(...phrasing(n.children, { ...style, bold: true }));
        break;
      case "emphasis":
        out.push(...phrasing(n.children, { ...style, italics: true }));
        break;
      case "delete":
        out.push(...phrasing(n.children, { ...style, decoration: "lineThrough" }));
        break;
      case "inlineCode":
        out.push(...inline(n.value, { ...style, background: COLOR.navy50, color: COLOR.navy800 }));
        break;
      case "break":
        out.push({ text: "\n" });
        break;
      case "link":
      case "linkReference":
        // As in the app: the link text only, never a clickable address.
        out.push(...phrasing(n.children, style));
        break;
      case "image":
      case "imageReference":
        if (n.alt) out.push(...inline(n.alt, { ...style, italics: true }));
        break;
      case "footnoteReference":
        out.push(...inline(`[${n.label ?? n.identifier}]`, style));
        break;
    }
  }
  return out;
}

function paragraph(children: PhrasingContent[], margin: [number, number, number, number], prefix: ContentText[] = []): ContentText {
  return { text: [...prefix, ...phrasing(children)], margin };
}

function list(n: List, tight: boolean): Content {
  const items = n.children.map((li) => listItem(li));
  const margin: [number, number, number, number] = tight ? [0, 1, 0, 0] : [0, 0, 0, GAP];
  return n.ordered ? { ol: items, start: n.start ?? 1, markerColor: COLOR.muted, margin } : { ul: items, markerColor: COLOR.muted, margin };
}

function listItem(li: ListItem): Content {
  const mark = li.checked === true ? inline("✓ ") : li.checked === false ? inline("☐ ") : [];
  const parts: Content[] = [];
  li.children.forEach((c, i) => {
    if (c.type === "paragraph") parts.push(paragraph(c.children, [0, 0, 0, 2], i === 0 ? mark : []));
    else if (c.type === "list") parts.push(list(c, true));
    else {
      const b = block(c);
      if (b) parts.push(b);
    }
  });
  if (!parts.length) return { text: mark.length ? mark : "" };
  return parts.length === 1 ? parts[0] : { stack: parts };
}

function table(n: Table): Content {
  const rows = n.children.map((r) => r.children);
  const columns = Math.max(...rows.map((r) => r.length));
  const pad = <T,>(cells: T[], fill: T) => [...cells, ...Array(columns - cells.length).fill(fill)];
  const plain = rows.map((r) => pad(r.map((c) => plainText(c)), ""));
  const cells = rows.map((r) => pad(r.map((c) => phrasing(c.children)), [] as ContentText[]));
  return { ...grid(cells[0], cells.slice(1), pad(n.align ?? [], null), plain), margin: [0, 2, 0, GAP + 2] };
}

function block(n: RootContent): Content | null {
  switch (n.type) {
    case "paragraph":
      return paragraph(n.children, [0, 0, 0, GAP]);
    case "heading":
      return { text: phrasing(n.children, { bold: true }), fontSize: n.depth <= 2 ? 11.5 : 10.5, margin: [0, 3, 0, 3] };
    case "list":
      return list(n, false);
    case "table":
      return table(n);
    case "blockquote":
      return { table: { widths: ["*"], body: [[{ stack: blocks(n.children), color: COLOR.muted }]] }, layout: QUOTE, margin: [0, 0, 0, GAP] };
    case "code":
      return { table: { widths: ["*"], body: [[{ text: inline(n.value), fontSize: 8.5, preserveLeadingSpaces: true }]] }, layout: CODE, margin: [0, 0, 0, GAP] };
    case "html":
      return { text: inline(n.value), margin: [0, 0, 0, GAP] };
    case "thematicBreak":
      return { canvas: [{ type: "line", x1: 0, y1: 0, x2: 160, y2: 0, lineWidth: 0.6, lineColor: COLOR.line }], margin: [0, 3, 0, GAP + 3] };
    case "footnoteDefinition":
      return { stack: [{ text: inline(`[${n.label ?? n.identifier}]`), fontSize: 8, color: COLOR.muted }, ...blocks(n.children)], margin: [0, 0, 0, GAP] };
    default:
      return null;
  }
}

function blocks(nodes: RootContent[]): Content[] {
  return nodes.map(block).filter((b): b is Content => b !== null);
}

/** Markdown as a list of PDF blocks. */
export function markdownToPdf(md: string): Content[] {
  return blocks((parser.parse(md) as Root).children);
}
