import { describe, expect, test } from "bun:test";
import {
  middleTruncatePath,
  renderHeader,
  renderStatus,
} from "../extensions/sun/ui/chrome.ts";
import {
  sanitizeTerminalText,
  setColorEnabled,
  stripAnsi,
  visibleWidth,
  wrap,
} from "../extensions/sun/ui/theme.ts";
import {
  describeCall,
  renderInlineDiff,
  renderToolChange,
  renderToolEnd,
} from "../extensions/sun/ui/transcript.ts";

setColorEnabled(true);

const plain = (lines: string[]): string => stripAnsi(lines.join("\n"));

describe("Codex UI contract", () => {
  test("the header is a content-sized box with model and directory rows", () => {
    const lines = renderHeader(
      {
        name: "Sun",
        version: "0.1.0",
        model: "glm-5.2",
        repository: "/project/inniang/sun",
        tip: "Type @ to complete a workspace path.",
      },
      100,
    );
    const text = plain(lines);

    expect(text).toContain("╭");
    expect(text).toContain("│ >_ Sun (v0.1.0)");
    expect(text).toContain("model:     glm-5.2   /model to change");
    expect(text).toContain("directory: /project/inniang/sun");
    expect(text).toContain("  Tip: Type @ to complete a workspace path.");

    // Sized to its content, not to the terminal.
    const top = lines.find((line) => line.includes("╭")) ?? "";
    expect(visibleWidth(top)).toBeLessThan(100);
  });

  test("an update notice replaces the rotating tip under the header", () => {
    const text = plain(
      renderHeader(
        {
          name: "Sun",
          version: "0.1.0",
          model: "glm-5.2",
          repository: "/project/inniang/sun",
          notice: "Update available: 0.1.0 → 0.2.0. Run `sun update`.",
          tip: "Type @ to complete a workspace path.",
        },
        100,
      ),
    );

    expect(text).toContain("Update available: 0.1.0 → 0.2.0");
    expect(text).not.toContain("Tip:");
  });

  test("tool blocks name the action and carry their stat in parentheses", () => {
    const first = (lines: string[]): string => plain(lines).split("\n")[0] ?? "";

    expect(
      first(
        renderToolEnd(
          { tool: "read", input: { path: "src/config.ts" } },
          { ok: true, summary: "Read 84 line(s) from src/config.ts", output: "" },
          80,
        ),
      ),
    ).toBe("• Read src/config.ts (84 lines)");

    expect(
      first(
        renderToolEnd(
          {
            tool: "write",
           
            input: { path: "src/schema.ts", content: "a\nb\nc" },
          },
          { ok: true, summary: "Created src/schema.ts", output: "" },
          80,
        ),
      ),
    ).toBe("• Created src/schema.ts (+3 -0)");

    expect(
      first(
        renderToolEnd(
          {
            tool: "write",
           
            input: { path: "src/schema.ts", content: "a" },
          },
          {
            ok: true,
            summary: "Overwrote src/schema.ts",
            output: "",
            metadata: { existing: true },
          },
          80,
        ),
      ),
    ).toBe("• Overwrote src/schema.ts (+1 -0)");
  });

  test("command output hangs off a corner, then aligns under it", () => {
    const lines = plain(
      renderToolEnd(
        { tool: "bash", input: { command: "ls" } },
        { ok: true, summary: "", output: "first\nsecond\nthird" },
        80,
      ),
    ).split("\n");

    expect(lines[0]).toBe("• Ran ls");
    expect(lines[1]).toBe("  └ first");
    expect(lines[2]).toBe("    second");
    expect(lines[3]).toBe("    third");
  });

  test("a long command wraps onto continuation bars", () => {
    const command = `node -e "${"x".repeat(120)}"`;
    const lines = plain(
      renderToolEnd(
        { tool: "bash", input: { command } },
        { ok: true, summary: "", output: "" },
        60,
      ),
    ).split("\n");

    expect(lines[0]).toStartWith("• Ran ");
    expect(lines[1]).toStartWith("  │ ");
    expect(lines.every((line) => visibleWidth(line) <= 60)).toBeTrue();
  });

  test("a failed command shows the tail of its output, not a duplicated code", () => {
    const output = Array.from({ length: 30 }, (_, i) => `line ${i}`).join("\n");
    const text = plain(
      renderToolEnd(
        { tool: "bash", input: { command: "bun test" } },
        { ok: false, summary: "Command exited with code 1", output, exitCode: 1 },
        80,
        2_400,
      ),
    );

    expect(text).toContain("• Ran bun test (exit 1)");
    expect(text).toContain("line 29");
    expect(text).not.toContain("Command exited with code 1");
  });

  test("a failing non-command tool reports its own summary", () => {
    const text = plain(
      renderToolEnd(
        { tool: "edit", input: { path: "a.ts", oldText: "x", newText: "y" } },
        { ok: false, summary: "Expected 1 exact match(es), found 0", output: "" },
        80,
      ),
    );

    expect(text).toContain("• Edited a.ts (failed)");
    expect(text).toContain("└ Expected 1 exact match(es), found 0");
  });

  test("elided output is counted", () => {
    const output = Array.from({ length: 20 }, (_, i) => `line ${i}`).join("\n");
    expect(
      plain(
        renderToolEnd(
          { tool: "bash", input: { command: "ls" } },
          { ok: true, summary: "", output },
          80,
        ),
      ),
    ).toContain("… +14 lines");
  });

});

describe("diffs", () => {
  test("inline diffs number each row and sit at output depth", () => {
    const patch = [
      "diff --git a/src/config.ts b/src/config.ts",
      "--- a/src/config.ts",
      "+++ b/src/config.ts",
      "@@ -40,2 +40,2 @@",
      " context",
      "-const timeout = 1_000",
      "+const timeout = 60_000",
    ].join("\n");

    const body = plain(renderInlineDiff(patch, 80));
    expect(body).toContain("    41 -const timeout = 1_000");
    expect(body).toContain("    41 +const timeout = 60_000");

    for (const width of [12, 13, 80]) {
      expect(
        renderInlineDiff(patch, width).every(
          (line) => visibleWidth(line) <= width,
        ),
      ).toBeTrue();
    }
  });

  test("an edit previews the patch the tool actually applied", () => {
    // pi's edit tool reports a real unified patch, so the preview needs no
    // reconstruction: line numbers come from the hunk header, and the context
    // line the patch carries is not counted as a change.
    const call = { tool: "edit" as const, input: { path: "math.js" } };
    const result = {
      ok: true,
      summary: "",
      output: "",
      metadata: {
        patch: [
          "diff --git a/math.js b/math.js",
          "--- a/math.js",
          "+++ b/math.js",
          "@@ -3,1 +3,5 @@",
          " }",
          "+",
          "+export function subtract(a, b) {",
          "+  return a - b",
          "+}",
        ].join("\n"),
      },
    };

    const preview = plain(renderToolChange(call, result, 80));
    expect(preview).not.toContain("-}");
    expect(preview).toContain("    5 +export function subtract(a, b) {");

    // The headline counts the same patch the rows show.
    expect(plain(renderToolEnd(call, result, 80))).toContain(
      "• Edited math.js (+4 -0)",
    );
  });

  test("a large replacement previews both sides, not just the deletions", () => {
    const patch = [
      "diff --git a/src/config.ts b/src/config.ts",
      "--- a/src/config.ts",
      "+++ b/src/config.ts",
      "@@ -1,13 +1,15 @@",
      ...Array.from({ length: 13 }, (_, index) => `-old ${index}`),
      ...Array.from({ length: 15 }, (_, index) => `+new ${index}`),
    ].join("\n");
    const preview = plain(
      renderToolChange(
        { tool: "edit", input: { path: "src/config.ts" } },
        { ok: true, summary: "", output: "", metadata: { patch } },
        80,
      ),
    );

    expect(preview).toContain("-old 0");
    expect(preview).toContain("+new 0");
    expect(preview).toMatch(/changed lines/);
  });

  test("call descriptions stay tool-specific", () => {
    expect(
      describeCall({ tool: "bash", input: { command: "rg ttl src" } }),
    ).toBe("rg ttl src");
    expect(
      describeCall({ tool: "write", input: { path: "src/new.ts" } }),
    ).toBe("src/new.ts");
  });

});

describe("chrome helpers", () => {
  test("a path is shortened from the middle, keeping head and tail", () => {
    const short = middleTruncatePath(
      "/tmp/claude-63735/-project-inniang/dc4ef169/scratchpad/codexbox",
      40,
    );

    expect(short).toStartWith("/tmp/claude-63735/");
    expect(short).toEndWith("scratchpad/codexbox");
    expect(short).toContain("…");
    expect(visibleWidth(short)).toBeLessThanOrEqual(40);
  });

  test("a path that already fits is untouched", () => {
    expect(middleTruncatePath("/repo/src", 40)).toBe("/repo/src");
  });

  test("the token badge is dropped before the workspace is", () => {
    const narrow = plain(
      renderStatus({ model: "qwen3.8-27b", repository: "/repo", totalTokens: 96_200 }, 24),
    );

    // The badge is a reminder; the workspace is the thing you can act on
    // being wrong, so it is the one that keeps its columns.
    expect(narrow).toContain("qwen3.8-27b");
    expect(narrow).not.toContain("tokens");
  });
});

describe("layout helpers", () => {
  test("terminal controls are removed while visible text is preserved", () => {
    const hostile =
      "before\x1b[2Jafter\x1b]0;fake title\x07shown\x07!\rnext\x9b31mred";
    const clean = sanitizeTerminalText(hostile);

    expect(clean).toBe("beforeaftershown! nextred");
    expect(clean).not.toContain("\x1b");
    expect(clean).not.toContain("\x07");
    expect(clean).not.toContain("\r");
  });

  test("wrap breaks long words and keeps the requested width", () => {
    const lines = wrap(`short ${"y".repeat(30)} tail`, 12);
    expect(lines.every((line) => visibleWidth(line) <= 12)).toBeTrue();
    expect(lines.join(" ")).toContain("tail");
  });
});
