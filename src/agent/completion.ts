const UNFINISHED_WORK = [
  {
    pattern: /\b(?:i|we)\s+(?:still\s+)?need to\b/i,
    lesson:
      "You said work remains but chose `complete`. List and do the remaining deliverables instead.",
  },
  {
    pattern: /\b(?:i|we)(?:['’]ll|\s+will)\b/i,
    lesson:
      "You used future-tense language about the task. That means the work is not done yet.",
  },
  {
    pattern: /\blet me\b/i,
    lesson:
      "`let me` signals you still have actions to take. Run the relevant tool now.",
  },
  {
    pattern: /\b(?:my|our|the)\s+next\s+(?:step|action)\b/i,
    lesson:
      "Naming a next step means there is still work ahead. Do it before completing.",
  },
  {
    pattern: /\bnext\s+(?:i|we)\s+(?:need to|will|['’]ll)\b/i,
    lesson:
      "You described future actions. Complete those actions first, then use `complete`.",
  },
  {
    pattern: /(?:^|[.!?:]\s+)need to\b/i,
    lesson:
      "The summary says something needs to be done. Finish that thing first.",
  },
  {
    pattern: /^\s*continuing\b/i,
    lesson:
      "Starting with `continuing` means you are still in the middle of work.",
  },
  {
    pattern: /\b(?:have|has)\s+not\s+[^.!?\n]{0,80}\byet\b/i,
    lesson:
      "You said something is not done yet. Keep working until it is.",
  },
  {
    pattern: /\b(?:haven't|hasn't)\s+[^.!?\n]{0,80}\byet\b/i,
    lesson:
      "You said something is not done yet. Keep working until it is.",
  },
] as const;

/**
 * Detect whether a completion summary says the agent itself still has future
 * work, and return structured feedback about what went wrong.
 *
 * Returns `null` when the summary looks clean. Returns a rejection message
 * that tells the model *why* it was rejected and *what to do* — a concrete
 * next step rather than a generic "work remains".
 */
export function unfinishedCompletion(
  summary: string,
): { match: string; lesson: string } | null {
  for (const { pattern, lesson } of UNFINISHED_WORK) {
    const match = summary.match(pattern);
    if (match?.[0]) return { match: match[0], lesson };
  }
  return null;
}
