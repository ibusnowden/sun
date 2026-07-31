import { z } from "zod";

const readCall = z.object({
  tool: z.literal("read"),
  rationale: z.string().min(1),
  input: z.object({
    path: z.string().min(1),
    startLine: z.number().int().positive().nullable(),
    endLine: z.number().int().positive().nullable(),
  }),
});

const editCall = z.object({
  tool: z.literal("edit"),
  rationale: z.string().min(1),
  input: z.object({
    path: z.string().min(1),
    oldText: z.string().min(1),
    newText: z.string(),
    expectedMatches: z.number().int().positive(),
  }),
});

const writeCall = z.object({
  tool: z.literal("write"),
  rationale: z.string().min(1),
  input: z.object({
    path: z.string().min(1),
    content: z.string(),
    overwrite: z.boolean(),
  }),
});

const bashCall = z.object({
  tool: z.literal("bash"),
  rationale: z.string().min(1),
  input: z.object({
    command: z.string().min(1),
    timeoutMs: z.number().int().positive().nullable(),
  }),
});

const fetchCall = z.object({
  tool: z.literal("fetch"),
  rationale: z.string().min(1),
  input: z.object({
    url: z.string().min(1),
  }),
});

const publishCall = z.object({
  tool: z.literal("publish"),
  rationale: z.string().min(1),
  input: z.object({
    remote: z.string().min(1).nullable(),
    branch: z.string().min(1).nullable(),
    setUpstream: z.boolean().nullable(),
  }),
});

export const decisionEnvelopeSchema = z.object({
  decision: z.discriminatedUnion("kind", [
    z
      .object({
        kind: z.literal("tool"),
        call: z.discriminatedUnion("tool", [
          readCall,
          editCall,
          writeCall,
          bashCall,
          fetchCall,
          publishCall,
        ]),
      })
      .describe(
        "Choose when one more investigation, edit, or verification can advance the task. Call exactly one tool.",
      ),
    z
      .object({
        kind: z.literal("complete"),
        summary: z.string().min(1),
        // Only meaningful under an active goal, and only ever advisory: the
        // session loop decides what the verdict costs. Null on a normal task.
        goal: z.enum(["achieved", "continue", "blocked"]).nullable(),
      })
      .describe(
        "Choose only when the requested deliverable is ready. The summary must report completed work, not an action or work that remains.",
      ),
    z
      .object({
        kind: z.literal("blocked"),
        reason: z.string().min(1),
      })
      .describe(
        "Choose only when progress truly requires user input or an unavailable dependency. If a provided tool can continue the work, choose tool instead.",
      ),
  ]),
});
