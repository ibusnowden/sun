import { createInterface } from "node:readline/promises";
import { unattended } from "../core/containment.ts";
import type {
  ApprovalHandler,
  ApprovalRequest,
  EventSink,
  ProviderObserver,
  RunResult,
} from "../core/types.ts";
import { describeCall, diffStats } from "./transcript.ts";
import { sanitizeTerminalText } from "./theme.ts";

/** Line-oriented output for CI, pipes, and `--plain`. No cursor control. */
export class PlainUI implements ApprovalHandler {
  readonly handle: EventSink = (event) => {
    switch (event.type) {
      case "model_start":
        console.log("[model] working");
        break;
      case "thinking":
        break;
      case "model_end":
        console.log(
          `[model] ${event.phase} ${event.failed ? "failed" : "done"} in ${Math.round(event.durationMs / 100) / 10}s${
            event.usage
              ? ` · ${event.usage.promptTokens} prompt / ${event.usage.completionTokens} completion tokens`
              : ""
          }`,
        );
        break;
      case "tool_start":
        console.log(
          sanitizeTerminalText(
            `[tool] ${event.call.tool} ${describeCall(event.call)} — ${event.call.rationale}`,
          ),
        );
        break;
      case "tool_end":
        console.log(
          sanitizeTerminalText(
            `[${event.result.ok ? "ok" : "failed"}] ${event.result.summary}`,
          ),
        );
        break;
      case "diff": {
        const stats = diffStats(event.patch);
        console.log(
          `[diff] ${event.files.length} file(s), +${stats.additions} -${stats.deletions}`,
        );
        break;
      }
      case "approval":
        console.log(sanitizeTerminalText(`[approval] ${event.action}`));
        break;
      case "completion_rejected":
        console.log(
          sanitizeTerminalText(`[completion] rejected: ${event.reason}`),
        );
        break;
      case "interrupted":
        console.log(sanitizeTerminalText(`[interrupted] ${event.reason}`));
        break;
    }
  };

  /** Model telemetry uses the same line-oriented event stream as tool calls. */
  readonly observer: ProviderObserver = {
    onPhaseStart: (phase) => this.handle({ type: "model_start", phase }),
    onThinking: (phase, delta) =>
      this.handle({ type: "thinking", phase, delta }),
    onPhaseEnd: (phase, info) =>
      this.handle({ type: "model_end", phase, ...info }),
  };

  async confirm(request: ApprovalRequest): Promise<boolean> {
    // Unattended, there is nobody to ask, and a denial is indistinguishable
    // from a refusal to work. `alwaysAsk` still wins: those actions leave the
    // machine, which no environment makes safe. Same rule the interactive UI
    // applies to its own auto mode.
    if (unattended() && !request.alwaysAsk) return true;
    if (!process.stdin.isTTY || !process.stdout.isTTY) return false;
    console.log(
      sanitizeTerminalText(`${request.action}\n${request.reason}`),
    );
    for (const line of request.detail ?? []) {
      console.log(sanitizeTerminalText(line));
    }
    if (request.command) {
      console.log(sanitizeTerminalText(`$ ${request.command}`));
    }
    const reader = createInterface({
      input: process.stdin,
      output: process.stdout,
    });
    const answer = await reader.question("Approve? [y/N] ");
    reader.close();
    return /^(?:y|yes)$/i.test(answer.trim());
  }

  summarize(result: RunResult): void {
    console.log(
      sanitizeTerminalText(
        `\n${result.state.toUpperCase()}: ${result.summary}`,
      ),
    );
    if (result.filesChanged.length) {
      console.log(
        sanitizeTerminalText(`Files: ${result.filesChanged.join(", ")}`),
      );
    }
  }
}
