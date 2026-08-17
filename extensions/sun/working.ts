import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import { glyph, tone } from "./ui/theme.ts";

/**
 * `• Working (22s • esc to interrupt)`.
 *
 * Codex shows no spinner. One bullet, the elapsed seconds, and the single
 * affordance that exists while a turn is running — which is the whole point of
 * the line: a spinner says "something is happening", and this says what you can
 * do about it.
 *
 * pi animates its own indicator, so the frames are replaced with one static
 * bullet and the seconds are ticked from here.
 */

const TICK_MS = 1_000;

export function installWorking(pi: ExtensionAPI): void {
  let timer: ReturnType<typeof setInterval> | undefined;
  let startedAt = 0;

  const paint = (ctx: ExtensionContext): void => {
    const seconds = Math.floor((Date.now() - startedAt) / 1_000);
    ctx.ui.setWorkingMessage(
      `Working (${seconds}s ${tone.muted("•")} esc to interrupt)`,
    );
  };

  const stop = (): void => {
    if (!timer) return;
    clearInterval(timer);
    timer = undefined;
  };

  pi.on("session_start", async (_event, ctx) => {
    if (ctx.mode !== "tui") return;
    // A single static bullet, coloured here because pi renders custom frames
    // exactly as they are given.
    ctx.ui.setWorkingIndicator({ frames: [tone.muted(glyph.bullet)] });
  });

  pi.on("agent_start", async (_event, ctx) => {
    if (ctx.mode !== "tui") return;
    startedAt = Date.now();
    paint(ctx);
    stop();
    timer = setInterval(() => paint(ctx), TICK_MS);
    // The session is not held open by a ticking clock.
    timer.unref?.();
  });

  pi.on("agent_settled", async (_event, ctx) => {
    stop();
    if (ctx.mode === "tui") ctx.ui.setWorkingMessage();
  });

  pi.on("session_shutdown", async () => stop());
}
