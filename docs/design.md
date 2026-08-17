# Sun design

Source references:

- `design/codex-ui.md` — the interface, captured off a live `codex-cli 0.145.0`
  and `0.146.0` under a pty. This is the visual source of truth.
- `design/Screenshot 2026-07-26 at 2.00.14 PM.png` (superseded)
- `design/Screenshot 2026-07-26 at 2.00.21 PM.png` (superseded)
- `docs/dsh-architecture-comparison.md`

## What changed, and why

Sun was a complete coding agent: a turn loop, an OpenAI-compatible provider, a
tool registry, a Bubblewrap sandbox, a key decoder, a frame differ, an update
checker. It is now a pi extension. pi runs the turn; Sun draws it.

The reasoning is that only one of those two halves was ever Sun's own idea.
The loop was a loop — the same loop pi has, minus pi's sessions, compaction,
skills, RPC mode, provider catalogue and extension API. The interface was a
real design, recorded by reading a live Codex under a pty rather than by
guessing, and it did not depend on the loop underneath it in any way.

Carrying a runtime to keep an interface meant maintaining a provider, a
sandbox and a tool registry to keep a bullet at column 0. Dropping the runtime
costs nothing the interface used.

## The seam

Every renderer Sun kept has the signature:

```ts
(view: View, width: number) => string[]
```

A pi `Component` is:

```ts
{ render(width: number): string[]; invalidate(): void }
```

These are the same thing, which is why the port moved files rather than
rewriting them. The whole bridge is `extensions/sun/ui/component.ts`:

```ts
export function lines(render: (width: number) => string[]): Component
```

`extensions/sun/ui/` imports nothing from pi and touches no disk. That is the
invariant worth protecting: it keeps the layout testable without a session,
and it means a change to pi's result shapes lands in one adapter rather than
in six renderers.

## Where each surface attaches

| Surface | Hook | Note |
| --- | --- | --- |
| header plate | `ui.setHeader` | reads the model at render time, so `/model` is reflected |
| status line | `ui.setFooter` | tokens summed off the session branch, not a private ledger |
| composer | `ui.setEditorComponent` | subclasses `CustomEditor`; see below |
| tool rows | `registerTool` + `renderShell: "self"` | re-registering a built-in **replaces** it |
| working line | `setWorkingIndicator`, `setWorkingMessage` | frames `["•"]`, seconds ticked from a 1s interval |
| `/diff` | `ui.custom` with a full-bleed overlay | the pi equivalent of the alternate screen |
| `/help` | `registerEntryRenderer` + `appendEntry` | commands read from `pi.getCommands()`, never a second list |
| `›` and `•` on messages | `registerMarkdownTransformer` | approximated; see below |

### The composer trick

pi's editor draws a rule above and below its content. Codex has no box. Rather
than re-implement text editing — history, kill ring, bracketed paste,
autocomplete, IME cursor placement, undo — `SunComposer` passes a
`borderColor` that returns the empty string. The base class builds both rules
by calling it, so `"".repeat(width)` becomes `""`, the rules render as blank
lines, and `render()` can recognise and drop them. The first content line's
two-column padding is then overwritten with `› `.

The cost is pi's scroll indicator, which it writes into those rules when the
input is taller than its window. Codex has no such affordance either.

### The two approximations

Everything else is reproduced. Two things are not:

1. **Continuation indent on messages.** The `›` and `•` markers are added to
   the Markdown source, because pi's user and assistant renderers are not
   replaceable and the transformer sees Markdown rather than laid-out lines.
   The marker lands at column 0; continuation lines sit where pi's word wrap
   puts them rather than at column 2. A message that opens with a fenced block,
   a heading, a list or a table gets no marker at all — prefixing those would
   produce a broken block, which is worse than a missing marker.
2. **`/diff` is an overlay, not the alternate screen.** From the user's side it
   is the same — it covers the view, holds the keyboard, and gives both back on
   `q` — but it is composited by pi rather than written to `\e[?1049h`.

## Not a fork

pi derives every user path from `$PI_CODING_AGENT_DIR`. `bin/sun` points it at
`~/.sun/agent`, which is enough to make Sun a separate product with its own
extensions, sessions, settings, models and themes. `~/.pi/agent` is never read
or written, and upgrading pi upgrades Sun.

The extension directory is symlinked in from the repo rather than copied, so
editing the repo edits the running agent and `git status` stays meaningful.
This is the same arrangement leanpi and strike use.

## No state, no policy, no turns

The extension holds no state that outlives a render, persists nothing, enforces
no policy, and never starts a turn. That is a stronger constraint than "Sun is
the UI", and it is the one that decides what belongs here.

An earlier pass kept three of Sun's features on pi: the `/goal` loop, plan-mode
enforcement, and a persisted token-activity grid. Each worked. Each also meant
Sun held something pi did not know about — an objective file, a mode flag, a
day-by-day ledger — and every one of those is a second copy of a fact, which is
only ever a chance to disagree with the first. The goal loop in particular sent
turns pi had not asked for, and its `goal_report` tool had to be added to and
removed from the active tool set to stop the model calling it on ordinary
turns. That is a runtime, not an interface.

They are gone. What remains reads live: the model from `ctx.model`, the token
total from the session branch, the working tree from `git`, the command list
from pi's own registry.

## Deliberately absent

Sun no longer has, and does not want:

- a model provider, a tool registry, or a sandbox — pi's;
- a goal loop, a plan mode, or any other way of deciding what happens next;
- a token ledger or an activity history;
- planning, review, reflection, or repair model phases;
- persistent memory or lesson promotion;
- an update checker;
- the `publish` tool and the Bubblewrap containment it escaped. That was Sun's
  security posture for Sun's own tool execution, and Sun no longer executes
  anything. pi's own permission model applies.
