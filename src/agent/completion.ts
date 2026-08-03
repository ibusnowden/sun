const UNFINISHED_WORK = [
  /\b(?:i|we)\s+(?:still\s+)?need to\b/i,
  /\b(?:i|we)(?:['’]ll|\s+will)\b/i,
  /\blet me\b/i,
  /\b(?:my|our|the)\s+next\s+(?:step|action)\b/i,
  /\bnext\s+(?:i|we)\s+(?:need to|will|['’]ll)\b/i,
  /\b(?:and\s+)?will\s+now\s+(?:inspect|read|run|check|write|create|update|test|verify|continue|look|review|examine|investigate|implement|fix|start|try)\b/i,
  /(?:^|[.!?:]\s+)need to\b/i,
  /^\s*continuing\b/i,
  /\b(?:have|has)\s+not\s+[^.!?\n]{0,80}\byet\b/i,
  /\b(?:haven't|hasn't)\s+[^.!?\n]{0,80}\byet\b/i,
] as const;

/**
 * Return the text that makes a completion self-contradictory.
 *
 * This is deliberately narrower than guessing whether an arbitrary task is
 * done. It only catches summaries that explicitly say the agent itself still
 * has future work. Outcome summaries such as "the next release is Tuesday"
 * remain valid.
 */
export function unfinishedCompletion(summary: string): string | null {
  for (const pattern of UNFINISHED_WORK) {
    const match = summary.match(pattern);
    if (match?.[0]) return match[0];
  }
  return null;
}
