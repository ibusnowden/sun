import { CustomEditor } from "@earendil-works/pi-coding-agent";
import type { KeybindingsManager } from "@earendil-works/pi-coding-agent";
import type { EditorTheme, TUI } from "@earendil-works/pi-tui";
import { glyph, stripAnsi, tone, visibleWidth } from "./ui/theme.ts";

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

/**
 * Continuation lines land here, under the text rather than under the caret.
 * The `› ` is written over this same padding on the first line, which is why
 * the two have to agree.
 */
const COLUMN = 2;

export class SunComposer extends CustomEditor {
  #placeholder = pick();

  constructor(tui: TUI, theme: EditorTheme, keybindings: KeybindingsManager) {
    super(tui, { ...theme, borderColor: blank }, keybindings, {
      paddingX: COLUMN,
    });
  }

  /** A fresh example each time the editor empties, as Codex rotates them. */
  override handleInput(data: string): void {
    const before = this.getText();
    super.handleInput(data);
    if (before && !this.getText()) this.#placeholder = pick();
  }

  override render(width: number): string[] {
    // Both re-asserted every frame, not once in the constructor. Installing a
    // custom editor makes pi copy its own values over these
    // (interactive-mode.js: `newEditor.borderColor = this.defaultEditor.borderColor`
    // and `newEditor.setPaddingX(this.defaultEditor.getPaddingX())`), and it
    // reassigns both again on theme, bash-mode and thinking-level changes.
    // Setting them here is the only point that survives all of it.
    //
    // Left to pi's padding, `slice(COLUMN)` below eats two characters of the
    // user's own text instead of the indent it was written for.
    this.borderColor = blank;
    if (this.getPaddingX() !== COLUMN) this.setPaddingX(COLUMN);
    const raw = super.render(width);

    // Layout is [top rule, ...content, bottom rule, ...autocomplete]. Both rules
    // are now painted to nothing, so they are the lines with no visible width —
    // which is not the same test as "is the empty string": a blank line the user
    // typed comes back padded with spaces, and matching on that would cut the
    // composer off mid-message.
    const body = raw.slice(1);
    const close = body.findIndex(isRule);
    const content = close === -1 ? body : body.slice(0, close);
    // Anything past the bottom rule is the autocomplete menu, which keeps pi's
    // own layout because it is already the right shape.
    const trailing = close === -1 ? [] : body.slice(close + 1);
    if (content.length === 0) return raw;

    const first = content[0] ?? "";
    const head = this.getText()
      ? `${tone.info(glyph.user)} ${first.slice(COLUMN)}`
      : this.#withPlaceholder(first, width);

    return [head, ...content.slice(1), ...trailing];
  }

  /**
   * An empty editor is one caret and a lot of padding. Trimming the padding
   * back off leaves the caret, and the example goes after it — dim, so it
   * cannot be mistaken for text that is already typed.
   */
  #withPlaceholder(first: string, width: number): string {
    const caret = first.slice(COLUMN).replace(/\s+$/, "");
    const hint = tone.muted(this.#placeholder);
    const line = `${tone.info(glyph.user)} ${caret}${hint}`;
    return visibleWidth(line) <= width ? line : `${tone.info(glyph.user)} ${caret}`;
  }
}

/**
 * The border painter that makes the box disappear. It returns an SGR reset
 * rather than the empty string so the rule still *exists* as a line pi can lay
 * out — it simply has no visible width, which is what `isRule` then looks for.
 */
function blank(): string {
  return "\x1b[0m";
}

/** A rule is a line with no visible content at all; a blank one has spaces. */
function isRule(line: string): boolean {
  return stripAnsi(line) === "";
}

function pick(): string {
  return PLACEHOLDERS[Math.floor(Math.random() * PLACEHOLDERS.length)] ?? "";
}
