import { CustomEditor } from "@earendil-works/pi-coding-agent";
import type { KeybindingsManager } from "@earendil-works/pi-coding-agent";
import type { EditorTheme, TUI } from "@earendil-works/pi-tui";
import { glyph, tone, visibleWidth } from "./ui/theme.ts";

/**
 * The composer.
 *
 * Codex has no boxed input: the caret line is `› ` at column 0, continuations
 * sit at column 2, and an empty editor shows a dim rotating example task. pi's
 * editor draws a rule above and below its content.
 *
 * Rather than re-implement text editing — history, kill ring, bracketed paste,
 * autocomplete, IME cursor placement, undo — this subclasses pi's editor and
 * re-frames what it produces. `borderColor` is the seam: the base class builds
 * both rules by calling it, so a border painter that returns the empty string
 * turns `"".repeat(width)` into an empty line, and the rules become blanks this
 * class can recognise and drop. Everything between them is the real content.
 *
 * The cost of that trick is the scroll indicator pi writes into the rules when
 * the input is taller than its window; Codex has no such affordance either.
 */

const PLACEHOLDERS = [
  "Implement {feature}",
  "Improve documentation in @filename",
  "Run /diff on my current changes",
  "Explain this codebase",
];

export class SunComposer extends CustomEditor {
  #placeholder = pick();

  constructor(tui: TUI, theme: EditorTheme, keybindings: KeybindingsManager) {
    super(tui, { ...theme, borderColor: () => "" }, keybindings, {
      // Column 2, so a continuation line lands under the text rather than
      // under the caret. The caret itself is written over this padding.
      paddingX: 2,
    });
  }

  /** A fresh example each time the editor empties, as Codex rotates them. */
  override handleInput(data: string): void {
    const before = this.getText();
    super.handleInput(data);
    if (before && !this.getText()) this.#placeholder = pick();
  }

  override render(width: number): string[] {
    const raw = super.render(width);
    // The first line is always the top rule, now blank. The bottom rule is the
    // blank that closes the content; anything after it is the autocomplete
    // menu, which keeps pi's own layout because it is already the right shape.
    const body = raw.slice(1);
    const close = body.findIndex((line) => line === "");
    const content = close === -1 ? body : body.slice(0, close);
    const trailing = close === -1 ? [] : body.slice(close + 1);
    if (content.length === 0) return raw;

    const first = content[0] ?? "";
    const head = this.getText()
      ? `${tone.info(glyph.user)} ${first.slice(2)}`
      : this.#withPlaceholder(first, width);

    return [head, ...content.slice(1), ...trailing];
  }

  /**
   * An empty editor is one caret and a lot of padding. Trimming the padding
   * back off leaves the caret, and the example goes after it — dim, so it
   * cannot be mistaken for text that is already typed.
   */
  #withPlaceholder(first: string, width: number): string {
    const caret = first.slice(2).replace(/\s+$/, "");
    const hint = tone.muted(this.#placeholder);
    const line = `${tone.info(glyph.user)} ${caret}${hint}`;
    return visibleWidth(line) <= width ? line : `${tone.info(glyph.user)} ${caret}`;
  }
}

function pick(): string {
  return PLACEHOLDERS[Math.floor(Math.random() * PLACEHOLDERS.length)] ?? "";
}
