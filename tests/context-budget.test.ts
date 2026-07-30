import { describe, expect, test } from "bun:test";
import {
  fitRecentEvents,
  inputBudgetCharacters,
  serializeForModel,
} from "../src/model/context-budget.ts";

describe("fitRecentEvents", () => {
  const event = (index: number) => ({ type: "assistant", content: `e${index}` });

  test("keeps the whole history when it fits", () => {
    const events = Array.from({ length: 50 }, (_, index) => event(index));
    expect(fitRecentEvents(events, 100_000)).toEqual(events);
  });

  test("drops the oldest events, never the newest", () => {
    const events = Array.from({ length: 50 }, (_, index) => event(index));
    const kept = fitRecentEvents(events, 200);

    expect(kept.length).toBeLessThan(events.length);
    expect(kept.at(-1)).toEqual(event(49));
    // Whatever survives is a contiguous run ending at the most recent event.
    expect(kept).toEqual(events.slice(events.length - kept.length));
  });

  test("keeps the newest event even when it alone exceeds the budget", () => {
    const huge = { type: "assistant", content: "x".repeat(10_000) };
    expect(fitRecentEvents([event(0), huge], 100)).toEqual([huge]);
  });

  test("a bigger window admits more history", () => {
    const events = Array.from({ length: 200 }, (_, index) => event(index));
    const small = fitRecentEvents(events, 500);
    const large = fitRecentEvents(events, 5_000);

    // The fixed count this replaced could not do this: forty events was forty
    // events whether the window was 16k or 512k.
    expect(large.length).toBeGreaterThan(small.length);
  });

  test("the budget grows with the model's context window", () => {
    const budget = (contextTokens: number) =>
      inputBudgetCharacters({
        instructions: "Do the task.",
        contextTokens,
        maxOutputTokens: 1_024,
      });

    expect(budget(262_144)).toBeGreaterThan(budget(16_384));
    expect(budget(8_192)).toBe(0);
  });
});

describe("serializeForModel", () => {
  test("preserves small structured inputs", () => {
    const input = { task: "inspect", files: ["a.ts", "b.ts"] };
    const result = serializeForModel(input, {
      instructions: "Follow the plan.",
      contextTokens: 262_144,
      maxOutputTokens: 16_384,
    });
    expect(JSON.parse(result)).toEqual(input);
  });

  test("compacts oversized tool output within the context budget", () => {
    const result = serializeForModel(
      {
        task: "diagnose",
        output: `BEGIN-${"x".repeat(200_000)}-END`,
      },
      {
        instructions: "Inspect the evidence.",
        contextTokens: 16_384,
        maxOutputTokens: 1_024,
      },
    );
    const parsed = JSON.parse(result) as { output: string };
    expect(result.length).toBeLessThan(22_000);
    expect(parsed.output).toStartWith("BEGIN-");
    expect(parsed.output).toEndWith("-END");
    expect(parsed.output).toContain("CHARACTERS OMITTED");
  });
});
