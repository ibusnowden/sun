import { afterEach, describe, expect, spyOn, test } from "bun:test";
import { realpath } from "node:fs/promises";
import { join } from "node:path";
import { runProcess } from "../src/core/process.ts";
import { PathGuard } from "../src/tools/path-guard.ts";
import { PlainUI } from "../src/tui/plain-ui.ts";
import { temporaryDirectory } from "./helpers.ts";

const cleanups: Array<() => Promise<void>> = [];
afterEach(async () => {
  delete process.env.SUN_UNATTENDED;
  await Promise.all(cleanups.splice(0).map((cleanup) => cleanup()));
});

/**
 * `SUN_UNATTENDED=1` exists so Sun can be benchmarked inside a container that
 * is already the isolation boundary. All three containment layers have to drop
 * together — a shell that can reach `/etc` is useless if the file tools still
 * refuse to read what it finds there, or if no command is ever approved.
 */
describe("SUN_UNATTENDED", () => {
  test("plain mode emits model timing and token telemetry", () => {
    const log = spyOn(console, "log").mockImplementation(() => {});
    try {
      const ui = new PlainUI();
      ui.observer.onPhaseStart?.("decide");
      ui.observer.onPhaseEnd?.("decide", {
        durationMs: 1_234,
        usage: {
          promptTokens: 417,
          completionTokens: 435,
          totalTokens: 852,
          contextTokens: 262_144,
        },
        failed: false,
      });

      expect(log.mock.calls).toEqual([
        ["[model] working"],
        ["[model] decide done in 1.2s · 417 prompt / 435 completion tokens"],
      ]);
    } finally {
      log.mockRestore();
    }
  });

  test("bash reaches the real filesystem, and is contained again by default", async () => {
    const { path, cleanup } = await temporaryDirectory();
    cleanups.push(cleanup);
    const command = ["/bin/sh", "-c", "cat /etc/hostname"];
    const options = { cwd: path, timeoutMs: 20_000, maxOutputBytes: 10_000 };

    process.env.SUN_UNATTENDED = "1";
    const released = await runProcess(command, options);
    expect(released.exitCode).toBe(0);
    expect(released.stdout.trim()).not.toBe("");

    delete process.env.SUN_UNATTENDED;
    const contained = await runProcess(command, options);
    expect(contained.exitCode).not.toBe(0);
  });

  test("the path guard stops refusing paths outside the workspace", async () => {
    const { path, cleanup } = await temporaryDirectory();
    cleanups.push(cleanup);

    process.env.SUN_UNATTENDED = "1";
    const released = await PathGuard.create(path);
    expect(await released.resolve("/etc/hostname")).toBe("/etc/hostname");

    delete process.env.SUN_UNATTENDED;
    const contained = await PathGuard.create(path);
    expect(contained.resolve("/etc/hostname")).rejects.toThrow(
      /escapes repository root/,
    );
  });

  test("relative paths still resolve against the workspace when released", async () => {
    const { path, cleanup } = await temporaryDirectory();
    cleanups.push(cleanup);
    await Bun.write(join(path, "note.txt"), "hello");

    process.env.SUN_UNATTENDED = "1";
    const guard = await PathGuard.create(path);
    expect(await guard.resolve("note.txt")).toBe(
      join(await realpath(path), "note.txt"),
    );
  });

  test("headless approval runs commands instead of denying them", async () => {
    const ui = new PlainUI();
    const request = { action: "bash: build", reason: "test", command: "make" };

    expect(await ui.confirm(request)).toBe(false);

    process.env.SUN_UNATTENDED = "1";
    expect(await ui.confirm(request)).toBe(true);
  });

  test("publish still asks, because it leaves the machine either way", async () => {
    const ui = new PlainUI();
    process.env.SUN_UNATTENDED = "1";
    expect(
      await ui.confirm({
        action: "publish: origin/main",
        reason: "test",
        alwaysAsk: true,
      }),
    ).toBe(false);
  });
});
