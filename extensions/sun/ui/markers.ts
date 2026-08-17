import { glyph } from "./theme.ts";

/**
 * The two markers on messages.
 *
 * The organising idea of `design/codex-ui.md` is one marker per event at column
 * 0: `›` opens a user message, `•` opens everything the agent says. Tool rows
 * get theirs from renderers Sun controls. Messages do not — pi renders user and
 * assistant Markdown with its own components, and the only hook into them sees
 * the Markdown, not the lines it becomes.
 *
 * So the marker is added to the source rather than to the layout. That buys the
 * column-0 glyph, which is what the design is actually about — a transcript
 * scannable down its left edge — and gives up the continuation indent, which
 * pi's word wrap owns.
 *
 * Pure, and tested as such: it is the one place Sun's interface is approximated
 * rather than reproduced, so it is the one place worth pinning down.
 */

export type MessageKind = "user" | "assistant";

const MARKER: Record<MessageKind, string> = {
  user: glyph.user,
  assistant: glyph.bullet,
};

/**
 * Markdown where a prefix would change the meaning rather than the look: a
 * fenced block, a heading, a list, a quote, a table, raw HTML. Prefixing those
 * produces a broken block, which is worse than a missing marker.
 */
const STRUCTURAL = /^(```|~~~|#{1,6}\s|[-*+]\s|\d+[.)]\s|>|\||<)/;

export function markMessage(markdown: string, kind: MessageKind): string {
  const marker = MARKER[kind];
  const index = markdown.search(/\S/);
  if (index === -1) return markdown;

  const head = markdown.slice(index);
  // Idempotent: pi re-transforms a message on every width change, and a marker
  // added twice would walk the text right one column per resize.
  if (head.startsWith(`${marker} `)) return markdown;
  if (STRUCTURAL.test(head)) return markdown;

  return `${markdown.slice(0, index)}${marker} ${head}`;
}
