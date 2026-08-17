# DeepSeek Harness vs Sun: Compaction, Goal & Context Management Comparison

This document compares the DeepSeek Harness (DSH) approach to compaction, goal management, and context management against Sun's current implementation, identifying transferable ideas.

## 1. Compaction

### DSH Approach (`dsh-compaction` + `dsh-compaction-basic`)

**Service definition:** `CompactionEngine` — providers decide when to compact and replace a history range with one summary node.

**Triggers:**
- `pressure` — automatic, when token pressure exceeds threshold
- `context-overflow` — forced, when a request would exceed the context window

**Triggering policy (dsh-compaction-basic):**
- Compact when usage > `thresholdRatio` × `contextWindow` (default 0.8)
- Retain recent context as `retainRatio` × `contextWindow` (default 0.16) or `retainTokens` absolute
- Per-model policy overrides: each provider/model can have its own thresholds
- Auto-compaction enabled/disabled per session

**Safety — tool-pairing balance:**
Compaction cuts are validated using `toolPairingBalancedBefore()` and `toolPairingBalancedAfter()`. A cut is only valid when no incomplete tool call crosses it. This is enforced via an incremental balance cache on the session surface.

**Summarization (`dsh-compaction-basic/summarizer.ts`):**
The summarizer sends the conversation surface to an LLM with a structured instruction:

```
## Primary Request and Intent
## Key Technical Concepts
## Files and Code
## Errors and Fixes
## Pending Jobs
## Current Work
## Next Step
## Critical Context
```

The summary is wrapped in `<compacted-summary>` / `</compacted-summary>` tags and injected as a user message. A prior checkpoint in the conversation is detected and merged rather than duplicated.

**Transaction model:**
- `compaction/start` → `compaction/summary` → `compaction/end` session events
- The summary replaces a surface range via `user/message` shadow event
- `compactionId` ties the entire transaction together
- Stability check: if the surface changed during summarization, the replacement is rejected

**Replay-aware:** The summarizer receives the conversation surface (not the full log), so the auxiliary call is a genuine prefix of the last routed request — KV cache is reused.

### Sun's Current Approach

Sun has **no compaction**. Context is managed via a fixed budget:
- `context-budget.ts` calculates `inputBudgetCharacters()` from context tokens minus output cap minus instructions minus safety tokens (8,192)
- `fitRecentEvents()` keeps the oldest events that fit in the budget
- `serializeForModel()` compactly serializes the input with character/string/array limits

The problem: Sun discards events purely by age, without understanding semantic importance. An early error message might be crucial but gets truncated.

### Transferable Ideas for Sun

1. **Weighted event retention**: Instead of simple FIFO truncation, keep high-signal events (errors, tool failures, user corrections) and trim low-signal ones (repetitive file reads). DSH doesn't do this either, but it's a natural next step.

2. **Structured summary injection**: Adopt a simpler version of DSH's checkpoint format. When the conversation gets long enough, have Sun summarize key findings into a `<summary>` block.

3. **Tool-pairing safety**: DSH's insight that compaction cuts must be at tool-result boundaries is a general principle: Sun should never discard a tool call's result without its call, or vice versa. This is currently implicit in Sun's event model but not enforced.

## 2. Session/Context Management

### DSH Approach (`dsh-session`)

**Append-only event log:**
- Every event has a type, seq number, timestamp, and optional surfaceOp
- Surface events (`user/message`, `assistant/message`, `tool/result`) produce LLM messages
- Log-only events (`turn/start`, `turn/end`, `step/start`, `step/end`, `assistant/chunk`) are trace/replay data
- Source-event-seqs link related events (e.g., which chunks built a message)

**Surface layer:**
- A derived view of events that produce LLM messages
- Supports `append`, `replace` (for compaction), and `insert` operations
- Surface positions are stable even after replacements via `replaceGeneration`

**Chunk-row compression:**
- Runs of 3+ consecutive `assistant/chunk` events with the same block/index/kind are packed into single rows
- `text-chunks`, `reasoning-chunks`, `tool-call-chunks` — each with a validated schema
- Lossless round-trip: pack for storage, decode on load

**Epoch header:**
- Per-request config (provider, model, system prompt, tools)
- Only logged when it changes (`headerEquals` check)
- Reconstructable from log via `foldRequestHeader()`

**Session fork/seed:**
- Sessions can be forked from existing ones
- Fetched events include a `seedLength` boundary

**Crash recovery (`interruptedTurnClosers`):**
- Scans the log for open turns/steps/pending tool calls
- Generates synthetic `tool/result` events with error messages
- Closes open steps and turns with `interrupted` reason

**Persistence:**
- JSONL with zstd compression (lossless)
- SQLite for random access queries
- Format versioning with SESSION_FORMAT_VERSION

### Sun's Current Approach

Sun uses a simple `AgentEvent[]` list with a flat structure:
- Types: `user`, `assistant`, `tool_call`, `tool_result`, `steering`, `completion_rejected`
- No seq numbers, no timestamps, no surface/log separation
- No chunk compression
- No epoch headers
- No crash recovery

### Transferable Ideas for Sun

1. **Crash recovery**: The `interruptedTurnClosers` pattern is directly transferable. Sun's `incompleteCompletionRetries` loop already handles one type of failure — a generic crash recovery would handle the rest.

2. **Surface/log separation**: Sun could separate "model-visible" events from "trace" events. This would make compaction possible (replace surface ranges while keeping the full log) and make the transcript clearer for humans.

3. **Request header**: Tracking provider/model/tools per request in a compact header avoids sending them repeatedly and makes reconstruction possible.

4. **Event deduplication**: Sun's `agent-instructions` context package already hashes instruction content. The `epoch header` pattern (only log when changed) generalizes to any repeated context.

## 3. Goal Management

### DSH Approach

**Inbox system:**
- Messages can be inserted, discarded, or claimed
- Scoped to agent context
- Emitted events for lifecycle: `agent/inbox/inserted`, `agent/inbox/discarded`, `agent/inbox/claimed`

**Pre-step decisions:**
- Plugins can hook into `PreStepDecision` to modify the request before each step
- This is where compaction policy decides whether to compact
- Also used for tool presentation, settings overrides

**Agent phases:**
- `idle` — last turn, no active work
- `running` — actively processing a turn and step
- `maintenance` — for compaction and other background work
- Aborted via `AbortController` at each level

**Scope-based event filtering:**
- `@deepseek-ai/dsh-scope` provides scoped event dispatch
- Listeners only receive events for their scope
- Enables multi-agent sessions with isolated event streams

**RunMaintenance pattern:**
- `agent.runMaintenance()` — run background work only when agent is idle
- With `AbortSignal` for cancellation
- Used for compaction, session cleanup, etc.

### Sun's Current Approach

Sun uses a simple `goal.json` file:
- Fields: `objective`, `status`, `tokenBudget`, `tokensUsed`, `turns`, `blockedStreak`
- Verdicts: `achieved`, `continue`, `blocked`
- `MAX_GOAL_TURNS = 50`, `BLOCKED_STREAK_REQUIRED = 3`
- Status: `active`, `paused`, `blocked`, `budget_limited`, `complete`

### Transferable Ideas for Sun

1. **Pre-step hook**: Sun could add a `PreStepDecision`-like hook where plugins (or the model itself) can decide to summarize, adjust context, or take other actions before sending each request.

2. **Maintenance phase**: Sun's agent loop is purely reactive (decide → tool → decide). A maintenance phase for background compaction would enable non-blocking summary generation.

3. **Scoped events**: If Sun grows to support multi-agent or subagent patterns, scope-based event filtering becomes essential. The current flat `AgentEvent[]` doesn't support this.

4. **Structured inbox**: Sun's steering mechanism is simple string appending. An inbox with insert/discard/claim semantics is more powerful for message routing.

## 4. Architectural Comparison

| Aspect | Sun | DeepSeek Harness |
|--------|-----|------------------|
| Code size | ~10K LoC, 30 files | ~150K LoC, 40+ packages |
| Session model | Simple event list | Append-only typed event log + surface |
| Context budget | Fixed character budget, FIFO | Pressure-based compaction with structured summaries |
| Goal persistence | Single JSON file | Inbox + pre-step decisions + scope filtering |
| Error recovery | `incompleteCompletionRetries` | `interruptedTurnClosers()` + model-level retries |
| Persistence | None (in-memory) | JSONL+zstd, SQLite, format versioning |
| Provider | OpenAI-compatible | Multi-provider with LLM seam abstraction |
| Tools | 6 fixed tools | Schema-validated, presentation-mode aware, scoped |

## 5. Key Takeaways

1. **DSH is plugin-based via Cordis**: Every capability is a service definition / provider / consumer seam. Sun is a monolith.

2. **DSH's compaction is the biggest gap**: Sun's context budget is a blunt instrument — FIFO truncation discards important context. DSH replaces old conversation with structured summaries.

3. **DSH's surface/log separation enables everything**: The distinction between model-visible surface (compactable) and full log (immutable) is what makes compaction safe and replay possible.

4. **DSH has crash recovery**: Sun loses everything on crash. DSH repairs interrupted turns with synthetic events.

5. **DSH's request header pattern is useful**: Avoids redundant context and enables reconstruction.

6. **Sun's recent improvements (deliverables checklist, structured rejection feedback) target the model prompt, not the system**: DSH shows that system-level improvements (compaction, crash recovery, context budgeting) can be as impactful as prompt engineering.
