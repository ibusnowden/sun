import { describe, expect, test } from "bun:test";
import { markMessage } from "../extensions/sun/ui/markers.ts";

/**
 * `design/codex-ui.md`: `›` opens a user message, `•` opens everything the
 * agent says. These are the only two markers Sun cannot draw itself — pi
 * renders both message kinds — so they are added to the Markdown source, and
 * this is where that approximation is held to its rules.
 */

describe("message markers", () => {
  test("each message kind takes its own marker", () => {
    expect(markMessage("refactor the config loader", "user")).toBe(
      "› refactor the config loader",
    );
    expect(markMessage("Done.", "assistant")).toBe("• Done.");
  });

  test("leading whitespace is kept, so the marker lands where the text did", () => {
    expect(markMessage("\n\nDone.", "assistant")).toBe("\n\n• Done.");
  });

  test("marking twice changes nothing", () => {
    // pi re-transforms every message on a width change. A marker added again
    // each time would walk the text one column right per resize.
    const once = markMessage("Done.", "assistant");
    expect(markMessage(once, "assistant")).toBe(once);
  });

  test("a message that opens with a block gets no marker", () => {
    // Prefixing these breaks the block, which is worse than a missing marker:
    // a fence stops being a fence, a heading stops being a heading.
    for (const opener of [
      "```ts\nconst x = 1\n```",
      "# Heading",
      "- first\n- second",
      "1. first",
      "> quoted",
      "| a | b |",
      "<div>",
    ]) {
      expect(markMessage(opener, "assistant")).toBe(opener);
    }
  });

  test("prose that merely contains a fence still gets its marker", () => {
    expect(markMessage("Here is the fix:\n\n```ts\nx\n```", "assistant")).toBe(
      "• Here is the fix:\n\n```ts\nx\n```",
    );
  });

  test("an empty message is left alone", () => {
    expect(markMessage("", "user")).toBe("");
    expect(markMessage("   \n ", "user")).toBe("   \n ");
  });
});
