import { afterEach, describe, expect, test } from "bun:test";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { Agent } from "../src/agent/agent.ts";
import { unfinishedCompletion } from "../src/agent/completion.ts";
import { loadConfig } from "../src/config.ts";
import type { RuntimeEvent } from "../src/core/types.ts";
import { ScriptedProvider } from "../src/model/scripted-provider.ts";
import { git, temporaryDirectory } from "./helpers.ts";

const cleanups: Array<() => Promise<void>> = [];
afterEach(async () => {
  await Promise.all(cleanups.splice(0).map((cleanup) => cleanup()));
});

describe("completion guard", () => {
  test("recognizes explicit unfinished work without matching ordinary answers", () => {
    expect(unfinishedCompletion("I need to inspect the remaining files.")).toBe(
      "I need to",
    );
    expect(unfinishedCompletion("Continuing with the implementation.")).toBe(
      "Continuing",
    );
    expect(unfinishedCompletion("Need to run the tests first.")).toBe(
      "Need to",
    );
    expect(unfinishedCompletion("We’ll inspect the failure next.")).toBe(
      "We’ll",
    );
    expect(
      unfinishedCompletion(
        "Analyzed the source and will now inspect the input files.",
      ),
    ).toBe("and will now inspect");
    expect(
      unfinishedCompletion("I have not run the focused check yet."),
    ).toBe("have not run the focused check yet");
    expect(
      unfinishedCompletion("The next release is Tuesday; no work remains."),
    ).toBeNull();
    expect(
      unfinishedCompletion("The process will now exit successfully."),
    ).toBeNull();
    expect(
      unfinishedCompletion("Implemented the change and passed all tests."),
    ).toBeNull();
  });

  test("gives an unfinished completion one corrective turn", async () => {
    const temporary = await temporaryDirectory();
    cleanups.push(temporary.cleanup);
    git(temporary.path, "init", "-b", "main");
    const provider = new ScriptedProvider([
      { kind: "complete", summary: "I need to create the requested file." },
      {
        kind: "tool",
        call: {
          tool: "write",
          rationale: "Creating the requested result.",
          input: {
            path: "result.txt",
            content: "done\n",
            overwrite: false,
          },
        },
      },
      { kind: "complete", summary: "Created the requested file." },
    ]);
    const events: RuntimeEvent[] = [];
    const agent = await Agent.create({
      config: await loadConfig(temporary.path),
      provider,
      approval: { confirm: async () => true },
      sink: (event) => void events.push(event),
    });

    const result = await agent.run("Create result.txt");

    expect(result).toMatchObject({
      state: "complete",
      summary: "Created the requested file.",
      filesChanged: ["result.txt"],
    });
    expect(await readFile(join(temporary.path, "result.txt"), "utf8")).toBe(
      "done\n",
    );
    expect(provider.contexts[1]?.recentEvents.at(-1)).toMatchObject({
      type: "completion_rejected",
      content: {
        summary: "I need to create the requested file.",
      },
    });
    expect(
      events.some((event) => event.type === "completion_rejected"),
    ).toBeTrue();
  });

  test("blocks a repeated unfinished completion instead of looping", async () => {
    const temporary = await temporaryDirectory();
    cleanups.push(temporary.cleanup);
    git(temporary.path, "init", "-b", "main");
    const provider = new ScriptedProvider([
      { kind: "complete", summary: "I need to inspect the workspace." },
      { kind: "complete", summary: "I still need to inspect the workspace." },
    ]);
    const agent = await Agent.create({
      config: await loadConfig(temporary.path),
      provider,
      approval: { confirm: async () => true },
    });

    const result = await agent.run("Repair the project");

    expect(result).toMatchObject({
      state: "blocked",
      summary:
        "Stopped after repeated completion decisions that described unfinished work",
    });
    expect(provider.contexts).toHaveLength(2);
  });

  test("does not reject plans or an active goal's continue verdict", async () => {
    const temporary = await temporaryDirectory();
    cleanups.push(temporary.cleanup);
    git(temporary.path, "init", "-b", "main");
    const config = await loadConfig(temporary.path);
    const plan = await Agent.create({
      config,
      mode: "plan",
      provider: new ScriptedProvider([
        { kind: "complete", summary: "I will update and test the parser." },
      ]),
      approval: { confirm: async () => true },
    });
    const goal = await Agent.create({
      config,
      provider: new ScriptedProvider([
        {
          kind: "complete",
          summary: "I will continue with the next experiment.",
          goal: "continue",
        },
      ]),
      approval: { confirm: async () => true },
    });

    expect(await plan.run("Plan the parser update")).toMatchObject({
      state: "complete",
    });
    expect(await goal.run("Continue the experiment")).toMatchObject({
      state: "complete",
      goal: "continue",
    });
  });
});
