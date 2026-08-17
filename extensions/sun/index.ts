import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { installFooter, installHeader } from "./chrome.ts";
import { SunComposer } from "./composer.ts";
import { installEntries, showHelp } from "./entries.ts";
import { installMessages } from "./messages.ts";
import { installPager } from "./pager-command.ts";
import { installTools } from "./tools.ts";
import { installWorking } from "./working.ts";

/**
 * Sun.
 *
 * Sun used to be a whole agent: its own turn loop, its own OpenAI-compatible
 * provider, its own tool registry, its own sandbox, its own key decoder and
 * frame differ, its own goal loop and plan mode. None of that is here. pi is
 * the agent; Sun is what it looks like.
 *
 * So this file installs renderers and nothing else. Sun holds no state that
 * outlives a render, persists nothing, enforces no policy, and never starts a
 * turn. Every value it draws — the model, the token total, the working tree —
 * is read at render time from pi or from the workspace, because a second copy
 * of a fact is only ever a chance to disagree with the first.
 *
 * pi never learns it is wearing another product's face. Every hook below is a
 * published extension point, so upgrading pi upgrades Sun, and `~/.pi/agent` is
 * untouched: `bin/sun` points `$PI_CODING_AGENT_DIR` somewhere else, which is
 * all it takes to be a separate product.
 */

export default function sun(pi: ExtensionAPI): void {
  installEntries(pi);
  installTools(pi, process.cwd());
  installMessages(pi);
  installWorking(pi);
  installPager(pi);

  pi.registerCommand("help", {
    description: "show Sun's commands and keys",
    handler: async () => showHelp(pi),
  });

  pi.on("session_start", async (_event, ctx) => {
    // Guarded rather than assumed: the same extension loads under `-p`, RPC
    // and JSON modes, where there is no terminal to draw on at all.
    if (ctx.mode !== "tui") return;

    installHeader(ctx);
    installFooter(ctx);
    ctx.ui.setEditorComponent(
      (tui, theme, keybindings) => new SunComposer(tui, theme, keybindings),
    );
    ctx.ui.setTitle("sun");
  });
}
