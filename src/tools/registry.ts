import { readFile, mkdir, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import { z } from "zod";
import type {
  RunMode,
  SunConfig,
  ToolCall,
  ToolName,
  ToolResult,
  ToolUsage,
} from "../core/types.ts";
import { estimateTokens } from "../model/context-budget.ts";
import { PLAN_BLOCKED_TOOLS, planRefusal } from "../agent/plan.ts";
import { runProcess } from "../core/process.ts";
import { PathGuard } from "./path-guard.ts";
import { describeBinary, describeSize } from "./binary.ts";
import { fetchUrl } from "./fetch.ts";
import {
  executePublish,
  preparePublish,
  type PublishPlan,
} from "./publish.ts";

const schemas = {
  read: z.object({
    path: z.string().min(1),
    startLine: z.number().int().positive().optional(),
    endLine: z.number().int().positive().optional(),
  }),
  edit: z.object({
    path: z.string().min(1),
    oldText: z.string().min(1),
    newText: z.string(),
    expectedMatches: z.number().int().positive().default(1),
  }),
  write: z.object({
    path: z.string().min(1),
    content: z.string(),
    overwrite: z.boolean().default(false),
  }),
  bash: z.object({
    command: z.string().min(1),
    timeoutMs: z.number().int().positive().optional(),
  }),
  fetch: z.object({
    url: z.string().min(1),
  }),
  publish: z.object({
    remote: z.string().min(1).nullish(),
    branch: z.string().min(1).nullish(),
    setUpstream: z.boolean().nullish(),
  }),
} satisfies Record<ToolName, z.ZodType>;

export class ToolRegistry {
  readonly #guard: PathGuard;
  readonly #usage = new Map<ToolName, ToolUsage>();

  private constructor(
    readonly config: SunConfig,
    readonly mode: RunMode,
    guard: PathGuard,
  ) {
    this.#guard = guard;
  }

  static async create(
    config: SunConfig,
    mode: RunMode = "work",
  ): Promise<ToolRegistry> {
    return new ToolRegistry(
      config,
      mode,
      await PathGuard.create(config.repository),
    );
  }

  /**
   * Plan mode's guarantee to the user is that nothing changes, so it is
   * enforced here rather than left to the prompt.
   */
  blockedByMode(tool: ToolName): boolean {
    return (
      this.mode === "plan" &&
      (PLAN_BLOCKED_TOOLS as readonly string[]).includes(tool)
    );
  }

  /**
   * What each tool has cost this registry, heaviest first. Tool output is fed
   * straight back into the next prompt, so this is the honest answer to "what
   * is eating my context window".
   */
  usage(): ToolUsage[] {
    return [...this.#usage.values()].sort(
      (left, right) => right.outputTokens - left.outputTokens,
    );
  }

  /** Measures one result and folds it into the per-tool ledger. */
  #record(tool: ToolName, result: ToolResult): ToolResult {
    const outputTokens = estimateTokens(result.output);
    const entry = this.#usage.get(tool) ?? {
      tool,
      calls: 0,
      failures: 0,
      truncated: 0,
      outputTokens: 0,
    };
    this.#usage.set(tool, {
      tool,
      calls: entry.calls + 1,
      failures: entry.failures + (result.ok ? 0 : 1),
      truncated: entry.truncated + (result.truncated ? 1 : 0),
      outputTokens: entry.outputTokens + outputTokens,
    });
    return { ...result, outputTokens };
  }

  async execute(call: ToolCall): Promise<ToolResult> {
    return this.#record(call.tool, await this.#dispatch(call));
  }

  async #dispatch(call: ToolCall): Promise<ToolResult> {
    if (this.blockedByMode(call.tool)) {
      return { ok: false, summary: planRefusal(call.tool), output: "" };
    }
    try {
      switch (call.tool) {
        case "read":
          return await this.#read(schemas.read.parse(call.input));
        case "edit":
          return await this.#edit(schemas.edit.parse(call.input));
        case "write":
          return await this.#write(schemas.write.parse(call.input));
        case "bash":
          return await this.#bash(schemas.bash.parse(call.input));
        case "fetch":
          return await this.#fetch(schemas.fetch.parse(call.input));
        case "publish":
          // Publishing leaves the sandbox, so it is only reachable through
          // plan() → user approval → publish(). Reaching it here means a
          // caller skipped the gate.
          return {
            ok: false,
            summary:
              "publish must go through the approval path, not execute()",
            output: "",
          };
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      return {
        ok: false,
        summary: `${call.tool}: ${message}`,
        output: "",
      };
    }
  }

  /** Resolves what a publish would send, without touching the network. */
  async planPublish(input: unknown): Promise<PublishPlan> {
    return await preparePublish(this.config, schemas.publish.parse(input));
  }

  /** Runs the approved plan outside the sandbox. Call only after approval. */
  async publish(plan: PublishPlan): Promise<ToolResult> {
    if (this.blockedByMode("publish")) {
      return this.#record("publish", {
        ok: false,
        summary: planRefusal("publish"),
        output: "",
      });
    }
    return this.#record(
      "publish",
      await executePublish(plan, this.config.maxOutputBytes),
    );
  }

  async #read(input: z.infer<typeof schemas.read>): Promise<ToolResult> {
    const path = await this.#guard.resolve(input.path);
    const buffer = await readFile(path);
    const binary = describeBinary(buffer);
    if (binary) {
      // Named, sized, and pointed somewhere useful — a turn spent here beats
      // a turn spent reasoning over decoded noise.
      return {
        ok: false,
        summary: `${input.path} is ${binary} (${describeSize(buffer.byteLength)}), not text`,
        output:
          `read decodes files as UTF-8, so it cannot show you ${input.path}.\n` +
          "Use bash to inspect it instead — file, xxd, strings, or a library " +
          "that understands the format.",
      };
    }
    const content = buffer.toString("utf8");
    const lines = content.split("\n");
    const start = (input.startLine ?? 1) - 1;
    const end = input.endLine ?? lines.length;
    if (start >= lines.length || end < start + 1) {
      throw new Error(`Invalid line range for ${input.path}`);
    }
    const selected = lines.slice(start, end);
    const numbered = selected
      .map((line, index) => `${String(start + index + 1).padStart(5)} | ${line}`)
      .join("\n");
    const output = limit(numbered, this.config.maxOutputBytes);
    return {
      ok: true,
      summary: `Read ${selected.length} line(s) from ${input.path}`,
      output: output.value,
      truncated: output.truncated,
    };
  }

  async #edit(input: z.infer<typeof schemas.edit>): Promise<ToolResult> {
    const path = await this.#guard.resolve(input.path);
    const content = await readFile(path, "utf8");
    const matches = content.split(input.oldText).length - 1;
    if (matches !== input.expectedMatches) {
      throw new Error(
        `Expected ${input.expectedMatches} exact match(es) in ${input.path}, found ${matches}. ` +
          "Re-read the file and use text that actually appears in it. If the content changed since you last read it, " +
          "read it again first.",
      );
    }
    const firstMatch = content.indexOf(input.oldText);
    const startLine =
      content.slice(0, Math.max(0, firstMatch)).split("\n").length;
    await writeFile(path, content.replaceAll(input.oldText, input.newText));
    return {
      ok: true,
      summary: `Replaced ${matches} exact match(es) in ${input.path}`,
      output: "",
      metadata: { path: input.path, matches, startLine },
    };
  }

  async #write(input: z.infer<typeof schemas.write>): Promise<ToolResult> {
    const path = await this.#guard.resolve(input.path, { allowMissing: true });
    const existing = await Bun.file(path).exists();
    if (existing && !input.overwrite) {
      throw new Error(
        `${input.path} already exists; use edit or set overwrite explicitly`,
      );
    }
    await mkdir(dirname(path), { recursive: true });
    await writeFile(path, input.content, existing ? undefined : { flag: "wx" });
    return {
      ok: true,
      summary: `${existing ? "Overwrote" : "Created"} ${input.path}`,
      output: "",
      metadata: {
        path: input.path,
        bytes: Buffer.byteLength(input.content),
        existing,
      },
    };
  }

  /**
   * The only tool that reaches the network. It runs in Sun's own process
   * because the Bash sandbox has no network by design — see tools/fetch.ts for
   * what stops that becoming a way into the private network.
   */
  async #fetch(input: z.infer<typeof schemas.fetch>): Promise<ToolResult> {
    return await fetchUrl(input, { maxBytes: this.config.maxOutputBytes });
  }

  async #bash(input: z.infer<typeof schemas.bash>): Promise<ToolResult> {
    const timeoutMs = Math.min(
      input.timeoutMs ?? this.config.commandTimeoutMs,
      this.config.commandTimeoutMs,
    );
    const result = await runProcess(["bash", "-lc", input.command], {
      cwd: this.config.repository,
      timeoutMs,
      maxOutputBytes: this.config.maxOutputBytes,
    });
    const output = [result.stdout, result.stderr].filter(Boolean).join("\n");
    const ok = result.exitCode === 0 && !result.timedOut;
    return {
      ok,
      summary: result.timedOut
        ? `Command timed out after ${timeoutMs} ms`
        : ok
          ? `Command completed successfully`
          : `Command exited with code ${result.exitCode}`,
      output,
      exitCode: result.exitCode,
      truncated: result.truncated,
      metadata: {
        timedOut: result.timedOut,
      },
    };
  }
}

function limit(value: string, maxBytes: number): {
  value: string;
  truncated: boolean;
} {
  if (Buffer.byteLength(value) <= maxBytes) {
    return { value, truncated: false };
  }
  return {
    value: `${Buffer.from(value).subarray(0, maxBytes).toString()}\n[TRUNCATED]`,
    truncated: true,
  };
}
