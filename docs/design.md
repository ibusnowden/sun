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
| `/diff`, `/usage` | `ui.custom` with a full-bleed overlay | the pi equivalent of the alternate screen |
| `/help` | `registerEntryRenderer` + `appendEntry` | commands read from `pi.getCommands()`, never a second list |
| `›` and `•` on messages | `registerMarkdownTransformer` | approximated; see below |

### The composer trick

pi's editor draws a rule above and below its content. Codex has no box. Rather
than re-implement text editing — history, kill ring, bracketed paste,
autocomplete, IME cursor placement, undo — `SunComposer` paints the rules to
nothing and overwrites the first content line's two-column padding with `› `.

Three things this got wrong first, all worth knowing:

1. **Constructor options do not stick.** Installing a custom editor makes pi
   copy its own values over both fields it cares about:

   ```js
   newEditor.borderColor = this.defaultEditor.borderColor;
   newEditor.setPaddingX(this.defaultEditor.getPaddingX());
   ```

   and it reassigns both again on theme, bash-mode and thinking-level changes.
   So both are re-asserted at the top of every `render()`. That is the only
   point that survives all of it.

2. **The border painter returns an SGR reset, not `""`.** The rule has to still
   exist as a line pi can lay out; it just needs no visible width.

3. **A rule is not "the empty string".** A blank line the user typed comes back
   padded with spaces, so matching on `line === ""` cut the composer off at the
   first blank line of a multi-line message. The test is `stripAnsi(line) === ""`.

The remaining cost is pi's scroll indicator, which it writes into those rules
when the input is taller than its window. Codex has no such affordance either.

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

## One thing written down, and why

The extension enforces no policy and never starts a turn. Almost everything it
draws is read live: the model from `ctx.model`, the token total from the session
branch, the working tree from `git`, the command list from pi's own registry. A
second copy of a fact is only ever a chance to disagree with the first.

The exception is `/usage`'s day-by-day history, and the reason is that it is
genuinely underivable. pi's usage log is not exposed to an extension, and a
year-long contributions grid assembled from the current session branch would
show exactly one column. So the split runs along that line:

- the **session** view is derived, summed off the branch pi is sending, so it
  cannot drift from the footer's total;
- only the **daily totals** are written down, to `$PI_CODING_AGENT_DIR/usage.json`.

Losing that file is a cosmetic loss rather than a correctness one, which is why
every write is allowed to fail quietly — a token count must never take a session
down. The per-tool table stays empty: it needs a registry counting output
tokens, Sun no longer owns one, and an invented number is worse than a gap.

An earlier pass also kept the `/goal` loop and plan-mode enforcement on pi. Both
worked, and both are gone. Neither was underivable in the way the history is:
they were a mode flag and an objective file that made Sun decide what happened
next, and its `goal_report` tool had to be added to and removed from the active
tool set to stop the model calling it on ordinary turns. That is a runtime, not
an interface.

## Deliberately absent

Sun no longer has, and does not want:

- a model provider, a tool registry, or a sandbox — pi's;
- a goal loop, a plan mode, or any other way of deciding what happens next;
- a token ledger of its own — the session view is summed off pi's branch;
- planning, review, reflection, or repair model phases;
- persistent memory or lesson promotion;
- an update checker;
- the `publish` tool and the Bubblewrap containment it escaped. That was Sun's
  security posture for Sun's own tool execution, and Sun no longer executes
  anything. pi's own permission model applies.
