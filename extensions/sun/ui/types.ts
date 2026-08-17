/**
 * The shapes the renderers draw.
 *
 * These used to live in `src/core/types.ts` and describe what Sun's own agent
 * loop produced. Sun no longer has an agent loop — pi runs the turn — so what
 * survives here is only the vocabulary the transcript needs to draw a row.
 * `extensions/sun/tools.ts` adapts pi's tool calls and results into these.
 *
 * Keeping the renderers on their own types rather than importing pi's is
 * deliberate: they stay pure, testable without a session, and unaffected when
 * pi changes the shape of a tool result underneath them.
 */

/**
 * The tools Sun draws a row for. `publish` and `fetch` are gone with the old
 * runtime; anything pi runs that is not in this list falls back to a generic
 * row rather than being given a verb it has not earned.
 */
export type ToolName = "read" | "edit" | "write" | "bash";

export interface ToolCall {
  tool: ToolName;
  input: Record<string, unknown>;
}

export interface ToolResult {
  ok: boolean;
  summary: string;
  output: string;
  exitCode?: number;
  truncated?: boolean;
  metadata?: Record<string, unknown>;
}
