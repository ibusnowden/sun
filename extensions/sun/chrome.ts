import type { AssistantMessage } from "@earendil-works/pi-ai";
import type { ExtensionContext } from "@earendil-works/pi-coding-agent";
import { lines } from "./ui/component.ts";
import { renderHeader, renderStatus } from "./ui/chrome.ts";
import { VERSION } from "./version.ts";

/**
 * The header plate and the status line.
 *
 * Both are pure renderers Sun already had; all this file does is hand pi a
 * component that calls them, and read the live values — model, workspace,
 * token total — at render time rather than at install time, so switching a
 * model with `/model` is reflected without reinstalling anything.
 */

/** The rotating tip under the header box, as Codex shows one. */
const TIPS = [
  "Press esc to interrupt a turn and keep the partial transcript.",
  "/diff opens the working tree in a pager, untracked files included.",
  "ctrl+o expands the output of the tool row you are looking at.",
  "ctrl+l opens the model selector.",
];

export function installHeader(ctx: ExtensionContext): void {
  const tip = TIPS[Math.floor(Math.random() * TIPS.length)] ?? TIPS[0];
  ctx.ui.setHeader(() =>
    lines((width) =>
      renderHeader(
        {
          name: "Sun",
          version: VERSION,
          model: modelLabel(ctx),
          repository: process.cwd(),
          ...(tip ? { tip } : {}),
        },
        width,
      ),
    ),
  );
}

export function installFooter(ctx: ExtensionContext): void {
  ctx.ui.setFooter(() =>
    lines((width) =>
      renderStatus(
        {
          model: modelLabel(ctx),
          repository: process.cwd(),
          totalTokens: totalTokens(ctx),
        },
        width,
      ),
    ),
  );
}

/**
 * What the session has spent, summed off the branch pi is actually sending.
 * Sun used to keep its own ledger because it owned the provider call. It no
 * longer owns anything, and a second count would only be a chance to disagree.
 */
function totalTokens(ctx: ExtensionContext): number {
  let total = 0;
  for (const entry of ctx.sessionManager.getBranch()) {
    if (entry.type !== "message" || entry.message.role !== "assistant") continue;
    const usage = (entry.message as AssistantMessage).usage;
    total += usage.input + usage.output;
  }
  return total;
}

function modelLabel(ctx: ExtensionContext): string {
  return ctx.model?.id ?? "no model";
}
