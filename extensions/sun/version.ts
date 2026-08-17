import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

/**
 * Where Sun is, and what version it says it is.
 *
 * The extension is symlinked into `$PI_CODING_AGENT_DIR/extensions`, so the
 * running module's own path is the only reliable pointer back at the repo —
 * `process.cwd()` is the user's workspace, which is a different thing
 * entirely and would find the wrong package.json in any repo that has one.
 */

const here = dirname(fileURLToPath(import.meta.url));

function readVersion(): string {
  try {
    const manifest = JSON.parse(
      readFileSync(join(here, "..", "..", "package.json"), "utf8"),
    ) as { version?: string };
    return manifest.version ?? "0.0.0";
  } catch {
    // A missing manifest is not worth failing a session over; the version is
    // decoration in a header box, not something anything depends on.
    return "0.0.0";
  }
}

export const VERSION: string = readVersion();

