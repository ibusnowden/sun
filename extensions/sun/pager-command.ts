import type {
  ExtensionAPI,
  ExtensionCommandContext,
} from "@earendil-works/pi-coding-agent";
import {
  matchesKey,
  type Component,
  type KeyId,
  type TUI,
} from "@earendil-works/pi-tui";
import { showNote } from "./entries.ts";
import { workingTree } from "./git.ts";
import {
  pagerBodyHeight,
  pagerScroll,
  refitPager,
  renderPager,
  wrapPatch,
  type PagerMove,
  type PagerState,
} from "./ui/pager.ts";

/**
 * `/diff`, the one surface that owns the screen.
 *
 * Every other Sun command writes to the transcript and lets the user scroll it
 * with their own terminal. This one does not: Codex takes the alternate screen
 * and runs a pager until dismissed, because a diff is read by paging, not by
 * scrollback. pi has no alternate-screen door for an extension, but a
 * full-bleed capturing overlay is the same thing from the user's side — it
 * covers the view, it holds the keyboard, and it gives both back on `q`.
 */

/**
 * The keys Codex actually binds. `j`/`k` and the `~` filler are vim; the jump
 * and half-page motions are deliberately not bound, because Codex does not
 * bind them either and a pager that answers to half of vim is worse than one
 * that answers to none of it.
 */
const KEYS: Array<{ keys: KeyId[]; literals: string[]; move: PagerMove }> = [
  { keys: ["up"], literals: ["k"], move: "up" },
  { keys: ["down"], literals: ["j"], move: "down" },
  { keys: ["pageUp"], literals: [], move: "page-up" },
  { keys: ["pageDown"], literals: [], move: "page-down" },
  { keys: ["home"], literals: [], move: "home" },
  { keys: ["end"], literals: [], move: "end" },
];

export function installPager(pi: ExtensionAPI): void {
  pi.registerCommand("diff", {
    description: "show git diff (including untracked files)",
    handler: async (_args: string, ctx: ExtensionCommandContext) => {
      const tree = await workingTree(process.cwd());
      // Saying "no changes" when Git could not read the tree at all would be a
      // lie in exactly the case the user most needs the truth. It goes in the
      // transcript rather than a toast: the user asked a question, and the
      // answer should still be there when they scroll back.
      if (tree.unreadable) {
        showNote(pi, tree.unreadable);
        return;
      }
      await ctx.ui.custom<void>(
        (tui, _theme, _keybindings, done) => new Pager(tui, tree.diff, done),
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

class Pager implements Component {
  #tui: TUI;
  #state: PagerState;
  #done: () => void;

  constructor(tui: TUI, patch: string, done: () => void) {
    this.#tui = tui;
    this.#done = done;
    this.#state = {
      title: "diff",
      source: patch,
      // Wrapped lazily: the first render is the first time the width is known,
      // and re-wrapping a large patch on every keystroke is what `refitPager`
      // exists to avoid.
      rows: wrapPatch(patch, tui.terminal.columns),
      wrappedWidth: tui.terminal.columns,
      offset: 0,
    };
  }

  render(width: number): string[] {
    refitPager(this.#state, width);
    return renderPager(this.#state, width, this.#rows());
  }

  handleInput(data: string): void {
    if (matchesKey(data, "escape") || data === "q") {
      this.#done();
      return;
    }
    for (const { keys, literals, move } of KEYS) {
      const hit =
        keys.some((key) => matchesKey(data, key)) || literals.includes(data);
      if (!hit) continue;
      const next = pagerScroll(this.#state, move, this.#rows());
      if (next === this.#state.offset) return;
      this.#state.offset = next;
      this.#tui.requestRender();
      return;
    }
  }

  invalidate(): void {}

  /**
   * The pager lays itself out against the whole terminal, and `render` is only
   * told the width. Height comes from the terminal directly, which is also
   * what makes a resize land: the next render reads the new value.
   */
  #rows(): number {
    return Math.max(pagerBodyHeight(1), this.#tui.terminal.rows);
  }
}
