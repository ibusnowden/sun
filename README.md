# Sun

Sun is a terminal interface for the [pi coding agent](https://www.npmjs.com/package/@earendil-works/pi-coding-agent).

It is the interface recorded in `design/codex-ui.md` — one marker per event at
column 0, detail indented under it, a content-sized header plate, a `› `
composer with a rotating placeholder, and a full-screen diff pager — drawn over
pi's agent loop, tools, providers, sessions and compaction.

```text
╭───────────────────────────────────────────╮
│ >_ Sun (v0.2.0)                           │
│                                           │
│ model:     qwen3.8-27b   /model to change │
│ directory: /project/inniang/sun           │
╰───────────────────────────────────────────╯

  Tip: /diff opens the working tree in a pager, untracked files included.

› read math.js and add a subtract function to it

• I'll inspect the existing module and its local conventions, then add
subtract and run any relevant checks.

• Ran pwd && rg --files -g 'math.js'
  └ /project/inniang/sun
    math.js

• Edited math.js (+4 -0)
    3  }
    4 +
    5 +export function subtract(a, b) {
    6 +  return a - b
    7 +}

  qwen3.8-27b · /project/inniang/sun
```

## It does not overlap with your pi

Sun is **not a fork**. It runs the same installed pi with a different config
directory. pi derives every user path from `$PI_CODING_AGENT_DIR`, so pointing
that at `~/.sun/agent` is enough to make Sun a separate product with its own
extensions, sessions, settings, models and themes — and `~/.pi/agent` is never
read or written. Upgrading pi upgrades Sun for free.

```bash
./bin/sun            # opens Sun
pi                   # opens your pi, untouched
```

## Sun draws; pi does

Sun used to be a whole agent: its own turn loop, its own OpenAI-compatible
provider, its own tool registry, its own Bubblewrap sandbox, its own key
decoder and frame differ, its own goal loop and plan mode. None of that is
here. pi does those things, and it does them better than a second
implementation would.

What is left is the part that was actually Sun. The extension **enforces no
policy and never starts a turn**, and almost everything it draws is read live —
the model, the token total, the working tree, the command list — because a
second copy of a fact is only ever a chance to disagree with the first. The one
exception is `/usage`'s daily history, which no single session can reconstruct;
see `docs/design.md`.

Every renderer in `extensions/sun/ui/` is a pure `(view, width) => string[]`,
which is exactly the shape of a pi `Component`. So the port was one adapter —
`ui/component.ts` — and no layout code changed hands.

| Surface | How |
| --- | --- |
| header plate | `ui.setHeader` |
| status line | `ui.setFooter` |
| `› ` composer, rotating placeholder | `ui.setEditorComponent`, subclassing `CustomEditor` |
| `• Ran …` / `└ output` tool rows | `registerTool` with a built-in's name, `renderShell: "self"` |
| `• Working (22s • esc to interrupt)` | `ui.setWorkingIndicator`, `ui.setWorkingMessage` |
| `›` and `•` on messages | `registerMarkdownTransformer` |
| `/diff` pager, `/usage` grid | `ui.custom` as a full-bleed capturing overlay |
| `/help` | `registerEntryRenderer` + `appendEntry` |

Re-registering a built-in tool **replaces** it, so `bash`, `read`, `write` and
`edit` delegate execution to pi's own implementations — `createBashTool()` and
friends — and supply nothing but rendering. Sun has no tool code of its own.
`ls`, `find` and `grep` are left in pi's own shell; Codex has no row for them
either, since its transcript reaches the filesystem through `Ran`.

## Commands

Everything pi offers, plus three:

```text
/diff                                       show git diff, including untracked files
/usage [session|daily|weekly|cumulative]    token activity
/help                                       Sun's commands and the keys pi binds
```

`/usage` is a year of token activity as a contributions grid — `□` for a day
with nothing on it, `■` at one of four intensities — with a lifetime total,
peak day and streak above it. `←`/`→` moves between the four views. Only the
daily totals are stored; the session view is summed off pi's own branch.

`/diff` and `/usage` are the two surfaces that own the screen. `/diff` shows raw
`git diff`, hard-wrapped at the column rather than at a word boundary — diff
bodies are code, and a word wrap would misalign the columns being compared.
`↑↓`/`jk` to scroll, `pgup`/`pgdn` to page, `home`/`end` to jump, `q` to quit.

## Install

Sun needs pi and Bun ≥ 1.3.

```bash
bun add -g @earendil-works/pi-coding-agent
git clone https://github.com/ibusnowden/sun && cd sun
./bin/sun
```

The launcher symlinks `extensions/sun` into `~/.sun/agent/extensions`, so
editing the repo edits the running agent and `git status` stays meaningful.

Model endpoints are re-resolved on every launch by
`/project/inniang/inference/wire-pi-models.sh`, because the inference servers
are SLURM jobs that land on a different node each resubmit. Override with
`$SUN_WIRE`, or drop the script and manage `~/.sun/agent/models.json` yourself.

## Layout

```text
bin/sun                    launcher: config dir, symlink, endpoint wiring
config/settings.json       seeded once, then yours
extensions/sun/
  index.ts                 installs renderers and nothing else
  ui/                      pure renderers — no pi imports, no I/O
    component.ts           the one adapter: string[] → pi Component
    chrome.ts              header plate, status line
    transcript.ts          bullets, connectors, diff previews, /help
    markers.ts             the two message markers, and when not to add them
    heatmap.ts             the activity grid
    pager.ts theme.ts types.ts
  tools.ts                 built-in tool rows
  chrome.ts composer.ts working.ts messages.ts entries.ts
  pager-command.ts usage-command.ts usage.ts git.ts version.ts
tests/                     the renderers, under `bun test`
```

`ui/` imports nothing from pi and touches no disk. That is the invariant worth
protecting: it keeps the layout testable without a session, and it means a
change to pi's result shapes lands in one adapter rather than in six renderers.

## Development

```bash
bun run check      # tsc --noEmit && bun test
```

`design/codex-ui.md` is the UI source of truth. It was read off a live
`codex-cli` under a pty rather than remembered, and it supersedes the PNGs in
`design/`.
