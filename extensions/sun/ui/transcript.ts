import type {
  TokenLedger,
  ToolCall,
  ToolName,
  ToolResult,
  ToolUsage,
} from "./types.ts";
import type { PeriodTotal } from "../usage.ts";
import {
  formatCount,
  formatDuration,
  formatTokens,
  glyph,
  pad,
  tone,
  truncate,
  visibleWidth,
  wrap,
} from "./theme.ts";

/**
 * The scrollback half of the interface.
 *
 * One bullet per event at column 0, detail indented under it, and two
 * connectors — `│` for a command that wrapped, `└` for the head of its output.
 * `design/codex-ui.md` records the grammar these renderers implement.
 */

/** Continuation of a bullet: aligns under the text, not under the bullet. */
const BODY = "  ";
/** Command output and diff rows sit one step deeper still. */
const DETAIL = "    ";
/** Output lines shown before the rest is elided. */
const OUTPUT_LINES = 6;
/** Output lines kept from the tail when a command failed. */
const FAILURE_LINES = 10;

export interface DiffStats {
  additions: number;
  deletions: number;
}

/** How each tool names itself in the transcript. */
/**
 * A shell command is not a file path, and the eye should not have to read the
 * verb to tell them apart. Commands take the running colour the live footer
 * already uses for work in flight; paths stay a plain heading.
 */
function targetTone(tool: ToolName): (value: string) => string {
  return tool === "bash" ? tone.running : tone.heading;
}

const TOOL_VERB: Record<ToolName, string> = {
  read: "Read",
  edit: "Edited",
  write: "Created",
  bash: "Ran",
};

function bullet(text: string, width: number, paint = (v: string) => v): string[] {
  const body = wrap(text, Math.max(1, width - 2));
  return body.map((line, index) =>
    index === 0
      ? `${tone.muted(glyph.bullet)} ${paint(line)}`
      : `${BODY}${paint(line)}`,
  );
}

export function renderToolEnd(
  call: ToolCall,
  result: ToolResult,
  width: number,
  durationMs?: number,
): string[] {
  const verb =
    call.tool === "write" && result.metadata?.existing
      ? "Overwrote"
      : TOOL_VERB[call.tool];
  const stat = toolStat(call, result, durationMs);
  const lines = commandHeadline(
    { verb, target: describeCall(call), paint: targetTone(call.tool) },
    stat,
    result.ok,
    width,
  );

  if (!result.ok) {
    // The exit code is already on the headline, so a command only needs to
    // show what it printed. Other tools have no output, and their summary is
    // the whole explanation.
    const output = splitOutput(result.output);
    const detail =
      call.tool === "bash" && output.length > 0
        ? output.slice(-FAILURE_LINES)
        : [result.summary || "failed"];
    lines.push(
      ...outputBlock(
        detail,
        width,
        tone.failed,
        call.tool === "bash" ? output.length - FAILURE_LINES : 0,
      ),
    );
    return lines;
  }

  if (call.tool === "bash") {
    const output = splitOutput(result.output);
    lines.push(
      ...outputBlock(
        output.slice(0, OUTPUT_LINES),
        width,
        tone.muted,
        output.length - OUTPUT_LINES,
      ),
    );
  }
  if (result.truncated) {
    lines.push(`${DETAIL}${tone.muted("output truncated")}`);
  }
  return lines;
}

/**
 * The bullet line for a tool. A long command wraps onto `│` continuations so
 * the whole thing stays readable instead of being clipped to one row.
 */
/**
 * `• Ran <command> (exit 0)`.
 *
 * The bullet carries the outcome — green for success, red for failure — so a
 * scrolled-back transcript can be scanned down column 0 alone. The verb stays
 * a heading and the target takes its own colour, which is what separates a
 * shell command from a file path at a glance.
 */
function commandHeadline(
  head: { verb: string; target: string; paint: (value: string) => string },
  stat: string,
  ok: boolean,
  width: number,
): string[] {
  const headline = head.target ? `${head.verb} ${head.target}` : head.verb;
  const suffix = stat ? ` (${stat})` : "";
  // Continuation rows carry a four-column prefix, so the text is wrapped to
  // fit the deeper of the two indents rather than the shallower one.
  const available = Math.max(4, width - 4 - visibleWidth(suffix));
  const wrapped = wrap(headline, available);
  const first = wrapped[0] ?? "";
  const rest = wrapped.slice(1);
  const marker = ok ? tone.ok(glyph.bullet) : tone.failed(glyph.bullet);
  // The verb opens the first row; whatever follows it on that row is target.
  const verb = first.slice(0, head.verb.length);
  const target = first.slice(head.verb.length);

  return [
    truncate(
      `${marker} ${tone.heading(verb)}${head.paint(target)}${rest.length === 0 ? suffix : ""}`,
      width,
    ),
    ...rest.map((line, index) =>
      truncate(
        `${BODY}${tone.muted(glyph.continuation)} ${head.paint(line)}${
          index === rest.length - 1 ? suffix : ""
        }`,
        width,
      ),
    ),
  ];
}

/**
 * A command's output. The first line takes the corner; the rest align under it
 * with plain spaces, which is what makes `└` read as a corner and not a list
 * bullet.
 */
function outputBlock(
  lines: string[],
  width: number,
  paint: (value: string) => string,
  hidden: number,
): string[] {
  const inner = Math.max(1, width - DETAIL.length);
  const rendered = lines
    .filter((line) => line.trim())
    .map((line) => truncate(line.replace(/\t/g, "  "), inner));
  if (rendered.length === 0) return [];
  const block = rendered.map((line, index) =>
    index === 0
      ? `${BODY}${tone.muted(glyph.corner)} ${paint(line)}`
      : `${DETAIL}${paint(line)}`,
  );
  if (hidden > 0) {
    block.push(
      `${DETAIL}${tone.muted(`${glyph.ellipsis} +${hidden} line${hidden === 1 ? "" : "s"}`)}`,
    );
  }
  return block;
}

function splitOutput(output: string): string[] {
  return output.split("\n").filter((line) => line.trim());
}

/** The parenthesised stat after a tool headline. */
function toolStat(
  call: ToolCall,
  result: ToolResult,
  durationMs?: number,
): string {
  if (!result.ok) {
    return result.exitCode === undefined ? "failed" : `exit ${result.exitCode}`;
  }
  if (call.tool === "read") {
    const count = /Read\s+(\d+)\s+line/i.exec(result.summary)?.[1];
    return count ? `${count} lines` : "";
  }
  if (call.tool === "edit" || call.tool === "write") {
    // Counted on the patch the tool actually applied, so the headline agrees
    // with the rows printed underneath it. A tool that reports no patch is
    // still worth a count, so `write` falls back to what it was handed.
    const patch = String(result.metadata?.patch ?? "");
    if (patch) return changeCounter(diffStats(patch));
    const added = String(call.input.content ?? "").split("\n").length;
    return `${tone.added(`+${added}`)} ${tone.removed("-0")}`;
  }
  return durationMs !== undefined && durationMs >= 1_000
    ? formatDuration(durationMs)
    : "";
}

export function describeCall(call: ToolCall): string {
  if (call.tool === "read") {
    // `offset` and `limit` are the tool's own vocabulary; the transcript says
    // what a reader wants, which is the span of the file that was looked at.
    const offset = Number(call.input.offset ?? 0);
    const limit = Number(call.input.limit ?? 0);
    const start = offset > 0 ? offset : limit > 0 ? 1 : 0;
    const range = start
      ? `:${start}-${limit > 0 ? start + limit - 1 : ""}`
      : "";
    return `${String(call.input.path ?? "")}${range}`;
  }
  if (call.tool === "edit" || call.tool === "write") {
    return String(call.input.path ?? "");
  }
  return String(call.input.command ?? "");
}

export function diffStats(patch: string): DiffStats {
  let additions = 0;
  let deletions = 0;
  for (const line of patch.split("\n")) {
    if (line.startsWith("+") && !line.startsWith("+++")) additions += 1;
    if (line.startsWith("-") && !line.startsWith("---")) deletions += 1;
  }
  return { additions, deletions };
}

function changeCounter(stats: DiffStats): string {
  return `${tone.added(`+${stats.additions}`)} ${tone.removed(`-${stats.deletions}`)}`;
}

interface InlineDiffEntry {
  file: string;
  kind: "added" | "removed";
  line: number;
  text: string;
}

export function renderInlineDiff(
  patch: string,
  width: number,
  maxLines = 12,
): string[] {
  if (!patch.trim() || maxLines <= 0) return [];

  const entries: InlineDiffEntry[] = [];
  let file = "";
  let oldLine = 0;
  let newLine = 0;

  for (const rawLine of patch.split("\n")) {
    const header = /^diff --git a\/(.+?) b\/(.+)$/.exec(rawLine);
    if (header) {
      file = header[2] ?? header[1] ?? "";
      continue;
    }
    const hunk = /^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@/.exec(rawLine);
    if (hunk) {
      oldLine = Number(hunk[1] ?? 0);
      newLine = Number(hunk[2] ?? 0);
      continue;
    }
    if (rawLine.startsWith("--- ") || rawLine.startsWith("+++ ")) continue;
    if (rawLine.startsWith("-") && file) {
      entries.push({ file, kind: "removed", line: oldLine, text: rawLine.slice(1) });
      oldLine += 1;
      continue;
    }
    if (rawLine.startsWith("+") && file) {
      entries.push({ file, kind: "added", line: newLine, text: rawLine.slice(1) });
      newLine += 1;
      continue;
    }
    if (rawLine.startsWith(" ")) {
      oldLine += 1;
      newLine += 1;
    }
  }

  if (entries.length === 0) {
    return patch
      .split("\n")
      .filter((line) => line.trim())
      .slice(0, maxLines)
      .map(
        (line) =>
          `${DETAIL}${tone.muted(truncate(line.replace(/\t/g, "  "), Math.max(1, width - 4)))}`,
      );
  }

  const selected = selectDiffEntries(entries, maxLines);
  const numberWidth = Math.min(
    6,
    Math.max(1, ...selected.map((entry) => String(entry.line).length)),
  );
  const lines: string[] = [];
  let previousFile = "";

  for (const entry of selected) {
    if (entry.file !== previousFile && entries.some((other) => other.file !== entry.file)) {
      lines.push(
        `${DETAIL}${tone.heading(truncate(entry.file, Math.max(1, width - 4)))}`,
      );
      previousFile = entry.file;
    }
    lines.push(renderInlineDiffEntry(entry, numberWidth, width));
  }

  const hidden = entries.length - selected.length;
  if (hidden > 0) {
    lines.push(
      `${DETAIL}${tone.muted(`${glyph.ellipsis} +${hidden} changed line${hidden === 1 ? "" : "s"}`)}`,
    );
  }
  return lines;
}

/**
 * A replacement lists every removed line before every added one, so a plain
 * head of the list would show only deletions. Split the budget instead: the
 * preview of a large rewrite has to include the code that replaced the old.
 */
function selectDiffEntries(
  entries: InlineDiffEntry[],
  maxLines: number,
): InlineDiffEntry[] {
  if (entries.length <= maxLines) return entries;
  const removed = entries.filter((entry) => entry.kind === "removed");
  const added = entries.filter((entry) => entry.kind === "added");
  if (removed.length === 0 || added.length === 0) {
    return entries.slice(0, maxLines);
  }
  const removedBudget = Math.min(removed.length, Math.floor(maxLines / 2));
  const kept = new Set<InlineDiffEntry>([
    ...removed.slice(0, removedBudget),
    ...added.slice(0, maxLines - removedBudget),
  ]);
  return entries.filter((entry) => kept.has(entry));
}

/**
 * The numbered preview under an `edit` or `write` row.
 *
 * A patch on the result is authoritative: it is what the tool actually applied,
 * line numbers included, so it needs no reconstruction. `write` has no patch to
 * report — the file is new or wholly replaced — so one is synthesised from the
 * content it was handed, which is exactly as true and is what makes a created
 * file show its opening lines rather than nothing at all.
 */
export function renderToolChange(
  call: ToolCall,
  result: ToolResult,
  width: number,
): string[] {
  if (!result.ok || (call.tool !== "edit" && call.tool !== "write")) return [];
  const path = String(call.input.path ?? "");
  if (!path) return [];

  const patch = String(result.metadata?.patch ?? "");
  if (patch) return renderInlineDiff(patch, width);
  if (call.tool !== "write") return [];

  const newLines = String(call.input.content ?? "").split("\n");
  return renderInlineDiff(
    [
      `diff --git a/${path} b/${path}`,
      "--- /dev/null",
      `+++ b/${path}`,
      `@@ -0,0 +1,${newLines.length} @@`,
      ...newLines.map((line) => `+${line}`),
    ].join("\n"),
    width,
  );
}

function renderInlineDiffEntry(
  entry: InlineDiffEntry,
  numberWidth: number,
  width: number,
): string {
  const sign = entry.kind === "added" ? "+" : "-";
  const paint = entry.kind === "added" ? tone.added : tone.removed;
  const number = String(entry.line).padStart(numberWidth);
  const prefix = `${DETAIL}${tone.muted(number)} ${paint(sign)}`;
  const available = width - DETAIL.length - numberWidth - 2;
  if (available <= 0) return truncate(`${DETAIL}${number} ${sign}`, width);
  return `${prefix}${paint(truncate(entry.text.replace(/\t/g, "  "), available))}`;
}

export function renderNote(message: string, width: number): string[] {
  return bullet(message, width, tone.muted);
}

export function renderError(message: string, width: number): string[] {
  return ["", ...bullet(message, width, tone.failed), ""];
}

function renderRows(rows: Array<[string, string]>, width: number): string[] {
  const labelWidth = Math.max(0, ...rows.map(([label]) => label.length));
  return rows.flatMap(([label, value]) => {
    const prefix = `${BODY}${pad(label, labelWidth)}  `;
    const available = width - visibleWidth(prefix);
    if (available >= 8) {
      const body = wrap(value, available);
      return body.map((line, index) =>
        index === 0
          ? `${BODY}${tone.heading(pad(label, labelWidth))}  ${tone.muted(line)}`
          : `${" ".repeat(visibleWidth(prefix))}${tone.muted(line)}`,
      );
    }
    return [
      `${BODY}${tone.heading(label)}`,
      ...wrap(value, Math.max(1, width - 4)).map(
        (line) => `${DETAIL}${tone.muted(line)}`,
      ),
    ];
  });
}

export function emptyLedger(): TokenLedger {
  return {
    calls: 0,
    promptTokens: 0,
    completionTokens: 0,
    totalTokens: 0,
    last: null,
    peakPromptTokens: 0,
    contextTokens: 0,
  };
}

/**
 * What the session has spent. The context line reports the peak prompt rather
 * than the running total, because the window is what a long session actually
 * runs out of, and only the prompt counts against it.
 */
export interface TokenView {
  ledger: TokenLedger;
  /** Per-tool cost for the session, heaviest first. */
  tools: ToolUsage[];
  /** Cross-session totals, or null when nothing is persisted. */
  periods: { week: PeriodTotal; month: PeriodTotal } | null;
}

export function renderTokens(view: TokenView, width: number): string[] {
  const { ledger } = view;
  if (ledger.calls === 0 && view.tools.length === 0) {
    const periods = view.periods ? periodRows(view.periods) : [];
    if (periods.length === 0) {
      return renderNote(
        "No model calls yet, so there is nothing to count.",
        width,
      );
    }
    return [
      "",
      `${BODY}${tone.heading("Tokens")}`,
      "",
      ...renderRows(
        [["session", "nothing spent yet"], ...periods],
        width,
      ),
      "",
    ];
  }

  const rows: Array<[string, string]> = [];
  if (ledger.calls > 0) {
    rows.push([
      "session",
      `${formatTokens(ledger.totalTokens)} over ${formatCount(ledger.calls, "model call")}` +
        ` · ${formatTokens(ledger.promptTokens)} in, ${formatTokens(ledger.completionTokens)} out`,
    ]);
  }

  if (ledger.last) {
    rows.push([
      "last call",
      `${formatTokens(ledger.last.totalTokens)} · ${formatTokens(ledger.last.promptTokens)} in, ${formatTokens(ledger.last.completionTokens)} out`,
    ]);
  }
  if (ledger.calls > 0) {
    rows.push([
      "average",
      `${formatTokens(Math.round(ledger.totalTokens / ledger.calls))} per call`,
    ]);
  }

  if (ledger.contextTokens > 0) {
    const share = Math.min(
      100,
      Math.round((ledger.peakPromptTokens / ledger.contextTokens) * 100),
    );
    rows.push([
      "context",
      `${formatTokens(ledger.peakPromptTokens)} peak prompt of ${formatTokens(ledger.contextTokens)} (${share}%)`,
    ]);
  }

  rows.push(...periodRows(view.periods));

  const lines = [
    "",
    `${BODY}${tone.heading("Tokens")}`,
    "",
    ...renderRows(rows, width),
  ];

  if (view.tools.length > 0) {
    // Tool output is fed straight back into the next prompt, so this is where
    // a context window actually goes.
    lines.push(
      "",
      `${BODY}${tone.heading("By tool")}`,
      "",
      ...renderRows(
        view.tools.map((tool): [string, string] => [
          tool.tool,
          describeToolUsage(tool),
        ]),
        width,
      ),
    );
  }

  lines.push("");
  return lines;
}

function periodRows(
  periods: { week: PeriodTotal; month: PeriodTotal } | null,
): Array<[string, string]> {
  if (!periods) return [];
  const rows: Array<[string, string]> = [];
  for (const [label, period] of [
    ["this week", periods.week],
    ["this month", periods.month],
  ] as const) {
    if (period.calls === 0) continue;
    rows.push([
      label,
      `${formatTokens(period.totalTokens)} over ${formatCount(period.activeDays, "day")}` +
        ` · ${formatCount(period.calls, "call")} since ${period.since}`,
    ]);
  }
  return rows;
}

function describeToolUsage(tool: ToolUsage): string {
  const parts = [
    `${formatTokens(tool.outputTokens)} from ${formatCount(tool.calls, "call")}`,
  ];
  if (tool.failures > 0) parts.push(`${tool.failures} failed`);
  if (tool.truncated > 0) parts.push(`${tool.truncated} truncated`);
  return parts.join(" · ");
}

/** One row of the help screen: the command and what it does. */
export interface HelpCommand {
  name: string;
  description: string;
}

/**
 * `/help`.
 *
 * The commands come from pi's registry rather than from a list kept here. A
 * second list is a list that goes stale the first time a command is added or
 * renamed, and a help screen that lies is worse than one that is short.
 *
 * That registry holds extension commands only — pi's built-ins are not exposed
 * to an extension — so the list says where the rest are instead of guessing at
 * them.
 */
export function renderHelp(commands: HelpCommand[], width: number): string[] {
  return [
    "",
    `${BODY}${tone.heading("Commands")}`,
    "",
    ...renderRows(
      commands.map((command): [string, string] => [
        `/${command.name}`,
        command.description,
      ]),
      width,
    ),
    "",
    ...bullet("Press / for pi's own commands: model, new, resume, compact, theme, and the rest.", width, tone.muted),
    "",
    `${BODY}${tone.heading("Keys")}`,
    "",
    ...renderRows(
      [
        ["enter", "send a task, or queue steering while Sun works"],
        ["shift+enter", "insert a newline in the editor"],
        ["@", "complete a workspace path"],
        ["tab", "accept the highlighted completion"],
        ["esc", "interrupt the run"],
        ["ctrl+c", "clear the editor"],
        ["ctrl+d", "exit when the editor is empty"],
        ["ctrl+o", "expand or collapse tool output"],
        ["ctrl+l", "open the model selector"],
        ["↑ ↓", "browse input history, or move in a menu"],
      ],
      width,
    ),
    "",
  ];
}
