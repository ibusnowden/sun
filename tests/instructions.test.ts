import { describe, expect, test } from "bun:test";
import { instructions } from "../src/model/instructions.ts";

describe("agent instructions", () => {
  test("requires finished work and passing evidence before completion", () => {
    const prompt = instructions();

    expect(prompt).toContain(
      "Do not use it\nto describe the next action or work that remains",
    );
    expect(prompt).toContain(
      "never claim it passed without later passing evidence",
    );
  });
});
