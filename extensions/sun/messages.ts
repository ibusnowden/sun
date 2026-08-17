import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { glyph } from "./ui/theme.ts";

/**
 * The two markers on messages.
 *
 * The organising idea of `design/codex-ui.md` is one marker per event at column
 * 0: `›` opens a user message, `•` opens everything the agent says. Tool rows
 * get theirs from renderers Sun controls. Messages do not — pi renders user and
 * assistant Markdown with its own components, and the only hook into them is
 * this transformer, which sees the Markdown and not the lines it becomes.
 *
 * So the marker is added to the source rather than to the layout. That buys the
 * column-0 glyph, which is what the design is actually about — a transcript
 * scannable down its left edge — and gives up the continuation indent, which
 * pi's word wrap owns. It is the one place Sun's interface is approximated
 * rather than reproduced.
 *
 * Everything here is display-only. pi keeps the original text in the session
 * and in what it sends the model, so a marker can never end up in context.
 */

/**
 * Markdown where a prefix would change the meaning rather than the look: a
 * fenced block, a heading, a list, a quote, a table, raw HTML. Prefixing those
 * produces a broken block, which is worse than a missing marker.
 */
const STRUCTURAL = /^\s*(```|~~~|#{1,6}\s|[-*+]\s|\d+[.)]\s|>|\||<)/;

const MARKER = {
  user: glyph.user,
  assistant: glyph.bullet,
} as const;

export function installMessages(pi: ExtensionAPI): void {
  pi.registerMarkdownTransformer((markdown, { messageType, isStreaming }) => {
    // Thinking is not an event in the transcript's sense — it is a window onto
    // a stream, and it does not survive into scrollback.
    if (messageType === "assistant-thinking") return markdown;
    // A partial assistant message is re-transformed on every update, and a
    // marker added to a half-written first line moves as the line grows.
    if (isStreaming) return markdown;

    const marker = MARKER[messageType];
    const index = markdown.search(/\S/);
    if (index === -1) return markdown;

    const head = markdown.slice(index);
    if (head.startsWith(`${marker} `)) return markdown;
    if (STRUCTURAL.test(head)) return markdown;

    return `${markdown.slice(0, index)}${marker} ${head}`;
  });
}
