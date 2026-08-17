import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { lines } from "./ui/component.ts";
import {
  renderError,
  renderHelp,
  renderNote,
  type HelpCommand,
} from "./ui/transcript.ts";

/**
 * Blocks Sun writes into the transcript that are not messages.
 *
 * A help list or a plain note is something the interface says, not something
 * the model said, and it must not become context the model then reads back.
 * pi calls that a custom *entry*: persisted with the session, rendered by
 * whoever registered the type, and excluded from what goes to the provider.
 *
 * They store what they mean rather than the lines they produce, so a resize
 * re-lays them out instead of replaying a stale width.
 */

const NOTE = "sun:note";
const HELP = "sun:help";

interface Note {
  message: string;
  tone: "note" | "error";
}

export function installEntries(pi: ExtensionAPI): void {
  pi.registerEntryRenderer<Note>(NOTE, (entry) => {
    const note = entry.data;
    return note
      ? lines((width) =>
          note.tone === "error"
            ? renderError(note.message, width)
            : renderNote(note.message, width),
        )
      : undefined;
  });
  pi.registerEntryRenderer<HelpCommand[]>(HELP, (entry) => {
    const commands = entry.data ?? [];
    return lines((width) => renderHelp(commands, width));
  });
}

export function showNote(pi: ExtensionAPI, message: string): void {
  pi.appendEntry<Note>(NOTE, { message, tone: "note" });
}

/**
 * The command list is captured when `/help` is run, not when it is rendered:
 * an entry persists with the session, and a session reopened after a command
 * was removed should show what was true when the user asked.
 */
export function showHelp(pi: ExtensionAPI): void {
  pi.appendEntry<HelpCommand[]>(
    HELP,
    pi
      .getCommands()
      .filter((command) => command.description)
      .map((command) => ({
        name: command.name,
        description: command.description ?? "",
      }))
      .sort((left, right) => left.name.localeCompare(right.name)),
  );
}
