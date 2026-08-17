import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { markMessage } from "./ui/markers.ts";

/**
 * The `›` and `•` markers, attached to pi's own message rendering.
 *
 * The rule they follow lives in `ui/markers.ts`, which is pure and tested.
 * This file is only the wiring: which message kinds get a marker, and when.
 *
 * It is display-only. pi keeps the original text in the session and in what it
 * sends the model, so a marker can never end up in context.
 */

export function installMessages(pi: ExtensionAPI): void {
  pi.registerMarkdownTransformer((markdown, { messageType, isStreaming }) => {
    // Thinking is not an event in the transcript's sense — it is a window onto
    // a stream, and it does not survive into scrollback.
    if (messageType === "assistant-thinking") return markdown;
    // A partial assistant message is re-transformed on every update, and a
    // marker on a half-written first line moves as that line grows.
    if (isStreaming) return markdown;

    return markMessage(markdown, messageType);
  });
}
