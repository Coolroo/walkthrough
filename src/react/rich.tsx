import { Fragment, createElement, type ReactNode } from "react";

/**
 * Rich text in a step: a small set of tags, never HTML. A message may hold
 * `<b>…</b>`, `<i>…</i>`, `<code>…</code>` and `<kbd>…</kbd>`, nested; each
 * becomes that element. Anything else, an unknown tag or a stray `<`, stays
 * as the characters it is, so words from a tour document can never inject
 * markup.
 */
export const RICH_TAGS = ["b", "i", "code", "kbd"] as const;
export type RichTag = (typeof RICH_TAGS)[number];

/** How each tag draws; replace any with your own element. */
export type RichRenderers = Partial<Record<RichTag, (children: ReactNode) => ReactNode>>;

type Node = string | { tag: RichTag; children: Node[] };

const OPEN = /<(b|i|code|kbd)>/y;

/** The source as a tree of text and tags; an unclosed tag stays text. */
function parse(source: string, at: number, until: RichTag | null): { nodes: Node[]; end: number } {
  const nodes: Node[] = [];
  let text = "";
  let i = at;
  while (i < source.length) {
    if (until && source.startsWith(`</${until}>`, i)) {
      if (text) nodes.push(text);
      return { nodes, end: i + until.length + 3 };
    }
    OPEN.lastIndex = i;
    const m = OPEN.exec(source);
    if (m) {
      const tag = m[1] as RichTag;
      const inner = parse(source, i + m[0].length, tag);
      if (inner.end > 0) {
        if (text) nodes.push(text);
        text = "";
        nodes.push({ tag, children: inner.nodes });
        i = inner.end;
        continue;
      }
    }
    text += source[i];
    i++;
  }
  if (until) return { nodes: [], end: -1 };
  if (text) nodes.push(text);
  return { nodes, end: i };
}

function draw(nodes: Node[], renderers: RichRenderers): ReactNode[] {
  return nodes.map((n, k) => {
    if (typeof n === "string") return n;
    const children = draw(n.children, renderers);
    const custom = renderers[n.tag];
    return createElement(
      Fragment,
      { key: k },
      custom ? custom(children) : createElement(n.tag, null, ...children),
    );
  });
}

/** `source` with its tags drawn as elements (`renderers` may replace any). */
export function renderRich(source: string, renderers: RichRenderers = {}): ReactNode {
  const { nodes } = parse(source, 0, null);
  return draw(nodes, renderers);
}

/** `source` without its tags: for titles, live regions and search. */
export function plainText(source: string): string {
  const flat = (nodes: Node[]): string =>
    nodes.map((n) => (typeof n === "string" ? n : flat(n.children))).join("");
  return flat(parse(source, 0, null).nodes);
}
