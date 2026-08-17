import type {
  BashToolDetails,
  EditToolDetails,
  ExtensionAPI,
  ReadToolDetails,
} from "@earendil-works/pi-coding-agent";
import {
  createBashTool,
  createEditTool,
  createReadTool,
  createWriteTool,
} from "@earendil-works/pi-coding-agent";
import type { Component } from "@earendil-works/pi-tui";
import { lines, NOTHING } from "./ui/component.ts";
import { glyph, tone, truncate, wrap } from "./ui/theme.ts";
import { renderToolChange, renderToolEnd } from "./ui/transcript.ts";
import type { ToolCall, ToolName, ToolResult } from "./ui/types.ts";

/**
 * Sun's tool rows.
 *
 * pi draws a tool call as a boxed shell with a title and a body. Sun draws
 * `design/codex-ui.md`'s grammar instead: one bullet at column 0, the command
 * or path beside it, and its output hanging under a `└`. Registering a tool
 * with a built-in's name replaces it entirely, so each of these delegates
 * execution to pi's own implementation and supplies nothing but rendering.
 *
 * Sun has no tool code of its own any more, and that is the point: a
 * re-implemented `bash` would be a second runtime wearing the first one's name,
 * and it would drift from pi's the first time either changed.
 *
 * `renderShell: "self"` is what makes the bullets possible. Without it pi wraps
 * whatever these return in its own frame, and the transcript ends up carrying
 * two competing shapes at once.
 */

/**
 * `ls`, `find` and `grep` are not restyled: they keep pi's own shell. Codex has
 * no row for them either — its transcript reaches the filesystem through `Ran`.
 */
/** How many preview rows an unexpanded edit shows before it stops. */
const PREVIEW_ROWS = 12;

export function installTools(pi: ExtensionAPI, cwd: string): void {
  register(pi, "read", createReadTool(cwd), {
    summary: (text, details) => {
      const total = (details as ReadToolDetails | undefined)?.truncation
        ?.totalLines;
      return `Read ${total ?? text.split("\n").length} lines`;
    },
    truncated: (details) =>
      (details as ReadToolDetails | undefined)?.truncation?.truncated ?? false,
  });

  register(pi, "bash", createBashTool(cwd), {
    summary: () => "",
    truncated: (details) =>
      (details as BashToolDetails | undefined)?.truncation?.truncated ?? false,
    // The exit code is the first thing a reader looks for on a failed command,
    // and pi reports it in the result text rather than as a field.
    exitCode: (text) => {
      const match = /exit code:?\s*(\d+)/i.exec(text);
      return match ? Number(match[1]) : undefined;
    },
  });

  register(pi, "edit", createEditTool(cwd), {
    summary: () => "edited",
    // pi's edit reports a real unified patch, so the row's counter and its
    // numbered preview both come from what was actually applied rather than
    // from a diff reconstructed out of the arguments.
    metadata: (details) => ({
      patch: (details as EditToolDetails | undefined)?.patch ?? "",
    }),
  });

  register(pi, "write", createWriteTool(cwd), { summary: () => "written" });
}

/** How one tool turns a pi result into the fields the transcript reads. */
interface Adapter {
  summary(text: string, details: unknown): string;
  truncated?(details: unknown): boolean;
  exitCode?(text: string): number | undefined;
  metadata?(details: unknown): Record<string, unknown>;
}

/**
 * pi's four built-in tools are typed separately and their parameters differ.
 * Rendering does not differ: every row is `renderToolEnd` over an adapted
 * result. The loose typing is confined to this one seam rather than spread
 * across four near-identical registrations.
 */
function register(
  pi: ExtensionAPI,
  name: ToolName,
  // biome-ignore lint/suspicious/noExplicitAny: four differently-typed tools, one shape
  original: any,
  adapter: Adapter,
): void {
  pi.registerTool({
    name,
    label: name,
    description: original.description,
    parameters: original.parameters,
    renderShell: "self",

    execute: (toolCallId, params, signal, onUpdate, ctx) =>
      original.execute(toolCallId, params, signal, onUpdate, ctx),

    // Codex prints a tool row when it resolves, not when it is requested; the
    // working line covers the gap. `renderResult` owns the whole row.
    renderCall: () => NOTHING,

    renderResult(result, { expanded, isPartial }, _theme, context): Component {
      const call: ToolCall = { tool: name, input: asRecord(context.args) };
      if (isPartial) return lines(pending(call));

      const text = textOf(result.content);
      const adapted: ToolResult = {
        ok: !context.isError,
        // A failed row prints its summary as the whole explanation, so it has
        // to be the failure — "Read 1 lines" under `(failed)` is worse than
        // silence, because it reads as though something was read.
        summary: context.isError
          ? firstLine(text) || "failed"
          : adapter.summary(text, result.details),
        output: text,
        truncated: adapter.truncated?.(result.details) ?? false,
        metadata: adapter.metadata?.(result.details) ?? {},
      };
      const exitCode = adapter.exitCode?.(text);
      if (exitCode !== undefined) adapted.exitCode = exitCode;

      return lines((width) => [
        ...renderToolEnd(call, adapted, width),
        // The numbered preview is the part a reader may not want every time,
        // so a collapsed row shows the head of it and says how much is left.
        ...renderToolChange(call, adapted, width).slice(
          0,
          expanded ? undefined : PREVIEW_ROWS,
        ),
      ]);
    },
  });
}

/**
 * The row while the tool is still running.
 *
 * Codex shows nothing here and leans on its working line. Sun shows the
 * headline early, because a `bash` that takes a minute should be able to say
 * which command is taking it — the outcome still arrives with the result.
 */
function pending(call: ToolCall): (width: number) => string[] {
  const verb = call.tool === "bash" ? "Running" : "Reading";
  const target =
    call.tool === "bash"
      ? String(call.input.command ?? "")
      : String(call.input.path ?? "");
  return (width: number) =>
    wrap(`${verb} ${target}`.trim(), Math.max(4, width - 4)).map(
      (line, index) =>
        truncate(
          index === 0
            ? `${tone.running(glyph.bullet)} ${tone.muted(line)}`
            : `  ${tone.muted(glyph.continuation)} ${tone.muted(line)}`,
          width,
        ),
    );
}

function textOf(content: readonly { type: string }[]): string {
  return content
    .filter((part): part is { type: "text"; text: string } => part.type === "text")
    .map((part) => part.text)
    .join("\n");
}

function firstLine(text: string): string {
  return text.split("\n").find((line) => line.trim()) ?? "";
}

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === "object"
    ? (value as Record<string, unknown>)
    : {};
}
