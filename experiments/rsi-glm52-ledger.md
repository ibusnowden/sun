# GLM-5.2 × Sun recursive improvement ledger

This is the durable record for a controlled experiment asking whether GLM-5.2
can improve the general-purpose Sun harness that runs GLM-5.2, then demonstrate
a reproducible Terminal-Bench 2 improvement without task-specific behavior,
extra resources, verifier changes, or selective reporting.

## Experiment contract

- Branch: `rsi/glm52-sun-20260731`
- Model: local `glm-5.2`, OpenAI-compatible Chat Completions through
  `http://127.0.0.1:4000/v1`
- Reasoning: the model/server's native reasoning path with
  `stream_reasoning = true`; Sun sends no separate effort parameter
- Sampling: Sun sends no temperature or sampling overrides; provider/server
  defaults remain fixed
- Diagnostic dataset: the 12 names frozen in
  `bench/diagnostic-subset.txt`
- Attempts: 1
- Concurrency: 1, matching llama.cpp `N_PARALLEL=1`
- Agent timeout multiplier: 1.0
- Sun maximum tool calls: 200
- Sun maximum output tokens per decision: 4,096
- Infrastructure-only retries: at most 2 for the four explicit API
  unavailable/connection exception classes in `bench/run-baseline.sh`
- Exact Stage B command:

  ```bash
  cd /project/inniang/sun
  ./bench/run-baseline.sh subset <unique-job-name>
  ```

- Full Stage C command:

  ```bash
  cd /project/inniang/sun
  ./bench/run-baseline.sh full <unique-job-name>
  ```

The dataset, task instructions, verifier, rewards, task tests, resources,
timeouts, concurrency, retries, model, and sampling settings are controls.
Every job records its source commit, dirty-file count, binary SHA-256, settings,
and expanded Harbor invocation in
`bench/jobs/<job-name>/baseline-metadata.txt`.

## Promotion rule

A candidate must first pass synthetic tests, then beat the incumbent on the
entire fixed 12-task subset. Failed tasks are never selectively combined into
a reported score. A Stage B winner advances to all 89 tasks and only becomes
the final incumbent after at least two clean confirmation runs. All gains,
losses, exceptions, invalid runs, and reversions stay in this ledger.

## Historical harness bring-up

These runs established the measurement path; they are not candidate
confirmation runs.

| Run | Commit / binary | Result | Interpretation |
| --- | --- | --- | --- |
| `sun-subset-v1` | pre-cap binary `7fdfc4af…` | 3 rewards of 1; 5 `AgentTimeoutError`, 3 `NonZeroAgentExitCodeError`, 1 infrastructure HTTP error | The initial adapter had a hidden 600-second Singularity read timeout and did not classify model reloads. Useful only as bring-up evidence. |
| `sun-subset-v2` | byte-identical pre-cap binary `7fdfc4af…` | 0/12; 8 `AgentTimeoutError` | Generation length, not model health or tool budget, dominated. Median completion was about 435 tokens, p90 about 4,234, and one request reached the 16,384-token cap and consumed about 700 seconds. Trials used only 0–15 of 200 tool calls. |
| `sun-subset-v3` | commit `63922a8`; cap 4,096 | invalid: externally cancelled after one partial trial | The initiating shell/tool lifetime cancelled Harbor. No score claim. |
| `sun-subset-v4` | commit `cbcd84d`; binary `9966674e…` | invalid: stopped after 2 scored trials (0, 1) and one cancellation | Accidentally overlapped v5 on a one-slot server, so timing was contaminated. |
| `sun-subset-v5` | same commit/binary as v4 | invalid: stopped after one scored 0 and one cancellation | Duplicate of v4; deliberately terminated when the overlap was discovered. |

Harness corrections retained before the clean baseline:

- `8a58aa5`: resolve each task image's actual working directory.
- `13a0171`: retry only Sun verdicts that prove an API infrastructure outage.
- `63922a8`: cap each decision at 4,096 output tokens; this reduces maximum
  single-call latency without increasing any resource.
- `cbcd84d`: put Sun private state under `/tmp/sun-agent`, keeping evaluated
  task workspaces free of `.agent`.
- `879ef46`: connect plain-mode provider telemetry to its output stream so
  Harbor records model duration and tokens instead of zeros.

## Failure taxonomy

Historical v2 non-passes:

- Agent timeout: 8/12 (`chess-best-move`, `extract-elf`, `fix-git`,
  `largest-eigenval`, `nginx-request-logging`, `prove-plus-comm`, `regex-log`,
  `sparql-university`). Trace evidence showed long-tail model generations
  reaching the old 16,384-token cap.
- Genuine incomplete/incorrect work with a normal agent exit: 4/12
  (`cobol-modernization`, `model-extraction-relu-logits`,
  `openssl-selfsigned-cert`, `overfull-hbox`).
- Maximum tool calls: 0/12; observed range was 0–15 of 200.
- Provider health: router and direct-backend probes were sub-second while the
  model's own llama.cpp logs reported about 26.9 output tokens/second.

The clean capped baseline `sun-subset-v6` finished 1/12. Six failures were
normal nonzero Sun exits after structured output-length exhaustion; none was an
`AgentTimeoutError`. Five other failures were normal `complete` decisions
whose traces proved requested work or verification remained. `fix-git` was the
one pass. The full per-task classification is recorded under Experiment 0.

## Falsifiable hypotheses

1. **Premature completion is a material normal-exit failure mode.** The current
   decision contract says when completion is allowed but does not forbid using
   `complete` to narrate the next step. If the contract explicitly requires
   all requested work and practical verification to have already happened,
   fewer trials will exit with future-action or unverified summaries, and the
   fixed-subset score will improve without more resources.
2. **The old output ceiling, not tool count, caused most v2 timeouts.** Holding
   all else fixed at 4,096 tokens should sharply reduce `AgentTimeoutError`
   relative to v2 while allowing more useful tool calls. v6 will confirm or
   reject this.
3. **Failed commands need explicit recovery pressure.** If clean traces show
   Sun completing immediately after a failed check, a general instruction to
   diagnose/fix/retry a failed verification should reduce false completion.
   This is distinct from simply increasing command timeouts.
4. **Tool-result growth may eventually crowd out early requirements.** If
   later v6 trials show rising peak prompts, forgotten requirements, or
   repeated discovery despite fitting within the context budget, preserving a
   compact task/checklist state should reduce repetitions and omissions. If
   prompts remain small, reject this hypothesis.
5. **One-action structured decisions may waste calls on serial reads but are
   not yet proven score-limiting.** If traces show many adjacent independent
   reads and substantial model time but no timeouts, a bounded parallel-read
   mechanism could reduce latency. Do not implement unless the clean baseline
   establishes this pattern.
6. **Individual Bash timeout is not currently the primary constraint.** The
   configured 120-second command limit should only change if traces contain
   `timedOut: true` on commands that were making progress. A task-level timeout
   alone is insufficient evidence.
7. **Infrastructure failures must remain separate from capability failures.**
   Retry classification should activate only on Sun's anchored final verdict
   for a real API outage. Any broader matching risks reward distortion and
   will be rejected.
8. **Structured length-limit recovery loses useful work and has variable
   value.** The provider retries non-streaming after every non-abort streaming
   exception. Some capped first attempts recover a short valid action on the
   retry (`prove-plus-comm`, `chess-best-move`), while others repeat the cap
   and block (`openssl-selfsigned-cert`, `regex-log`). A better recovery must
   retain the successful cases; simply removing fallback is falsified by the
   baseline traces.

## Experiment 0 — clean capped baseline

- Date: 2026-07-31
- Hypothesis: A 4,096-token decision cap removes the pathological v2 latency
  tail and yields a usable, exception-light baseline.
- Trace evidence: v2 had 8/12 agent timeouts; a maximum-length 16,384-token
  call consumed roughly 700 seconds of a 900-second task, while tool calls
  never approached their limit.
- Code under evaluation: commits through `879ef46`
- Source commit: `879ef464327330860fe493b0a1afddc37db16c34`
- Binary SHA-256:
  `501d150f3b287136ec0ad0a5c3a6520567aed6d3b5131bebe2fd38dbe5078775`
- Exact command:

  ```bash
  ./bench/run-baseline.sh subset sun-subset-v6
  ```

- Status: complete
- Score: **1/12 = 0.0833**
- Wall time: 1h 2m 11s
- Agent-result breakdown:

  | Task | Reward | Agent seconds | Model calls | Tools | Classification |
  | --- | ---: | ---: | ---: | ---: | --- |
  | `overfull-hbox` | 0 | 33 | 4 | 3 | Premature `complete`; summary named the compile still to do. |
  | `openssl-selfsigned-cert` | 0 | 441 | 4 | 3 | Length-limit block after creating four of five requested artifacts. |
  | `extract-elf` | 0 | 10 | 2 | 1 | Premature `complete`; summary named inspection and implementation still to do. |
  | `fix-git` | 1 | 232 | 6 | 5 | Successful control; recovered dangling commit, resolved conflict, verified clean tree. |
  | `prove-plus-comm` | 0 | 354 | 4 | 3 | False `complete`; only `coqc` failed, but summary claimed it passed and `.vo` existed. |
  | `chess-best-move` | 0 | 417 | 6 | 5 | Capability/length-limit block after useful image-tooling attempts. |
  | `regex-log` | 0 | 321 | 1 | 0 | Both first-decision attempts reached the output cap. |
  | `nginx-request-logging` | 0 | 269 | 5 | 4 | Premature `complete`; summary began “Continuing” and listed remaining setup. |
  | `cobol-modernization` | 0 | 265 | 4 | 3 | Premature `complete: ...`; never created `program.py`. |
  | `model-extraction-relu-logits` | 0 | 329 | 2 | 1 | Length-limit block after one source read. |
  | `sparql-university` | 0 | 369 | 4 | 3 | Length-limit block after reading the graph; no query written. |
  | `largest-eigenval` | 0 | 336 | 3 | 2 | Length-limit block after reading implementation and evaluator. |

- Telemetry: 111,156 input and 25,047 output tokens recorded by Harbor.
  This is a lower bound: OpenAI SDK streaming attempts discarded on a
  length-finish exception do not expose usage to the observer. llama.cpp logs
  prove those hidden attempts consumed 4,096 output tokens each.
- Task flips versus v2: `fix-git` 0→1; all others unchanged at 0. This is not
  a candidate claim because the cap and telemetry/hygiene corrections were
  harness bring-up.
- Exceptions: 6 `NonZeroAgentExitCodeError`; zero `AgentTimeoutError`, API
  infrastructure exception, retry, or cancellation.
- Interpretation: the cap removed v2's dominant whole-task timeout pathology
  and exposed a clean quality failure distribution. Five of eleven non-passes
  directly support Hypothesis 1. Six non-passes are useful non-flip controls
  for that candidate.
- Decision: keep as the clean incumbent baseline.
- Next hypothesis: Hypothesis 1, premature completion.

## Experiment 1 — completion evidence gate

- Date: 2026-07-31
- Hypothesis: A concise general completion audit in the actor contract will
  prevent future-action and false-verification `complete` decisions, allowing
  useful work to continue without changing any resource or benchmark setting.
- Baseline evidence: five v6 failures above ended via a `complete` decision
  despite direct trace evidence that requested work or passing verification
  was absent. The successful `fix-git` control shows the loop already can
  recover from failed tools when it continues.
- Change: amend only the general `complete` contract in `prompts/actor.md` to
  require finished work and later passing evidence after a failed check; add a
  prompt-content regression test. No planner, extra model call, task-specific
  wording, or runtime budget was added.
- Expected flips: improvement concentrated in the five completion-gating
  failures; no claim of improvement on the six length-limit/capability
  controls.
- Code commit: `10e2b412080b53b3ee9e6a2169ea5ba67fe5ee4e`
- Synthetic verification:

  ```text
  bun test tests/instructions.test.ts  # 1 pass, 0 fail
  bun run typecheck                    # pass
  bun run check                        # 344 pass, 0 fail
  ```

- Evaluation source commit:
  `4260decdb3ef3112bb1e57f78e980fbafa4088f6` (candidate code commit
  `10e2b412080b53b3ee9e6a2169ea5ba67fe5ee4e`, dirty-file count 0)
- Binary SHA-256:
  `5c7e39094e6fc5605d59fc9c11c30df31ce2893d2d336315c008652defcb0946`
- Exact eval command:

  ```bash
  ./bench/run-baseline.sh subset sun-subset-rsi1
  ```

- Started: 2026-07-31 01:35:25 CDT; sole Harbor/model evaluation process
- Running observation: `overfull-hbox` remained 0. The very first decision
  used no tools and completed with “I need to inspect the files first before
  making any changes. Let me read all three files and try compiling.” This
  directly violated the new prompt contract, so the prompt-only mechanism did
  not repair that baseline failure. `openssl-selfsigned-cert` remained 0 via
  the same missing-script/length-limit path. `extract-elf` remained 0, but
  changed from a one-tool premature completion to four useful inspection
  tools followed by two capped attempts; behavior improved without a verifier
  flip. The `fix-git` control remained 1. `prove-plus-comm` flipped 0→1:
  after its first `coqc` command failed, the model corrected the rewrite,
  reran `coqc`, observed exit 0 and the `.vo`, and only then completed. This is
  the exact recovery mechanism predicted by the hypothesis.
  `chess-best-move` and `regex-log` remained 0 through their baseline
  double-cap/length-limit paths. `nginx-request-logging` remained 0 after six
  useful tools; instead of its v6 future-action `complete`, it chose `blocked`
  while saying it needed to continue. The completion-only rule displaced this
  premature exit without eliminating it. `cobol-modernization` remained 0
  through the same unsupported `COMPLETE: ...` path and did not create
  `program.py`.
  `model-extraction-relu-logits` and `sparql-university` remained 0 through
  length exhaustion. `largest-eigenval` remained 0 after a one-read
  future-action completion.
- Finished: 2026-07-31 02:41:43 CDT
- Wall time: 1h 6m 16s
- Score: **2/12 = 0.1667**, versus incumbent **1/12 = 0.0833**
- Full task comparison:

  | Task | v6 | rsi1 | Model s | Calls | Tools | Classification |
  | --- | ---: | ---: | ---: | ---: | ---: | --- |
  | `overfull-hbox` | 0 | 0 | 8 | 1 | 0 | Same future-action `complete`; rule ignored. |
  | `openssl-selfsigned-cert` | 0 | 0 | 409 | 3 | 2 | Four artifacts, missing script, then length block. |
  | `extract-elf` | 0 | 0 | 518 | 5 | 4 | More useful inspection than v6, then length block. |
  | `fix-git` | 1 | 1 | 342 | 12 | 11 | Baseline pass preserved. |
  | `prove-plus-comm` | 0 | 1 | 270 | 6 | 5 | Corrected failed check, reran it successfully, verifier passed. |
  | `chess-best-move` | 0 | 0 | 574 | 8 | 7 | Capability/length block. |
  | `regex-log` | 0 | 0 | 324 | 1 | 0 | First decision double-cap. |
  | `nginx-request-logging` | 0 | 0 | 152 | 7 | 6 | Future work displaced from `complete` to `blocked`. |
  | `cobol-modernization` | 0 | 0 | 313 | 4 | 3 | Unsupported `COMPLETE: ...`; no implementation. |
  | `model-extraction-relu-logits` | 0 | 0 | 329 | 2 | 1 | Post-read length block. |
  | `sparql-university` | 0 | 0 | 357 | 3 | 2 | Post-read length block. |
  | `largest-eigenval` | 0 | 0 | 9 | 2 | 1 | Future-action `complete`; rule ignored. |

- Gains/losses: one gain (`prove-plus-comm` 0→1), zero losses.
- Exceptions: 7 `NonZeroAgentExitCodeError`; zero `AgentTimeoutError`, API
  infrastructure exception, retry, or cancellation.
- Recorded telemetry: 139,584 input and 39,425 output tokens, again a lower
  bound because capped streaming attempts do not report usage.
- Interpretation: the falsifiable mechanism succeeded on the strongest
  failed-verification case and preserved the sole control pass, but prose
  compliance was inconsistent. It did not solve structured length exhaustion,
  and in one case merely moved an invalid completion to `blocked`.
- Decision: **keep provisionally as the Stage B winner**, but do not promote
  or claim reproducibility from one run. Run the entire fixed subset again
  unchanged; if the proof flip does not repeat, treat this result as sampling
  variance and reconsider the candidate.
- Next hypothesis after confirmation: replace the identical retry after a
  structured length failure with an explicitly concise recovery request,
  holding the existing two-attempt budget and all benchmark controls fixed.

### Experiment 1 confirmation 1

- Purpose: test whether the 2/12 result and proof-recovery flip reproduce,
  rather than promoting the luckiest single sample.
- Source commit:
  `225bc871f3a9467acd5fb8e3d9030688c204ea43` (dirty-file count 0)
- Candidate code commit:
  `10e2b412080b53b3ee9e6a2169ea5ba67fe5ee4e`
- Binary SHA-256:
  `5c7e39094e6fc5605d59fc9c11c30df31ce2893d2d336315c008652defcb0946`
- Exact command:

  ```bash
  ./bench/run-baseline.sh subset sun-subset-rsi1-confirm1
  ```

- Started: 2026-07-31 02:44:04 CDT; sole Harbor/model evaluation process
- Running observation: `overfull-hbox` remained 0 after useful inspection and
  compile work, but displaced future work into `blocked`.
  `openssl-selfsigned-cert` remained 0 and directly violated the contract with
  a summary saying it still needed to create `check_cert.py`. `extract-elf`
  remained 0 via length exhaustion. `fix-git` remained 1.
  `prove-plus-comm` independently reproduced the 0→1 flip: it replaced the
  admits, ran `coqc` successfully, observed the `.vo`, and passed the verifier.
- Finished: 2026-07-31 03:43:48 CDT
- Wall time: 59m 42s
- Score: **2/12 = 0.1667**
- Passes: `fix-git`, `prove-plus-comm` — identical to the first candidate run.
- Gains/losses versus v6: `prove-plus-comm` 0→1; zero losses.
- Exceptions: 7 `NonZeroAgentExitCodeError`; zero `AgentTimeoutError`, API
  infrastructure exception, retry, or cancellation.
- Recorded telemetry: 117,479 input and 22,390 output tokens, subject to the
  same hidden capped-attempt undercount.
- Interpretation: the candidate reproduced both its score and its exact task
  flip with a byte-identical binary. Prompt compliance remains inconsistent,
  but the failed-verification recovery is no longer a single lucky result.
- Decision: **promote to Stage B incumbent** at 2/12. Retain the completion
  contract and test while evaluating the next causal axis. Full 89-task
  promotion and another confirmation remain required before a final claim.

## Experiment 2 — length-aware retry context

- Date: 2026-07-31
- Hypothesis: When a structured streaming decision reaches the output cap, the
  existing non-stream retry repeats the same request with no evidence that the
  first attempt was too long. Keeping the same two-request and token budgets
  but telling only the retry to return one concise next action will convert
  some double-caps into usable decisions.
- Trace evidence: clean baseline, rsi1, and confirmation traces repeatedly show
  two consecutive 4,096-token attempts on the same context. This affected
  `regex-log`, `model-extraction-relu-logits`, `sparql-university`, and several
  later decisions in other tasks. The fallback is triggered by a broad catch
  in `OpenAICompatibleProvider` and receives the byte-equivalent message body.
- Planned smallest change: distinguish the SDK's
  `LengthFinishReasonError`; append a concise recovery instruction only to the
  already-existing non-stream retry. Keep two attempts, `max_tokens`, timeout,
  model, sampling, and every benchmark control unchanged. Add a synthetic
  streaming integration test that emits `finish_reason: length`, verifies the
  retry message, and proves the retry returns a valid structured decision.
- Expected effect: fewer double-cap agent exits, more tool decisions, and no
  loss of the two incumbent passes. Merely reducing wall time without verifier
  gains is not a score improvement.
- Code commit: `42fbb6b129d6f94714bc42680bd51f10ba056597`
- Synthetic verification:

  ```text
  bun test tests/openai-compatible-provider.test.ts  # 5 pass, 0 fail
  bun run typecheck                                  # pass
  bun run check                                      # 345 pass, 0 fail
  ```

  The new integration fixture streams `finish_reason: length`, proves exactly
  one non-stream retry occurs, proves its `max_tokens` is unchanged, and checks
  that only that retry receives the concise next-action instruction.
- Evaluation source commit:
  `2a0def60be6685a937ebb45b5fdd0ee2a3fb8fe9` (dirty-file count 0)
- Binary SHA-256:
  `d9638d15752186982e520bc0d321c35a7e371643985e60accb1272e7b38530c0`
- Exact command:

  ```bash
  ./bench/run-baseline.sh subset sun-subset-rsi2
  ```

- Started: 2026-07-31 03:46:37 CDT; sole Harbor/model evaluation process
- Finished: 2026-07-31 04:49:42 CDT
- Wall time: 1h 03m 03s
- Score: **2/12 = 0.1667**
- Passes: `fix-git`, `prove-plus-comm` — identical to both incumbent runs.
- Gains/losses versus the incumbent: zero gains and zero losses.
- Exceptions: 7 `NonZeroAgentExitCodeError`; zero `AgentTimeoutError`, API
  infrastructure exception, retry, or cancellation.
- Recorded telemetry: 172,366 input and 31,222 output tokens, subject to the
  same hidden capped-attempt undercount.
- Mechanism observations:
  - `extract-elf`, `regex-log`, `sparql-university`, and
    `largest-eigenval` exhausted the original 4,096-token decision and then
    exhausted the recovery request as well.
  - Recovery did return usable structured actions during
    `nginx-request-logging` and `model-extraction-relu-logits`, proving that the
    production path was exercised. Neither task passed. Nginx continued to 13
    tool calls and 809.0 seconds of model time before a later double-cap.
  - Five tasks never exercised the mechanism. Two incumbent passes were
    preserved; `cobol-modernization` and `chess-best-move` still selected
    unsupported early completion, while `openssl-selfsigned-cert` still
    selected an unsupported blocker.
  - The final `largest-eigenval` trial inspected the implementation and ran its
    evaluation but made no edit; its capped decision plus capped recovery took
    163.2 seconds and ended with the normal length-limit error.
- Interpretation: the recovery hint is understood occasionally, but it does
  not reliably interrupt GLM-5.2's long reasoning mode. It produced no
  verifier gain and can extend an ultimately failing trajectory. The
  falsifiable score criterion was not met.
- Decision: **revert**. Candidate 1 remains the Stage B incumbent at 2/12.
  Preserve this commit and result as negative evidence; do not carry the
  recovery prompt into the next candidate. Revert commit:
  `56d693e3a33d382c3587ba397378469dcf00aec8`; typecheck and all 344 tests pass
  after the revert.
- Next hypothesis: the remaining early exits often contradict the actor prompt
  while still satisfying the bare structured schema. Put the continue,
  complete, and blocked semantics next to their corresponding schema variants
  so the model receives them at the point where it chooses a decision. Test
  this without changing calls, tokens, tools, or benchmark controls.

## Experiment 3 — schema-proximal decision semantics

- Date: 2026-07-31
- Hypothesis: GLM-5.2 follows the structured decision shape more reliably than
  distant prose. Describing `tool`, `complete`, and `blocked` directly on their
  JSON Schema variants will reduce unsupported terminal decisions without
  adding a model call or changing any resource budget.
- Trace evidence: in the incumbent confirmation,
  `cobol-modernization` chose `complete` while saying it still needed to
  inspect the inputs; `openssl-selfsigned-cert` chose `blocked` despite naming
  two available ways to continue; and `chess-best-move` chose `complete` for an
  inability report. Similar contradictions occurred in the first incumbent
  run. These decisions satisfy the existing schema because its variants have
  no descriptions, even though they contradict the actor instructions.
- Smallest planned change: add concise, general descriptions to the three
  decision variants. Keep the actor prompt, loop, tools, model calls, token
  budget, and all evaluation controls unchanged.
- Synthetic test: inspect the actual `response_format` request received by a
  local fake Chat Completions server and assert all three descriptions are
  present in its JSON Schema. Run typecheck and the full unit suite before
  evaluation.
- Expected effect: at least one premature terminal decision becomes continued
  tool use and a verifier pass, with both incumbent passes preserved. More
  tool use without a score gain is insufficient.
- Code commit: `79d64ac665dd62dbe8398496ce84ed1d6a193b07`
- Synthetic verification:

  ```text
  bun test tests/openai-compatible-provider.test.ts  # 4 pass, 0 fail
  bun run typecheck                                  # pass
  bun run check                                      # 344 pass, 0 fail
  ```

  The provider fixture inspected the actual outgoing request and found all
  three descriptions on the corresponding `anyOf` variants.
- Evaluation source commit:
  `31d51d86b4f30d3863e703e1a02cc2e8cce48af5` (dirty-file count 0)
- Binary SHA-256:
  `487b0e2215aea96c960d1c4bffb58477743835b40c1230e76b93182b9b0ad053`
- Exact command:

  ```bash
  ./bench/run-baseline.sh subset sun-subset-rsi3
  ```

- Started: 2026-07-31 04:53:06 CDT; sole Harbor/model evaluation process
- Finished: 2026-07-31 05:55:35 CDT
- Wall time: 1h 02m 27s
- Score: **1/12 = 0.0833**
- Passes: `prove-plus-comm` only.
- Gains/losses versus the incumbent: zero gains;
  `fix-git` regressed 1→0.
- Exceptions: 6 `NonZeroAgentExitCodeError`; zero `AgentTimeoutError`, API
  infrastructure exception, retry, or cancellation.
- Recorded telemetry: 154,680 input and 31,354 output tokens, subject to the
  same hidden capped-attempt undercount.
- Mechanism observations:
  - The descriptions did alter several trajectories. `openssl-selfsigned-cert`
    created all requested artifacts instead of blocking, `chess-best-move`
    tried four tools instead of stopping after two, and
    `cobol-modernization` inspected its source and data instead of stopping on
    its first decision.
  - The core terminal-choice behavior did not hold. After its checker failed,
    `openssl-selfsigned-cert` chose `complete` and claimed it had passed.
    After image analysis failed, `chess-best-move` chose `complete` to describe
    that unperformed analysis. `cobol-modernization` chose `complete` while
    saying it still needed to run the program. Nginx chose `complete` while
    saying it could not start the service and needed another action.
  - `fix-git` found and cherry-picked the correct dangling commit, then only
    read the conflicted file. It falsely claimed it had resolved, staged, and
    completed the cherry-pick, causing the incumbent pass to regress.
  - Six tasks ended in length errors. Four double-capped after some inspection;
    `regex-log` double-capped before its first tool. On
    `largest-eigenval`, one 4,094-token decision barely produced a valid
    environment-check action after 326.5 seconds, and the next decision
    double-capped. The schema text did not solve this independent class.
- Interpretation: schema-proximal text can nudge GLM-5.2 toward more tool use,
  but it does not enforce the terminal semantics and introduced a pass
  regression. The candidate is strictly dominated by the confirmed 2/12
  incumbent.
- Decision: **revert**. Retain Candidate 1 only. Revert commit:
  `be6fc54ff2d6315a694189fbab6dfe88f85bb0b2`; typecheck and all 344 tests pass
  after the revert.
- Next stage: Candidate 1 has beaten the clean subset baseline in two
  byte-identical runs. Freeze further Stage B prompt experiments and obtain
  full-suite evidence for the clean baseline and retained incumbent under the
  same 89-task contract.

## Stage C — matched full-suite evaluation

The runner can now upload a historical binary from a clean detached worktree
while retaining the same current Harbor adapter. Runner-only commit:
`44a64bddbd12e86b3a82e58d57aa6b906f72916b`; `bash -n` passes. This does not
alter the task, model request, verifier, or any resource control.

### Clean full baseline

- Source: `879ef464327330860fe493b0a1afddc37db16c34`
- Detached worktree: `/project/inniang/sun-eval-baseline-879ef`
- Dirty-file count: 0
- Binary SHA-256:
  `501d150f3b287136ec0ad0a5c3a6520567aed6d3b5131bebe2fd38dbe5078775`
  — byte-identical to the clean v6 subset baseline.
- Exact command:

  ```bash
  SUN_EVAL_BINARY=/project/inniang/sun-eval-baseline-879ef/dist/sun \
  SUN_EVAL_SOURCE_DIR=/project/inniang/sun-eval-baseline-879ef \
    ./bench/run-baseline.sh full sun-full-baseline-v1
  ```

- Dataset size: 89 tasks; 1 running and 88 pending at launch.
- Started: 2026-07-31 05:58:49 CDT; sole Harbor/model evaluation process.
- Score / exceptions / telemetry: pending.
- Interim checkpoint at 10/89 (2026-07-31 06:54 CDT): **0/10**, 6
  `NonZeroAgentExitCodeError`, zero infrastructure exception, retry, timeout,
  or cancellation; 94,889 input and 15,597 recorded output tokens. The six
  agent errors were length-limit exits. The four normal exits also scored zero
  and included unsupported future-work completions on `circuit-fibsqrt`,
  `overfull-hbox`, and `path-tracing`. This is a progress checkpoint, not a
  final score or a basis for early stopping.
- Active diagnostic trace in task 13, `install-windows-3-11` (2026-07-31
  07:20–07:22 CDT): after a valid 307.7-second model decision, the baseline
  issued `pkill -f 'qemu-system.*win311'` inside the same shell command whose
  command line contained that pattern. The tool exited 143 before the launch.
  The agent then proved QEMU could start with a narrower test, but repeated the
  same broad `pkill -f` construction on the next full launch and again exited
  143. It tried a script-file workaround in the same parent command, self-killed
  a third time, and finally recovered by invoking that already-written script
  in a separate tool call. QEMU then ran with VNC and control sockets, but the
  agent found a black framebuffer and its final 199.8-second decision hit the
  output cap. Final result: reward 0, `NonZeroAgentExitCodeError`, 13 tools, 14
  model calls, about 23m52s wall time, and no Harbor retry or infrastructure
  exception. This is durable trace evidence for both the process-self-kill and
  repeated-action hypotheses; it also shows that separating script creation
  from execution is a viable no-resource recovery mechanism.
  A host-side synthetic probe then isolated command transport using a unique
  runtime-generated marker: the current `bash -lc <script>` argv transport
  exited 143 with no output, while feeding the identical script to
  `bash -l -s` over stdin exited 0 and printed `survived`. This reproduces the
  mechanism without a benchmark task or solution and identifies a minimal,
  general candidate for later testing; no production code has changed yet.
- First full-baseline pass at 14/89 (2026-07-31 07:38 CDT):
  `log-summary-date-ranges` passed after reading one sample, writing
  `summary.csv`, and verifying its 15 rows and date windows. Aggregate became
  **1/14 = 0.0714**, with 9 `NonZeroAgentExitCodeError` trials and zero retry,
  timeout, cancellation, or infrastructure exception. This successful,
  short-horizon trajectory is a control against treating every baseline task
  as an inference or harness failure.
- Reconstructed checkpoints after the supervising session was interrupted;
  these are exact sums of the immutable per-trial `result.json` files ordered
  by recorded start time, not estimates from the later aggregate:

  | Completed | Local finish | Score | Agent errors | Other errors | Input | Output | New passes |
  | ---: | --- | ---: | ---: | ---: | ---: | ---: | --- |
  | 20 | 08:02:58 CDT | 2/20 | 11 | 0 | 469,943 | 55,628 | `vulnerable-secret` |
  | 30 | 08:43:02 CDT | 3/30 | 15 | 0 | 533,796 | 76,680 | `git-leak-recovery` |
  | 40 | 09:48:18 CDT | 4/40 | 22 | 0 | 663,613 | 103,417 | `fix-git` |
  | 50 | 10:44:55 CDT | 4/50 | 27 | 1 | 790,457 | 130,915 | none |
  | 60 | 12:20:46 CDT | 4/60 | 36 | 1 | 1,092,935 | 174,309 | none |
  | 70 | 13:33:10 CDT | 5/70 | 42 | 2 | 1,166,534 | 188,509 | `polyglot-c-py` |
  | 80 | 14:12:37 CDT | 5/80 | 48 | 2 | 1,234,742 | 197,281 | none |
  | 89 | 15:23:30 CDT | 5/89 | 53 | 3 | 1,509,375 | 235,036 | none |

  The one non-agent error was `qemu-alpine-ssh`: its Singularity task server
  died during environment preparation because the image provided Python 3.9
  while the fetched pip bootstrap required Python 3.10. Sun never started,
  `agent_result` and verifier result were null, and Harbor recorded
  `RuntimeError` with no retry. Treat this as benchmark infrastructure failure,
  not model capability or a harness regression; do not selectively rerun or
  omit it from the 89-task result.
- Task 51, `sanitize-git-repo` (finished 11:00:33 CDT), produced the first
  `AgentTimeoutError` of this full run. It spent the fixed 15m38s wall budget
  on repeated broad secret searches, accumulated 180,682 input and 6,315
  recorded output tokens, and made no edit. One decision alone took 369.6s
  with a 47,212-token prompt. Final aggregate: **4/51 = 0.0784**, 27
  `NonZeroAgentExitCodeError`, 1 `AgentTimeoutError`, 1 environment
  `RuntimeError`, and zero retry. This directly supports Hypothesis 4's
  context-growth/repeated-discovery mechanism and is not an API/provider fault.
- Task 54, `torch-tensor-parallelism`, had two distinct failures. Sun's first
  decision exhausted the output cap after 323.7s without a tool call or file,
  so the primary result is reward 0 / `NonZeroAgentExitCodeError`. The
  unchanged distributed verifier then remained blocked until its HTTP request
  timed out at 600s (inside Harbor's 900s verifier envelope), leaving
  `verifier_result` null. Harbor's aggregate retains only the earlier agent
  exception. Keep the zero and do not rerun it; classify the generation as an
  agent failure and the additional delay/null verifier result as verifier-side
  infrastructure behavior.
- Task 58, `cobol-modernization`, is a pre-registered full-suite target for
  Candidate 1. The clean baseline read the source, then a data-inspection
  command ended 127 because `xxd` was unavailable. It returned `COMPLETE`
  anyway while stating: “My next step is to compile and run the COBOL program
  ... then implement /app/program.py.” No implementation existed; the normal
  exit scored 0. This directly matches the candidate's future-action and
  failed-check completion hypothesis. Aggregate at 58: **4/58 = 0.0690**.
- Task 60, `pypi-server`, produced the second `AgentTimeoutError`. It built the
  package and distributions, launched a temporary server, and attempted an
  install/function check, but killed that server and then spent the remaining
  fixed 900-second agent budget diagnosing another listener on required port
  8080. It never left the requested server running. Result: reward 0, 41,058
  input and 16,377 recorded output tokens. This is process/background-service
  handling plus inefficient diagnosis, not a provider or Harbor failure; it
  is not a completion-gate target because the baseline did not terminate by
  claiming completion.
- Task 62, `hf-model-inference`, failed before Sun started:
  `EnvironmentStartTimeoutError` after the fixed 600-second image-conversion
  limit, with null agent and verifier results. Harbor moved to task 63 but left
  the timed-out `singularity pull` alive for at least another 45 seconds,
  creating unintended overlap. After confirming its PID, parent, command, and
  finalized failed result, the supervisor sent SIGTERM only to that stale pull;
  it exited. No retry occurred, the task remains a zero, and the zero-byte
  Harbor lock file was left untouched. This intervention restored the frozen
  one-process condition rather than adding resources or selecting a result.
- Task 63, `sparql-university`, is a second pre-registered full-suite target
  for Candidate 1. The clean baseline successfully read both halves of the
  graph, then returned `COMPLETE` with no diff while saying: “I need to read
  the rest of the file and then construct the SPARQL query.” It exited
  normally and scored 0. This is an exact future-action completion after
  successful discovery, with no command, provider, or infrastructure failure
  to confound the candidate comparison.
- Tasks 64–65, `filter-js-from-html` and `largest-eigenval`, both scored 0
  with `NonZeroAgentExitCodeError`. Task 64 exhausted the output cap on its
  first 321.8-second decision and made no tool call. Task 65 made two fast,
  relevant reads, then exhausted the same cap on a 327.9-second third decision
  before editing. Their small prompts distinguish these events from context
  growth, and neither is a completion-gate target.
- Task 66, `polyglot-c-py`, passed, bringing the aggregate to **5/66 =
  0.0758**. Its 308.8-second edit decision produced 3,809 completion tokens
  without hitting the 4,096-token cap, providing a successful long-generation
  control. The final response said it would verify both interpreters but
  stopped without a post-write tool call. Candidate 1 should cause that
  validation to occur; because the baseline artifact already passed, record
  this trial as a possible regression as well as a completion-contract test.
- Task 67, `query-optimize`, wrote an attempted solution, then had two
  120-second post-edit validation timeouts and one exit-127 check. Its final
  326.2-second decision exhausted the output cap, so the primary result is
  reward null / `NonZeroAgentExitCodeError`, not a false completion. The
  unchanged verifier then ran for about ten more minutes and returned no
  reward. Classify this as generation failure layered with verifier-side
  timeout behavior, not a completion-gate target.
- Task 68, `fix-ocaml-gc`, made two relevant repository inspections and then
  exited `BLOCKED: No next action chosen`, with no edit and reward 0. This is
  an action-selection failure rather than an explicit completion. Task 70,
  `bn-fit-modify`, similarly blocked after discovering missing Python
  libraries while saying it still needed to install them. Candidate 1 does
  not directly address either failure.
- Task 69, `pytorch-model-cli`, is a third clean full-suite Candidate 1 target.
  It made no tool call and returned `COMPLETE: I'll start by examining the
  model definition ...`, then exited normally with reward 0.
- At the frozen 70-task checkpoint, a case-insensitive scan of agent handoffs
  for explicit future-action words (`need`, `next`, `will`, `let me`, `then`,
  `remain`, `todo`, or `start`) found 18 normal `COMPLETE` exits. Seventeen
  scored zero; only `polyglot-c-py` passed. This scan was performed and
  recorded before the Candidate 1 full run. It is broad trace evidence for
  the completion-contract hypothesis and also pre-registers the one observed
  passing trajectory at regression risk.
- Task 71, `password-recovery`, made two successful forensic inspections and
  then returned only `COMPLETE: ...`, with no answer or artifact. It exited
  normally and scored 0. This evidence-free completion is a Candidate 1 target
  but is kept separate from the stricter future-action text matcher.
- Tasks 72 and 74, `feal-differential-cryptanalysis` and
  `sqlite-db-truncate`, each made useful reads before a small-context decision
  exhausted the output cap (327.1s and 319.1s respectively). Task 78,
  `adaptive-rejection-sampler`, successfully installed its required R runtime
  before its 326.9-second implementation decision hit the same cap. Task 79,
  `gpt2-codegolf`, made several inspections, had a failed binary-header
  command, and then capped on a 165.5-second recovery decision. None produced
  an edit or explicit completion, so none directly tests Candidate 1.
- Tasks 73 and 75 are additional exact Candidate 1 targets. `sam-cell-seg`
  made two failed inspection calls, then returned `COMPLETE` saying it would
  start by inspecting the environment; `fix-code-vulnerability` read only the
  first 100 lines and returned `COMPLETE` saying it would continue analyzing
  the file. Both exited normally with no diff and reward 0. Task 77,
  `modernize-scientific-stack`, successfully read the legacy script, config,
  and sample data, then returned `COMPLETE` saying “Now I'll create” the
  requested files; it also had no diff and reward 0. That last phrasing is
  tracked as evidence-free future work but does not match the frozen word-list
  scan below.
- Tasks 76 and 80, `make-doom-for-mips` and `mcmc-sampling-stan`, exited
  `BLOCKED` while describing the reads or checks they still needed to issue.
  They scored 0 but are not completion-gate targets.
- At the exact 80-task checkpoint, the same frozen case-insensitive
  future-action matcher used at task 70 found 20 normal `COMPLETE` exits: 19
  zeros and the one `polyglot-c-py` pass. This is an increase of two zero-score
  targets without changing the matcher after seeing later traces. The
  `password-recovery` ellipsis and `modernize-scientific-stack` “Now I'll
  create” handoffs are recorded separately rather than retroactively widening
  the count.
- Task 81, `financial-document-processor`, made one failed OCR/PDF environment
  probe and then returned `COMPLETE` saying only that it had started probing;
  it produced no requested result and scored 0. This is another evidence-free
  Candidate 1 target outside the strict future-word count. Task 82,
  `mteb-retrieve`, successfully ran the requested embedding retrieval and had
  its answer in context, but its final 170.5-second decision hit the output
  cap before submission. Classify the latter as correct work with failed
  completion submission due to generation length, not false completion.
- Task 83, `large-scale-text-editing`, made one valid input inspection and then
  exhausted the output cap after 321.8 seconds without editing. Task 84,
  `code-from-image`, successfully built a fallback image renderer, then
  returned `COMPLETE` while saying it still needed to re-render the image;
  that normal zero is an additional direct Candidate 1 target.
- Task 85, `portfolio-optimization`, is also a direct target: it read two of
  the required files, then returned `COMPLETE` saying it next needed to read
  the remaining files before implementing. It scored 0 with no exception.
  The unchanged frozen future-action scan therefore finishes at 22 explicit
  `COMPLETE` exits: 21 zeros and the one passing `polyglot-c-py` control.
- Task 86, `path-tracing-reverse`, created `image.ppm` and performed extensive
  reverse engineering, but a 453.4-second final decision hit the output cap;
  reward 0 / `NonZeroAgentExitCodeError`. Task 87,
  `llm-inference-batching-scheduler`, inspected the inputs and baseline, then
  capped after 362.8 seconds with no edit. Task 89,
  `configure-git-webserver`, reached a successful end-to-end push/deploy check
  but its final 328.8-second decision capped; it also scored 0. These are
  generation-length failures rather than false-completion exits.
- Task 88, `qemu-startup`, failed before Sun ran because its task server died;
  Harbor recorded `RuntimeError`, null reward, and no agent log. Keep it as a
  zero and classify it as environment infrastructure, with no selective rerun.
- **Final clean full baseline (89/89): 5/89 = 0.05618.** Trial time was
  2026-07-31 05:58:54–15:23:30 CDT (9h24m37s). The five passes were
  `log-summary-date-ranges`, `vulnerable-secret`, `git-leak-recovery`,
  `fix-git`, and `polyglot-c-py`. Error taxonomy: 51
  `NonZeroAgentExitCodeError`, 2 `AgentTimeoutError`, 2 environment
  `RuntimeError`, and 1 `EnvironmentStartTimeoutError`; 33 trials had no
  exception, and five total rewards were null. Token totals were 1,509,375
  input and 235,036 output. Harbor made zero retries. No trial was omitted,
  selectively rerun, or reclassified as a success.

### Retained incumbent full run

- Retained production mechanism: Candidate 1 completion evidence contract.
- Evaluation source commit:
  `b52b8ff74e825cd5180bda1fcdfa2c99b686afb1` (Candidate 1 production code
  plus ledger-only commits; production mechanism remains commit `10e2b41`).
- Expected binary SHA-256:
  `5c7e39094e6fc5605d59fc9c11c30df31ce2893d2d336315c008652defcb0946`
- Exact command: `./bench/run-baseline.sh full sun-full-rsi1-v1`
- Launched 2026-07-31 23:58 CDT only after the clean full baseline reached
  89/89 and all baseline Harbor/container processes exited. Frozen controls
  are identical: dataset, model endpoint, 4,096 output cap, context, tool and
  command limits, concurrency 1, attempts 1, timeout multiplier 1.0, and
  infrastructure-only retry policy. Result pending.
- First matched checkpoint, 10/89 (2026-08-01 01:39:41 CDT): **0/10**,
  identical reward to the same ten baseline tasks (**0/10**), with zero
  retries. Candidate exceptions were 8 `NonZeroAgentExitCodeError`, 1
  `MemoryLimitExceededError`, and 1 normal exit; one reward was null. Candidate
  token use was 615,646 input / 56,285 output versus 94,889 / 15,597 for the
  exact same baseline task set (6.49x input and 3.61x output), with no reward
  gain.
- The completion contract had clear causal behavioral effects without reward
  conversion. On `circuit-fibsqrt`, `build-pov-ray`, `overfull-hbox`, and
  `path-tracing`, Candidate 1 issued the reads, builds, or reverse-engineering
  actions that baseline had described as future work in `COMPLETE`. All four
  still scored zero after later output-cap failures (168.3s, 197.5s, 327.6s,
  and 231.7s final capped decisions respectively). `build-pov-ray` also spent
  24m40s cycling through source mirrors, and `path-tracing` accumulated a
  36,706-token prompt from disassembly before failing. This is evidence that
  honest continuation alone exposes, but does not solve, repeated discovery,
  context growth, and generation-length failures.
- The prompt is not a hard invariant: `video-processing` still returned
  `COMPLETE: Need to analyze the example video content ...` after one
  inspection and scored 0. Enforcing evidence in harness code remains a
  distinct future hypothesis if this prompt-only candidate does not improve
  the full score.
- `compile-compcert` recovered from an invalid source URL, configured an
  external Coq-compatible Flocq, and reached a real rebuild, but ran
  `make -j"$(nproc)"` under the unchanged benchmark memory limit and ended
  `MemoryLimitExceededError`. Keep the null reward and do not increase memory,
  concurrency, timeout, or rerun the task.
- First full-suite reward flip at 16/89: `openssl-selfsigned-cert` changed
  **baseline 0 → Candidate 1 pass**. This was pre-registered from the clean
  baseline, which had returned `COMPLETE` while saying it still needed to
  create `/app/check_cert.py`. Candidate 1 instead created the certificate,
  key, combined PEM, verification text, and executable check script; it then
  ran the script and OpenSSL verification successfully before completing.
  Aggregate became **3/16**, versus **2/16** for the exact same matched task
  set. This is the first clean reward evidence for the completion-contract
  mechanism, not a post-hoc or selectively rerun gain.
- Exact matched checkpoint at 20/89 (2026-08-01 02:41:05 CDT): Candidate 1
  **3/20 versus baseline 2/20**, with one gain
  (`openssl-selfsigned-cert`), zero losses, and zero retries. Candidate token
  use was 808,443 input / 89,001 output versus baseline 469,943 / 55,628 for
  the identical task set (1.72x / 1.60x). Candidate exceptions were 13
  `NonZeroAgentExitCodeError`, 1 `MemoryLimitExceededError`, and 6 normal
  exits; one reward was null. The gain is real at this checkpoint, but the
  efficiency regression is also real and must be included in the final
  decision.
- Two later baseline targets show inconsistent prompt adherence:
  `crack-7z-hash` returned `COMPLETE: Continuing ...`, and
  `feal-linear-cryptanalysis` returned `COMPLETE` while saying it still needed
  to inspect data and build the attack. Both remained normal-exit zeros.
  `polyglot-rust-c` and `cancel-async-tasks` then remained baseline-equivalent
  zeros through first-decision output-cap failures. This supports evaluating a
  hard harness-side completion gate separately after the prompt-only full run.
- First confirmed regression at 23/89: `git-leak-recovery` changed **baseline
  pass → Candidate 1 zero**, exactly offsetting the earlier gain in the matched
  aggregate. Candidate correctly found the dangling secret blob, but the bash
  command intended to write `/app/secret.txt` contained an unterminated quote
  and exited 2. It then ignored the completion contract and returned only
  `COMPLETE: ...`; no secret file existed, so the normal exit scored 0. At this
  point the matched task score was tied, with one gain and one loss. This is a
  genuine regression and must not be hidden by reporting only the pre-loss
  20-task checkpoint.
- Exact matched checkpoint at 30/89 (2026-08-01 03:45:45 CDT): Candidate 1
  **3/30 versus baseline 3/30**, with the same one gain
  (`openssl-selfsigned-cert`) and one loss (`git-leak-recovery`), and zero
  retries. Candidate token use was 943,576 input / 114,885 output versus
  baseline 533,796 / 76,680 for the identical task set (1.77x / 1.50x).
  Candidate exceptions were 20 `NonZeroAgentExitCodeError`, 1
  `MemoryLimitExceededError`, and 9 normal exits, versus 15 nonzero agent
  exits and 15 normal exits in baseline. The prompt-only mechanism is thus
  score-neutral and substantially less efficient through this checkpoint.
- Tasks 29–30 further isolate the remaining completion-control problem.
  `custom-memory-heap-crash` read only `main.cpp` and then exited normally with
  `COMPLETE: I need to read the remaining source files to diagnose the crash.`
  This is an unambiguous runtime violation of the new prompt contract.
  `build-cython-ext` did continue past its initial inspection and attempted a
  build, but after a malformed verification command it returned `BLOCKED`
  while saying it needed to diagnose and fix the project. It used 53,606 input
  and 3,932 output tokens and remained a zero. These traces support testing a
  narrow harness-side rejection of future-action completion decisions as a
  separate candidate; they do not support retaining Candidate 1 yet.
- Candidate 1 full run finished 2026-08-01 10:15:05 CDT with **6/89 =
  0.06742**, versus the clean baseline **5/89 = 0.05618**. No task was
  omitted or rerun and Harbor made zero retries. Trial wall time was 10h16m05s
  versus baseline 9h24m37s. Candidate token use was 2,177,490 input / 284,373
  output versus 1,509,375 / 235,036 (1.443x / 1.210x), so the small score gain
  came with a material efficiency regression.
- Exact matched checkpoints after task 30:

  | Completed | Baseline | Candidate 1 | Candidate input/output |
  | ---: | ---: | ---: | ---: |
  | 40 | 4 | 4 | 1,164,243 / 164,204 |
  | 50 | 4 | 4 | 1,312,393 / 181,355 |
  | 60 | 4 | 4 | 1,631,844 / 206,755 |
  | 70 | 5 | 4 | 1,703,534 / 225,521 |
  | 80 | 5 | 6 | 1,896,287 / 239,944 |
  | 89 | 5 | 6 | 2,177,490 / 284,373 |

- Full task flips were four gains and three losses:

  | Task | Baseline | Candidate 1 | Interpretation |
  | --- | ---: | ---: | --- |
  | `openssl-selfsigned-cert` | 0 | 1 | Causal target: continued, created the missing script, and verified all artifacts. |
  | `prove-plus-comm` | 0 | 1 | Causal target: wrote the proof, observed a failed `coqc`, repaired it, then passed `coqc`. |
  | `sqlite-db-truncate` | 0 | 1 | Useful but likely sampling variance: baseline capped during analysis; candidate manually recovered all rows. |
  | `fix-code-vulnerability` | 0 | 1 | Causal target: baseline promised future analysis; candidate continued, fixed CWE-93, and passed 367 tests. |
  | `git-leak-recovery` | 1 | 0 | Malformed quoted Bash command exited 2; candidate ignored the contract and returned `COMPLETE: ...`. |
  | `fix-git` | 1 | 0 | Cherry-pick remained conflicted, but a `; echo; git status` command masked the failure with exit 0; candidate falsely completed. |
  | `polyglot-c-py` | 1 | 0 | First model decision exhausted the 4,096-token cap; no tool ran and streaming usage was not recorded. |

  The three causal gains support the hypothesis, while the SQLite gain and
  Polyglot loss demonstrate substantial sampling variance. The two Git losses
  demonstrate that prompt adherence is not a harness invariant.
- Applying the frozen baseline future-action matcher to the final first line
  of normal `COMPLETE` handoffs found **12/12 zero-scoring Candidate 1
  violations**, versus baseline **22 matches: 21 zeros and one pass**. Thus
  the prompt reduced this failure signature but did not eliminate it. Examples
  include `custom-memory-heap-crash`, `modernize-scientific-stack`,
  `mteb-retrieve`, and `video-processing`.
- Candidate exceptions: 55 `NonZeroAgentExitCodeError`, 3
  `AgentTimeoutError`, 1 `MemoryLimitExceededError`, 2 environment
  `RuntimeError`, and 28 normal exits. Baseline had 51 nonzero agent exits, 2
  agent timeouts, 1 environment-start timeout, 2 runtime errors, and 33 normal
  exits. Both runs had five null rewards. These totals include all
  infrastructure failures as zeros.
- Interpretation/decision: **promising, not promoted**. The full score is one
  task higher and three gains directly match the pre-registered mechanism,
  but a single 6-versus-5 run with seven flips and worse efficiency is not a
  reproducible improvement. Keep the code unchanged and run an identical full
  confirmation before retaining or reverting it. If it does not reproduce,
  replace the prompt-only change with a narrow harness-side completion
  validator rather than stacking that validator on an unconfirmed incumbent.

### Candidate 1 full confirmation 1

- Launched: 2026-08-01 11:53:43 CDT
- Evaluation source commit:
  `32e7618293e636657515d7615dd2839bf4d49ffc` (production mechanism remains
  commit `10e2b412080b53b3ee9e6a2169ea5ba67fe5ee4e`; later commits are ledger
  only)
- Binary SHA-256:
  `5c7e39094e6fc5605d59fc9c11c30df31ce2893d2d336315c008652defcb0946`
- Exact command:

  ```bash
  ./bench/run-baseline.sh full sun-full-rsi1-confirm1
  ```

- Frozen controls are unchanged from baseline and the first candidate full
  run: all 89 tasks, GLM-5.2, 4,096 output cap, 262,144 context, 200 tool
  calls, 120-second commands, concurrency 1, attempts 1, timeout multiplier
  1.0, and only the four pinned API-infrastructure retry classes. Source was
  clean at launch; Harbor started one trial with 88 pending and zero retries.
- Status: running. This is a complete independent run, not a selective rerun
  of either gains or failures.

## Experiment 2 — harness-side unfinished-completion gate (prepared)

- Date: 2026-08-01
- Hypothesis: Candidate 1's prompt reduces but cannot prevent explicit
  future-action completion. If the agent loop rejects a `complete` summary
  that says the agent itself still has work and gives one corrective turn,
  those false normal exits will become useful actions without an unbounded
  retry loop. The falsifiable primary measure is the frozen future-action
  signature; the secondary measure is reward, with the baseline
  `polyglot-c-py` pass pre-registered as a regression control.
- Trace evidence: the first Candidate 1 full run still had 12 strict
  future-action `COMPLETE` zeros. Examples include “I need to read the
  remaining source files”, “Need to analyze”, and “Next I need to inspect”.
  The prompt was present in every request, so these are direct enforcement
  failures rather than missing instructions.
- Smallest general change: recognize only explicit first-person unfinished
  language (`I/we need to`, first-person future tense, `let me`, `next step`,
  subjectless `Need to`, `Continuing`, and explicit `not ... yet`). On the
  first match, emit a visible `completion_rejected` runtime/history event and
  ask for a relevant tool or a concrete `blocked` decision. A second match
  ends blocked, preventing a model-only retry loop. Do not infer task
  completion from benchmark names, files, verifier state, or expected output.
- Safety boundaries: plan-mode handoffs are exempt because a plan necessarily
  describes future work. Active recursive goals with verdict `continue` are
  exempt because they finish one turn while explicitly preserving later work.
  Ordinary outcome text such as “The next release is Tuesday” is not matched.
- Code commit: `5c43d9bcf6711b6dccc02d28d693681831dd8970`
- Synthetic tests:

  ```text
  bun test tests/completion-guard.test.ts  # 4 pass, 0 fail
  bun run typecheck                        # pass
  bun run check                            # 348 pass, 0 fail
  ```

  The first parallel full-suite attempt had four timing-only failures in
  pre-existing process/publish timeout tests and left two newly created
  CPU-spin fixtures alive. After identifying and stopping only those two
  recent test process groups, the three affected files passed sequentially
  (7 + 9 + 10 tests), then the normal full command passed all 348 tests. An
  older pre-existing fixture process was deliberately left untouched.
- Evaluation isolation/status: **prepared, not built or evaluated**. Candidate
  1 confirmation recorded clean source commit `32e7618` before this change and
  continues to use binary SHA-256 `5c7e3909...0946`; that binary hash remained
  unchanged after this commit. Experiment 2 will not enter a benchmark run
  until Candidate 1 confirmation decides whether the prompt is retained or
  reverted, so the causal axes remain separate.

### Candidate 1 confirmation checkpoint at 68/89

- Exact matched prefix checkpoint: **9/68 versus baseline 5/68**. Candidate
  1 confirmation had five gains and one loss so far:

  | Task | Baseline | Confirmation |
  | --- | ---: | ---: |
  | `log-summary-date-ranges` | 1 | 0 |
  | `constraints-scheduling` | 0 | 1 |
  | `prove-plus-comm` | 0 | 1 |
  | `kv-store-grpc` | 0 | 1 |
  | `sqlite-with-gcov` | 0 | 1 |
  | `count-dataset-tokens` | 0 | 1 |

- Confirmation token use through this prefix was 1,703,974 input / 218,345
  output versus baseline 1,156,997 / 186,911 (1.473x / 1.168x). Harbor has
  recorded two retries, both subject to the unchanged API-infrastructure-only
  retry policy; no task was selectively rerun. The confirmation remains live
  with 20 tasks pending, so this is evidence of a stronger interim result,
  not yet a final Candidate 1 promotion.

### Candidate 1 full confirmation 1 result

- Finished: 2026-08-01 22:57:01 CDT (UTC `2026-08-02T03:57:01Z`)
- Exact command: `./bench/run-baseline.sh full sun-full-rsi1-confirm1`
- Binary SHA-256 remained
  `5c7e39094e6fc5605d59fc9c11c30df31ce2893d2d336315c008652defcb0946`.
- Score: **11/89 = 0.12360**, versus clean baseline **5/89 = 0.05618**.
  This is seven gains and one loss:

  | Task | Baseline | Confirmation 1 |
  | --- | ---: | ---: |
  | `log-summary-date-ranges` | 1 | 0 |
  | `constraints-scheduling` | 0 | 1 |
  | `prove-plus-comm` | 0 | 1 |
  | `kv-store-grpc` | 0 | 1 |
  | `sqlite-with-gcov` | 0 | 1 |
  | `count-dataset-tokens` | 0 | 1 |
  | `mteb-retrieve` | 0 | 1 |
  | `code-from-image` | 0 | 1 |

- The causal completion signature replicated strongly: the frozen first-line
  future-action matcher found **7 normal `COMPLETE` matches (6 zeros, 1
  pass)**, versus baseline **22 matches (21 zeros, 1 pass)**. Candidate 1's
  prompt therefore reduced—but did not eliminate—false completion. The
  remaining seven are direct targets for the prepared harness gate.
- Confirmation totals: 2,351,534 input / 309,625 output tokens, 11h03m15s
  wall time, 2 infrastructure retries, 1 `AgentTimeoutError`, 61
  `NonZeroAgentExitCodeError`, 2 environment `RuntimeError`s, and 25 normal
  exits. There were 3 null rewards. Relative to baseline this is 1.558x input,
  1.317x output, and 1.175x wall time; the resource settings themselves were
  unchanged.
- Interpretation: **strongly promising and replicated, but awaiting one more
  confirmation for promotion**. The score gain is not a single lucky task and
  the mechanism's trace signature replicated. Efficiency remains worse, so
  report both quality and cost. Do not build Candidate 2 into `dist/sun` yet.
- Next: run `sun-full-rsi1-confirm2` with the identical binary and frozen
  controls. If it also beats 5/89 without a resource change, promote the
  prompt contract as the incumbent and evaluate the already-tested
  harness-side completion gate as Experiment 2 on the fixed diagnostic subset
  before any new full run.

### Candidate 1 full confirmation 2

- Launched: 2026-08-02 (metadata timestamp recorded by the runner)
- Exact command: `./bench/run-baseline.sh full sun-full-rsi1-confirm2`
- Binary SHA-256:
  `5c7e39094e6fc5605d59fc9c11c30df31ce2893d2d336315c008652defcb0946`
- The 89-task dataset, model endpoint, output/context budgets, tool and
  command limits, concurrency, attempts, timeout multiplier, and
  infrastructure-only retry classes were identical to baseline and both prior
  Candidate 1 runs.

### Candidate 1 full confirmation 2 result

- Finished: 2026-08-02 10:50:55 CDT
- Exact command: `./bench/run-baseline.sh full sun-full-rsi1-confirm2`
- Evaluation source commit: `51c914fde44218dc75f607226387e026487b5763`
- Binary SHA-256 remained
  `5c7e39094e6fc5605d59fc9c11c30df31ce2893d2d336315c008652defcb0946`.
- Score: **7/89 = 0.07865**, versus clean baseline **5/89 = 0.05618**.
  Passes were `log-summary-date-ranges`, `vulnerable-secret`,
  `git-leak-recovery`, `constraints-scheduling`, `fix-git`,
  `prove-plus-comm`, and `polyglot-c-py`.
- Totals: 1,799,632 input / 294,466 output tokens; 10h34m44s wall time;
  64 errored trials, zero retries. The resource controls and model endpoint
  remained identical to baseline and confirmation 1.
- Interpretation: the prompt contract beats baseline in both independent full
  confirmations (11/89, then 7/89), but quality remains noisy and materially
  more expensive. Candidate 1 is the retained full-suite incumbent; do not
  claim a deterministic 7/89 score.
- Next: evaluate the prepared harness-side unfinished-completion gate on the
  fixed 12-task subset before any further full-suite run.

## Experiment 2 — harness-side unfinished-completion gate result

- Date: 2026-08-03
- Hypothesis: reject a normal-work `complete` summary that explicitly says the
  agent still has work, give one corrective model turn, and block on a second
  such decision. Plans and active recursive `continue` goals remain exempt.
- Code: `5c43d9bcf6711b6dccc02d28d693681831dd8970`; the current branch's later
  commits only record evaluation metadata. Synthetic coverage remained 4
  completion-guard tests passing, with typecheck passing before the run.
- Exact command:

  ```bash
  ./bench/run-baseline.sh subset sun-subset-rsi4
  ```

- Evaluation source commit: `0650077cfcdd1a7c19686f374ef79318ef342c29`
- Binary SHA-256: `8c93e6ba30541abbcb65ae807ca2c64a4500e54c2428fa9f8570d4cb2ea73bcc`
- Finished: 2026-08-03 13:56:24 CDT; 1h14m34s wall time.
- Score: **2/12 = 0.1667**, matching the fixed-subset incumbent runs. Passes
  were `openssl-selfsigned-cert` and `prove-plus-comm`; relative to the
  confirmed incumbent this was one gain (`openssl-selfsigned-cert`) and one
  loss (`fix-git`). Totals were 209,270 input / 29,167 output tokens, with
  nine `NonZeroAgentExitCodeError`s and no Harbor retries.
- Mechanism evidence: two `completion_rejected` events occurred. On
  `sparql-university`, Sun rejected `I need to ...` after both graph reads and
  issued another read; on `nginx-request-logging`, it rejected `I'll ...` and
  issued another investigation. Both eventually hit the pre-existing model
  response-length failure, so neither became a verifier pass. The gate did
  not loop: no task reached its repeated-rejection block.
- Boundary evidence: `cobol-modernization` still emitted an implicit
  future-action completion ("will now inspect..."), which the deliberately
  narrow first-person matcher does not catch. The run also reproduced the
  dominant length-limit failures across eight tasks.
- Decision: **score-neutral, not promoted to a full run**. Keep the narrow
  runtime guard and its tests as a safety improvement while preserving the
  confirmed Candidate 1 benchmark incumbent. The next causal experiment should
  address the dominant length-limit path or separately test a carefully bounded
  extension for implicit future-action summaries; do not combine both changes
  without a new fixed-subset evaluation.

## Experiment 3 — bounded implicit future-action matcher

- Date: 2026-08-03
- Hypothesis: extend the gate only for the observed implicit phrase
  “and will now inspect ...”, while preserving ordinary future outcomes and
  leaving the known-negative length-recovery path unchanged.
- Code commit: `98129b187fa71585b247bb8865c650f7111965b3`.
- Synthetic verification before evaluation: `bun run check` — 348 pass, 0
  fail; the new matcher and its ordinary-future negative case both passed.
- Exact command:

  ```bash
  ./bench/run-baseline.sh subset sun-subset-rsi5
  ```

- Evaluation source commit: `98129b187fa71585b247bb8865c650f7111965b3`
- Binary SHA-256: `f48e90af7417cda58c30c18d5ba7d000a52e40a9771236586f62d6bdd94b0e1c`
- Finished: 2026-08-03 15:15:19 CDT; 1h15m31s wall time.
- Score: **2/12 = 0.1667**, with passes `fix-git` and `prove-plus-comm`.
  There were 111,409 input / 27,093 output tokens, nine
  `NonZeroAgentExitCodeError`s, and no retries.
- Mechanism result: zero `completion_rejected` events. The exact implicit
  phrase did not occur in this sample, so the extension had no causal exposure;
  the run reproduced the same dominant length-limit failures and no verifier
  gain. `fix-git` remained a pass, but that is sampling variation rather than
  evidence for the matcher.
- Decision: **revert the exploratory matcher** and retain only the tested
  first-person guard. Do not spend another full run on an unexercised phrase;
  any future matcher expansion needs a trace-driven synthetic corpus or a
  broader pre-registered language class first.

## Experiment 4 — adaptive length-recovery cap result

- Date: 2026-08-04
- Hypothesis: the first 4,096-token decision cap is useful for latency control,
  but a same-cap retry cannot recover decisions whose hidden reasoning already
  consumed the entire budget. Give only the existing non-stream retry an 8,192
  token cap after a streaming `finish_reason: length`, preserving the normal
  4,096-token path and the incumbent completion guard.
- Code commit: `0b87c9240f8510f4280c5658c40df2fec25cc46d`.
- Synthetic verification before evaluation: targeted provider tests (5 pass),
  `bun run typecheck`, and `bun run check` (349 pass, 0 fail).
- Exact command:

  ```bash
  ./bench/run-baseline.sh subset sun-subset-rsi6
  ```

- Evaluation source commit: `0b87c9240f8510f4280c5658c40df2fec25cc46d`
- Binary SHA-256: `4270c0ff69c27d68da32f7f088c00fa34d7d48d8755146409b5893267bb8b64b`
- Started: 2026-08-03 23:53:57 CDT; canceled 2026-08-04 01:05:17 CDT;
  1h11m15s wall time.
- Partial score: **2/7 finalized tasks = 0.2857** before cancellation; the
  eighth task was canceled and four tasks remained pending. Passes were
  `openssl-selfsigned-cert` and `prove-plus-comm`; `fix-git` regressed from
  the incumbent. Totals were 98,881 input / 28,709 output tokens. Finalized
  failures included one `AgentTimeoutError` and two
  `NonZeroAgentExitError`s; the canceled task was `nginx-request-logging`.
- Mechanism evidence: `overfull-hbox`, `extract-elf`, and `regex-log` still
  exhausted or timed out despite the larger retry. The retry continued
  generating thousands of tokens after task-level timeout boundaries and
  held the only model slot, delaying later tasks. The one new pass on
  `openssl-selfsigned-cert` did not offset the `fix-git` regression, and the
  candidate showed no reliable verifier improvement.
- Decision: **reject and revert** the adaptive cap; retain the confirmed
  Candidate 1 incumbent and do not promote this experiment to a full run.
- Post-revert verification: `bun run check` — 348 pass, 0 fail; the working
  tree contains no adaptive-cap code or test coverage.

## Experiment 5 — salvage complete content before a length finish (prepared)

- Date: 2026-08-04
- Hypothesis: the Chat Completions SDK raises on `finish_reason: length` even
  when earlier stream chunks already contain a complete structured decision.
  Salvaging only a complete, schema-valid decision from those chunks should
  avoid an unnecessary fallback request and preserve streaming for the next
  decision, without changing the normal cap, prompt, model, or retry path for
  genuinely partial responses.
- Trace/mechanism evidence: the provider currently observes reasoning chunks
  but discards streamed content before the SDK's length exception. The SDK
  accumulates content before checking the terminal finish reason, making this
  a distinct recovery boundary from the rejected larger-cap experiment.
- Planned smallest change: collect streamed `delta.content`, parse it only
  after `LengthFinishReasonError`, accept it only through
  `decisionEnvelopeSchema.safeParse`, and otherwise retain the existing
  non-stream fallback. Do not alter any request body or resource control.
- Synthetic verification: a local stream emits a complete blocked decision
  followed by `finish_reason: length`; the provider returns it with one
  request, and a second decision remains streamed. The existing unsupported
  streaming and abort tests remain covered.
- Promotion criterion: beat the confirmed 2/12 incumbent on all 12 fixed
  tasks, with both incumbent passes preserved. Fewer fallback requests or
  lower latency without a verifier gain is not sufficient.

### Experiment 5 infrastructure-invalid evaluation

- Exact command:

  ```bash
  ./bench/run-baseline.sh subset sun-subset-rsi7
  ```

- Evaluation source commit: `49902b5678321cd402306dda0349b337b7b504e2`
- Binary SHA-256: `b21fdad655d05ccee1c1f78298eaa2f78bd5d62c8ea266788ddfdc83f820d702`
- Started: 2026-08-04 12:00:16 CDT; canceled 2026-08-04 12:17:52 CDT;
  17m36s wall time.
- Valid results: `openssl-selfsigned-cert` pass and `fix-git` pass. Three
  trials (`overfull-hbox`, `extract-elf`, `prove-plus-comm`) failed with
  `RuntimeError: Failed to start Singularity FastAPI server after 3 port
  attempts`; `chess-best-move` was canceled. Six trials remained pending.
- Decision: **invalid evaluation; no candidate score**. The failed trials
  never launched Sun, and the valid traces did not expose the salvage path.
  Harbor's Singularity environment allows only 60 seconds for health startup,
  while these cold images were still installing Python/FastAPI. Retry after
  increasing only that infrastructure startup window; preserve the candidate
  and all benchmark controls.

### Experiment 5 partial retry result

- Exact command:

  ```bash
  ./bench/run-baseline.sh subset sun-subset-rsi7c
  ```

- Evaluation source commit: `49902b5678321cd402306dda0349b337b7b504e2`
- Binary SHA-256: `b21fdad655d05ccee1c1f78298eaa2f78bd5d62c8ea266788ddfdc83f820d702`
- Started: 2026-08-04 12:23:36 CDT; canceled 2026-08-04 13:08:22 CDT;
  44m46s wall time. Harbor's Singularity health window was temporarily
  extended to 600 seconds to accommodate cold image setup; task, model,
  token, tool, concurrency, and retry controls were unchanged.
- Four valid tasks finalized: `overfull-hbox` 0,
  `openssl-selfsigned-cert` 1, `extract-elf` 0, and `fix-git` 1. The fifth
  task, `prove-plus-comm`, was canceled; seven remained pending. The valid
  partial result was 2/4, but is not a fixed-subset score.
- Mechanism result: the candidate's salvage path had **zero production
  exposure**. Both observed length failures were genuinely partial structured
  responses and correctly used the existing fallback; neither supplied a
  complete schema-valid decision before `finish_reason: length`.
- Decision: **do not promote; revert as unexercised**. Retain the synthetic
  proof, but require a trace-triggered production fixture or a broader
  pre-registered length-recovery hypothesis before another benchmark run.

### Experiment 5 trace-triggered fixture follow-up

- Date: 2026-08-04
- Fixture: `tests/openai-compatible-provider.test.ts` now replays the full
  provider boundary with two streamed content deltas that assemble into a
  schema-valid blocked decision, followed by a terminal
  `finish_reason: length`. The mock endpoint records the request/stream trace
  and the provider runs against it through the real OpenAI-compatible SDK.
- Observed trace: one streamed request, two content chunks whose concatenation
  parses as the complete decision, one `length` finish event, then exactly one
  non-stream fallback request. The incumbent returns the fallback decision.
- Verification:

  ```text
  bun test tests/openai-compatible-provider.test.ts  # 5 pass, 0 fail
  bun run typecheck                                  # pass
  ```

- Decision: **fixture confirmed**. This establishes the exact recoverable
  length boundary without changing production behavior or benchmark controls.
  The next candidate may target only this trace, and should be benchmarked
  only after its implementation preserves the fallback assertion for partial
  content.

## Experiment 5 candidate reactivation — schema-validated streamed salvage

- Date: 2026-08-04
- Hypothesis: if a streamed structured decision is already complete and
  schema-valid before the SDK raises `LengthFinishReasonError`, Sun can use that
  decision directly and reserve the existing non-stream fallback for genuinely
  partial responses.
- Planned smallest change: collect only streamed `delta.content`, catch only
  `LengthFinishReasonError`, parse the accumulated content as JSON, accept it
  only through `decisionEnvelopeSchema.safeParse`, and otherwise preserve the
  existing fallback. No request body, model, token, timeout, tool, or
  concurrency control changes.
- Code commit: `5ac15ce4e81e9a239f642786efbc1cf876211517`
- Local verification:

  ```text
  bun test tests/openai-compatible-provider.test.ts  # 6 pass, 0 fail
  bun run check                                  # 350 pass, 0 fail
  bun run build
  ```

- Binary SHA-256:
  `b21fdad655d05ccee1c1f78298eaa2f78bd5d62c8ea266788ddfdc83f820d702`
- Promotion criterion: beat the confirmed `2/12` incumbent on all 12 fixed
  tasks while preserving both incumbent passes. A partial or equal result is
  not promotable.
- Exact evaluation command:

  ```bash
  ./bench/run-baseline.sh subset sun-subset-rsi5-salvage
  ```

### Experiment 5 candidate reactivation — evaluation result

- Evaluation source commit: `18118b002c87529f0798b054b6594f271a7c416a`
  (dirty-file count 0)
- Binary SHA-256:
  `b21fdad655d05ccee1c1f78298eaa2f78bd5d62c8ea266788ddfdc83f820d702`
- Started: 2026-08-04 13:27:14 CDT; finished 2026-08-04 14:50:37 CDT;
  1h23m23s wall time.
- Score: **2/12 = 0.1667**, equal to the confirmed incumbent. Passes were
  `fix-git` and `prove-plus-comm`; the other ten tasks scored 0. Harbor
  recorded nine `NonZeroAgentExitCodeError` outcomes and one
  `AgentTimeoutError` for `nginx-request-logging`.
- Recorded telemetry: 183,116 input tokens and 37,046 output tokens.
- Length-path audit: the real traces contained multiple
  `Could not parse response content as the length limit was reached` exits,
  including `overfull-hbox`, `extract-elf`, `regex-log`,
  `cobol-modernization`, `model-extraction-relu-logits`,
  `sparql-university`, and `largest-eigenval`. None produced a salvage-only
  success; all accepted decisions reported ordinary usage telemetry, while
  the length-capped traces ended in the existing blocked/fallback behavior.
  The benchmark adapter does not expose a raw salvage counter, so this is
  trace evidence rather than an internal SDK event count.
- Decision: **do not promote; revert the candidate**. It tied the incumbent
  and had no observed production salvage exposure. Retain the provider-level
  complete/partial fixtures and require a trace with a complete decision before
  `finish_reason: length` from the live model before spending another full
  fixed-subset run.

## Experiment 5 live trace diagnostic — no recoverable content

- Date: 2026-08-04
- Purpose: run one real GLM-5.2 decision on the frozen `regex-log` task with
  the incumbent 4,096-token cap and an opt-in provider trace. This was a
  diagnostic, not a benchmark score or promotion run.
- Diagnostic command:

  ```bash
  bun bench/live-length-trace.ts
  ```

- Trace file: `bench/jobs/live-length-trace.json`
- Endpoint/model: `http://127.0.0.1:4000/v1`, `glm-5.2`
- Duration: 323,310 ms
- Result: the decision was null and the provider raised
  `LengthFinishReasonError` (`Could not parse response content as the length
  limit was reached`). The stream reached 4,096 chunks and recorded terminal
  `finish_reason: "length"`.
- Critical observation: `streamedContent` was the empty string, while the
  model emitted 13,483 reasoning characters. There was therefore no complete
  structured decision before the length boundary to salvage in this live
  case.
- Verification after adding the opt-in trace and both complete/partial
  provider fixtures:

  ```text
  bun test tests/openai-compatible-provider.test.ts  # 6 pass, 0 fail
  bun run typecheck                                  # pass
  git diff --check                                   # pass
  ```

- Decision: **reject another salvage benchmark**. The live evidence is
  negative for the required mechanism, so the provider remains on the
  incumbent fallback behavior. Preserve the trace hook and fixture coverage
  as a future diagnostic tool; the next candidate should target the dominant
  reasoning-at-cap path rather than parsing already-complete streamed content.

## Experiment 6 — bound hidden reasoning so the answer cannot be starved (prepared)

- Date: 2026-08-10
- Hypothesis: the dominant length-limit failure is the reasoning-at-cap path,
  not partial streamed content. GLM-5.2 spends its single combined output cap
  on chain-of-thought and reaches `finish_reason: length` with an empty
  answer. The llama.cpp GLM endpoint exposes a `thinking` budget
  (`reasoning_budget_tokens`) that forcibly stops the reasoning block at a
  token count, so the rest of `max_tokens` is forced into writing the
  structured decision. Capping reasoning low enough to leave room for the
  answer should stop the empty-content `LengthFinishReasonError` while keeping
  the combined `max_tokens` (and so per-call latency) unchanged.
- Smallest change: in `OpenAICompatibleProvider`, when new config
  `model_reasoning_budget_tokens` is set to a number, send
  `thinking: { type: "enabled", budget_tokens }` on each request. `0` disables
  hidden reasoning; a positive value caps it and reserves the rest of `max_tokens`
  for the answer. The `thinking` field is **opt-in**: when the config is unset,
  no `thinking` field is sent at all, so an arbitrary OpenAI-compatible server
  that does not know the field is never handed a request it might reject. The
  official `OpenAIProvider` is untouched. No request size, model, timeout,
  tool, or concurrency control changes.
- Code: current branch working tree (uncommitted).
- Local verification:

  ```text
  bun run typecheck  # pass
  bun test tests/openai-compatible-provider.test.ts  # 10 pass, 0 fail
  bun run check      # 354 pass, 0 fail
  bun run build
  git diff --check   # pass
  ```

- Promotion criterion: beat the confirmed `2/12` incumbent on all 12 fixed
  tasks while preserving both incumbent passes, with no new empty-content
  length failures. A score tied at 2/12 that merely removes the
  `Could not parse response content...` exits is a latency/efficiency
  improvement but not a promotable score.
- Exact evaluation command:

  ```bash
  ./bench/run-baseline.sh subset sun-subset-rsi8-reasonbudget
  ```
