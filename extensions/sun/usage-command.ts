import type { AssistantMessage } from "@earendil-works/pi-ai";
import type {
  ExtensionAPI,
  ExtensionContext,
} from "@earendil-works/pi-coding-agent";
import { matchesKey, type Component, type TUI } from "@earendil-works/pi-tui";
import { homedir } from "node:os";
import { join } from "node:path";
import {
  emptyHistory,
  loadHistory,
  recordTask,
  recordUsage,
  saveHistory,
  summarize,
  type UsageHistory,
} from "./usage.ts";
import { lines } from "./ui/component.ts";
import {
  isUsageView,
  renderActivity,
  usageFooter,
  USAGE_VIEWS,
  type UsageView,
} from "./ui/heatmap.ts";
import { emptyLedger, renderTokens } from "./ui/transcript.ts";
import type { TokenLedger } from "./ui/types.ts";

/**
 * `/usage` — what this session cost, and a year of it as a contributions grid.
 *
 * This is the one thing Sun still keeps for itself. Everything else it draws is
 * read live from pi, but a day-by-day history is precisely the thing no single
 * session can reconstruct: pi's own usage log is not exposed to an extension,
 * and a grid assembled from the current branch would show one column.
 *
 * So the split is deliberate. The *session* view is derived — summed off the
 * branch pi is actually sending, so it can never disagree with the footer. Only
 * the daily totals are written down, and losing them is a cosmetic loss rather
 * than a correctness one, which is why every write is allowed to fail quietly.
 */

/** Where the history lives: Sun's config directory, not the workspace. */
function historyDirectory(): string {
  return process.env.PI_CODING_AGENT_DIR ?? join(homedir(), ".sun", "agent");
}

export class UsageStore {
  #history: UsageHistory = emptyHistory();
  #dirty = false;
  #directory: string;

  constructor(directory = historyDirectory()) {
    this.#directory = directory;
  }

  async load(): Promise<void> {
    this.#history = await loadHistory(this.#directory);
  }

  /** Fold one finished assistant message into the day's totals. */
  record(message: AssistantMessage): void {
    this.#history = recordUsage(this.#history, {
      promptTokens: message.usage.input,
      completionTokens: message.usage.output,
      totalTokens: message.usage.input + message.usage.output,
      contextTokens: 0,
    });
    this.#dirty = true;
  }

  /** Wall time for one finished turn, which the grid reports as longest task. */
  recordTurn(durationMs: number): void {
    this.#history = recordTask(this.#history, durationMs);
    this.#dirty = true;
  }

  history(): UsageHistory {
    return this.#history;
  }

  /** Losing a token count must never take a session down. */
  async flush(): Promise<void> {
    if (!this.#dirty) return;
    this.#dirty = false;
    await saveHistory(this.#directory, this.#history).catch(() => {});
  }
}

export function installUsage(pi: ExtensionAPI, store: UsageStore): void {
  pi.registerCommand("usage", {
    description: "token activity: session, daily, weekly, cumulative",
    handler: async (args: string, ctx: ExtensionContext) => {
      const requested = args.trim().toLowerCase();
      const view: UsageView = isUsageView(requested) ? requested : "session";
      await ctx.ui.custom<void>(
        (tui, _theme, _keybindings, done) =>
          new UsagePane(tui, store, ledgerOf(ctx), view, done),
        {
          overlay: true,
          overlayOptions: {
            width: "100%",
            maxHeight: "100%",
            anchor: "center",
            margin: 0,
          },
        },
      );
    },
  });
}

/**
 * The four views are one question — where did the tokens go — so they share a
 * pane and a footer rather than being four commands the user has to remember.
 * `←`/`→` moves between them, which is what the footer row is advertising.
 */
class UsagePane implements Component {
  #tui: TUI;
  #store: UsageStore;
  #ledger: TokenLedger;
  #view: UsageView;
  #done: () => void;

  constructor(
    tui: TUI,
    store: UsageStore,
    ledger: TokenLedger,
    view: UsageView,
    done: () => void,
  ) {
    this.#tui = tui;
    this.#store = store;
    this.#ledger = ledger;
    this.#view = view;
    this.#done = done;
  }

  render(width: number): string[] {
    if (this.#view !== "session") {
      return renderActivity(this.#store.history(), this.#view, width);
    }
    return [
      ...renderTokens(
        {
          ledger: this.#ledger,
          // Per-tool cost needs a registry counting output tokens, and Sun no
          // longer owns one — pi executes the tools. The table is omitted
          // rather than filled with a number Sun would have to invent.
          tools: [],
          periods: summarize(this.#store.history()),
        },
        width,
      ),
      usageFooter("session"),
      "",
    ];
  }

  handleInput(data: string): void {
    if (matchesKey(data, "escape") || data === "q") {
      this.#done();
      return;
    }
    const step =
      matchesKey(data, "right") || data === "l"
        ? 1
        : matchesKey(data, "left") || data === "h"
          ? -1
          : 0;
    if (step === 0) return;
    const index = USAGE_VIEWS.indexOf(this.#view);
    this.#view =
      USAGE_VIEWS[(index + step + USAGE_VIEWS.length) % USAGE_VIEWS.length] ??
      "session";
    this.#tui.requestRender();
  }

  invalidate(): void {}
}

/**
 * This session's ledger, summed off the branch pi is actually sending rather
 * than accumulated separately — so it cannot drift from the footer's total.
 */
function ledgerOf(ctx: ExtensionContext): TokenLedger {
  const ledger = emptyLedger();
  ledger.contextTokens = ctx.model?.contextWindow ?? 0;
  for (const entry of ctx.sessionManager.getBranch()) {
    if (entry.type !== "message" || entry.message.role !== "assistant") continue;
    const usage = (entry.message as AssistantMessage).usage;
    ledger.calls += 1;
    ledger.promptTokens += usage.input;
    ledger.completionTokens += usage.output;
    ledger.totalTokens += usage.input + usage.output;
    ledger.peakPromptTokens = Math.max(ledger.peakPromptTokens, usage.input);
    ledger.last = {
      promptTokens: usage.input,
      completionTokens: usage.output,
      totalTokens: usage.input + usage.output,
      contextTokens: ledger.contextTokens,
    };
  }
  return ledger;
}
