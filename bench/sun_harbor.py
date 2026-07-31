"""Harbor adapter that runs Sun as an installed agent inside a task container.

Sun ships as a single `bun build --compile` binary, so installation is an
upload rather than a package fetch. That keeps the install hermetic and works
on task images with no network and no Node toolchain.

Sun runs with `SUN_UNATTENDED=1`. Sun's own containment — bubblewrap around
`bash`, a workspace path guard, and an approval prompt before every command —
assumes Sun is the boundary and a human is watching. Inside a task container
neither holds, and leaving them on makes the benchmark unmeasurable rather than
safe: `/usr` is read-only, `/etc` is unmounted, and non-interactive approvals
deny every command. See `src/core/containment.ts`.

Usage:

    harbor run -d terminal-bench/terminal-bench-2 \
      --agent-import-path bench.sun_harbor:Sun \
      -m glm-5.2 --env singularity
"""

from __future__ import annotations

import asyncio
import json
import os
import re
import shlex
import time
from pathlib import Path
from typing import Any, override

import httpx

from harbor.agents.installed.base import (
    ApiConnectionClosedError,
    ApiInternalServerError,
    ApiOverloadedError,
    ApiRateLimitError,
    BaseInstalledAgent,
    ErrorPattern,
    with_prompt_template,
)
from harbor.environments.base import BaseEnvironment
from harbor.models.agent.context import AgentContext
from harbor.models.trajectories import (
    Agent,
    FinalMetrics,
    Metrics,
    Observation,
    ObservationResult,
    Step,
    ToolCall,
    Trajectory,
)
from harbor.utils.trajectory_utils import format_trajectory_json

# Where the uploaded binary lands. `BaseInstalledAgent.setup` creates the
# parent directory as root before `install` runs.
_REMOTE_BINARY = "/installed-agent/sun"
_DEFAULT_BINARY = Path(__file__).resolve().parent.parent / "dist" / "sun"

# Most Terminal-Bench images use `WORKDIR /app`, but not all: a handful use
# /workspace, /root, or /build, and on those `/app` does not exist at all.
# Hardcoding it made the environment's exec fail outright with a 500 and
# FileNotFoundError, losing the task before Sun ever started. The working
# directory is asked for instead, and this is only the fallback.
_FALLBACK_WORKSPACE = "/app"

_OUTPUT_FILENAME = "sun.txt"
_REMOTE_AGENT_DIRECTORY = "/tmp/sun-agent"

# `PlainUI` line formats, from src/tui/plain-ui.ts.
_TOOL_START = re.compile(r"^\[tool\] (?P<tool>\S+) (?P<detail>.*?) — (?P<why>.*)$")
_TOOL_END = re.compile(r"^\[(?P<status>ok|failed)\] (?P<summary>.*)$")
_MODEL_END = re.compile(
    r"^\[model\] \S+ (?:done|failed) in \S+"
    r"(?: · (?P<prompt>\d+) prompt / (?P<completion>\d+) completion tokens)?$"
)
# Sun ends in exactly one of two states (src/core/types.ts RunResult). A
# budget exhaustion arrives as "BLOCKED: Stopped after N tool calls", which is
# worth telling apart from a real block when classifying failures.
_RESULT = re.compile(r"^(?P<state>COMPLETE|BLOCKED): (?P<summary>.*)$")


class Sun(BaseInstalledAgent):
    """Runs the Sun coding agent against an OpenAI-compatible endpoint."""

    SUPPORTS_ATIF: bool = True
    SUPPORTS_RESUME: bool = False

    # Classified so a run interrupted by the model server can be retried
    # instead of scored. GLM-5.2 is served by a SLURM job that resubmits
    # itself at its wall clock, and a reload mid-run makes LiteLLM answer 503
    # "Loading model"; Sun reports that as BLOCKED and exits ~20s in, which
    # otherwise lands in the results as a task the agent failed.
    #
    # Every pattern is anchored to Sun's own final verdict line. The classifier
    # searches the whole agent output, which includes the task transcript, so
    # an unanchored /rate.?limit/ would fire on any task whose work happens to
    # mention one.
    ERROR_PATTERNS = [
        ErrorPattern(r"\nBLOCKED: [^\n]*ServiceUnavailableError", ApiOverloadedError),
        ErrorPattern(r"\nBLOCKED: [^\n]*Loading model", ApiOverloadedError),
        ErrorPattern(r"\nBLOCKED: [^\n]*Overloaded", ApiOverloadedError),
        ErrorPattern(
            r"\nBLOCKED: [^\n]*InternalServerError", ApiInternalServerError
        ),
        ErrorPattern(r"\nBLOCKED: [^\n]*RateLimitError", ApiRateLimitError),
        ErrorPattern(
            r"\nBLOCKED: [^\n]*(?:Connection error|fetch failed|ECONNREFUSED"
            r"|socket hang up|ECONNRESET)",
            ApiConnectionClosedError,
        ),
    ]

    def __init__(
        self,
        *args,
        binary_path: str | None = None,
        base_url: str = "http://127.0.0.1:4000/v1",
        api_key: str = "local",
        workspace: str | None = None,
        max_tool_calls: int = 200,
        exec_timeout_sec: int = 86_400,
        model_wait_sec: int = 1_800,
        model_max_tokens: int = 4_096,
        **kwargs,
    ):
        super().__init__(*args, **kwargs)
        self._binary_path = Path(binary_path) if binary_path else _DEFAULT_BINARY
        self._base_url = base_url
        self._api_key = api_key
        # None means "ask the container where it starts"; an explicit value
        # overrides that for a task that wants Sun somewhere else.
        self._workspace = workspace
        # Sun's own default is 50, which several Terminal-Bench tasks exhaust
        # before they can finish. Raised so the ceiling measures the agent
        # rather than the config; recorded in the run metadata either way.
        self._max_tool_calls = int(max_tool_calls)
        # The Singularity backend derives its HTTP read timeout from the
        # timeout passed to exec, and falls back to 600s when none is given
        # (environments/singularity/singularity.py). Left unset, that 600s cap
        # silently truncates every task allowing more — most of the benchmark —
        # and surfaces as an AgentTimeoutError quoting the task's real limit,
        # so the run looks like the agent gave up when the harness cut it off.
        # Setting it far above any task timeout hands authority back to
        # Harbor's own per-task `asyncio.wait_for`, which is the limit the
        # benchmark actually specifies.
        self._exec_timeout_sec = int(exec_timeout_sec)
        # A 754B model reloading off disk takes minutes; 30 is generous enough
        # to ride out a SLURM resubmit without stalling a run forever.
        self._model_wait_sec = int(model_wait_sec)
        # Sun's default is 16384, and generation length is badly skewed: median
        # ~435 tokens, but a runaway call reaches the cap and spends ~700s of a
        # 900s task inside one request, leaving room for a single tool call.
        # At ~27 tok/s, 4096 bounds a call to ~150s. This is the only setting
        # here with no environment override, so it goes through the config file.
        self._model_max_tokens = int(model_max_tokens)
        self._resolved_workspace: str = workspace or _FALLBACK_WORKSPACE
        self._instruction: str | None = None

    @staticmethod
    @override
    def name() -> str:
        return "sun"

    @override
    def get_version_command(self) -> str | None:
        return f"{_REMOTE_BINARY} --version"

    @override
    async def install(self, environment: BaseEnvironment) -> None:
        if not self._binary_path.is_file():
            raise RuntimeError(
                f"Sun binary not found at {self._binary_path}. "
                "Build it with `bun run build`, or pass "
                "--ak binary_path=/path/to/sun."
            )
        await environment.upload_file(self._binary_path, _REMOTE_BINARY)
        await self.exec_as_root(environment, command=f"chmod 755 {_REMOTE_BINARY}")
        await self._await_model()

    async def _await_model(self) -> None:
        """Block until the model endpoint serves, or give up and let the run try.

        Deliberately part of install rather than run: setup has its own timeout
        budget, so waiting out a model reload here costs the task none of the
        time it is scored on. Waiting inside run() would spend the agent's own
        clock and turn an infrastructure stall into a low score.
        """
        if self._model_wait_sec <= 0:
            return
        deadline = time.monotonic() + self._model_wait_sec
        delay = 5.0
        attempt = 0
        while True:
            attempt += 1
            try:
                async with httpx.AsyncClient(timeout=15) as client:
                    response = await client.get(
                        f"{self._base_url.rstrip('/')}/models",
                        headers={"Authorization": f"Bearer {self._api_key}"},
                    )
                if response.status_code == 200:
                    if attempt > 1:
                        self.logger.info(f"Model ready after {attempt} checks")
                    return
                detail = f"HTTP {response.status_code}"
            except Exception as exc:
                detail = type(exc).__name__

            if time.monotonic() + delay >= deadline:
                # Not fatal: let the trial run and fail honestly, where the
                # error patterns above can classify it as retryable.
                self.logger.warning(
                    f"Model endpoint still unavailable ({detail}); starting anyway"
                )
                return
            self.logger.info(f"Model endpoint not ready ({detail}); waiting {delay:.0f}s")
            await asyncio.sleep(delay)
            delay = min(delay * 2, 30.0)

    def _run_env(self) -> dict[str, str]:
        env = {
            # Drops bubblewrap, the workspace path guard, and the approval
            # prompt. The container is the boundary here.
            "SUN_UNATTENDED": "1",
            "SUN_PROVIDER": "openai-compatible",
            "SUN_BASE_URL": self._base_url,
            "SUN_API_KEY": self._api_key,
            "SUN_AGENT_DIRECTORY": _REMOTE_AGENT_DIRECTORY,
            "HOME": "/root",
        }
        if self._parsed_model_name:
            env["SUN_MODEL"] = self._parsed_model_name
        # Let an operator point at a different endpoint without editing code.
        for name in ("SUN_BASE_URL", "SUN_API_KEY", "SUN_MODEL"):
            if value := os.environ.get(name):
                env[name] = value
        return env

    @override
    @with_prompt_template
    async def run(
        self,
        instruction: str,
        environment: BaseEnvironment,
        context: AgentContext,
    ) -> None:
        self._instruction = instruction
        workspace = await self._resolve_workspace(environment)
        await self._write_config(environment)
        await self.exec_as_root(
            environment,
            command=(
                f"mkdir -p /logs/agent && {shlex.quote(_REMOTE_BINARY)} --plain "
                f"--repo {shlex.quote(workspace)} "
                f"--max-tool-calls {self._max_tool_calls} "
                f"-- {shlex.quote(instruction)} "
                f"2>&1 </dev/null | stdbuf -oL tee /logs/agent/{_OUTPUT_FILENAME}"
            ),
            env=self._run_env(),
            cwd=workspace,
            timeout_sec=self._exec_timeout_sec,
        )

    async def _write_config(self, environment: BaseEnvironment) -> None:
        """Seed the settings Sun reads only from its config file.

        Benchmark workspaces are outputs: a task may inspect its own tree or
        require that no unrelated artifacts remain. Keep Sun's private state
        under /tmp and point loadConfig there with SUN_AGENT_DIRECTORY. The
        file is still seeded before Sun starts because model_max_tokens has no
        command-line or environment override. Everything else keeps Sun's own
        defaults, and the model and endpoint still come from the environment,
        which outranks this file.
        """
        config = f"# Written by the Harbor adapter.\nmodel_max_tokens = {self._model_max_tokens}\n"
        await self.exec_as_root(
            environment,
            command=(
                f"mkdir -p {shlex.quote(_REMOTE_AGENT_DIRECTORY)} && "
                f"printf '%s' {shlex.quote(config)} "
                f"> {shlex.quote(_REMOTE_AGENT_DIRECTORY)}/config.toml"
            ),
        )

    async def _resolve_workspace(self, environment: BaseEnvironment) -> str:
        """Where the task image starts, asked rather than assumed.

        Passing a `cwd` the image does not have makes the environment's exec
        fail with a 500 before the agent runs at all, so the guess has to come
        from the container. `pwd` runs without a `cwd` override and reports the
        working directory Harbor configured for this task.
        """
        if self._workspace:
            self._resolved_workspace = self._workspace
            return self._workspace
        resolved = _FALLBACK_WORKSPACE
        try:
            result = await self.exec_as_root(environment, command="pwd")
            lines = (result.stdout or "").strip().splitlines()
            if lines and lines[-1].startswith("/"):
                resolved = lines[-1]
        except Exception:
            self.logger.warning("Could not resolve the workspace; using the fallback")
        self._resolved_workspace = resolved
        return resolved

    def _read_output(self) -> list[str]:
        path = self.logs_dir / _OUTPUT_FILENAME
        if not path.exists():
            return []
        return path.read_text(errors="replace").splitlines()

    def _build_trajectory(self, lines: list[str]) -> Trajectory | None:
        """Convert Sun's plain-mode log into an ATIF trajectory.

        `--plain` is a line-oriented human format, not a machine one, so this
        recovers what it does print: which tool ran, the rationale Sun gave for
        it, whether it succeeded, and per-turn token counts. Tool *arguments*
        are summarised rather than complete — enough to classify a failure,
        not enough to replay one.
        """
        if not lines:
            return None

        steps: list[Step] = []
        prompt_tokens = 0
        completion_tokens = 0
        pending: ToolCall | None = None
        pending_why: str = ""
        final_state: str | None = None
        final_summary: str = ""

        if self._instruction:
            steps.append(Step(step_id=1, source="user", message=self._instruction))

        for line in lines:
            if match := _TOOL_START.match(line):
                pending = ToolCall(
                    tool_call_id=f"call_{len(steps)}",
                    function_name=match["tool"],
                    arguments={"detail": match["detail"]},
                )
                pending_why = match["why"]
                continue

            if match := _TOOL_END.match(line):
                if pending is None:
                    continue
                steps.append(
                    Step(
                        step_id=len(steps) + 1,
                        source="agent",
                        message=pending_why,
                        model_name=self.model_name,
                        tool_calls=[pending],
                        observation=Observation(
                            results=[
                                ObservationResult(
                                    source_call_id=pending.tool_call_id,
                                    content=f"[{match['status']}] {match['summary']}",
                                )
                            ]
                        ),
                        llm_call_count=1,
                    )
                )
                pending = None
                continue

            if match := _MODEL_END.match(line):
                prompt_tokens += int(match["prompt"] or 0)
                completion_tokens += int(match["completion"] or 0)
                continue

            if match := _RESULT.match(line):
                final_state = match["state"]
                final_summary = match["summary"]

        if final_state:
            steps.append(
                Step(
                    step_id=len(steps) + 1,
                    source="agent",
                    message=f"{final_state}: {final_summary}",
                    model_name=self.model_name,
                )
            )

        if not steps:
            return None

        return Trajectory(
            schema_version="ATIF-v1.7",
            session_id="sun",
            agent=Agent(
                name="sun",
                version=self.version() or "unknown",
                model_name=self.model_name,
            ),
            steps=steps,
            final_metrics=FinalMetrics(
                total_prompt_tokens=prompt_tokens or None,
                total_completion_tokens=completion_tokens or None,
                total_steps=len(steps),
            ),
        )

    @override
    def populate_context_post_run(self, context: AgentContext) -> None:
        lines = self._read_output()
        if not lines:
            return
        try:
            trajectory = self._build_trajectory(lines)
        except Exception:
            self.logger.exception("Failed to build Sun trajectory")
            return
        if trajectory is None:
            return

        (self.logs_dir / "trajectory.json").write_text(
            format_trajectory_json(trajectory.to_json_dict())
        )
        if metrics := trajectory.final_metrics:
            context.n_input_tokens = metrics.total_prompt_tokens or 0
            context.n_output_tokens = metrics.total_completion_tokens or 0

        # The knobs that must stay frozen between baseline and hill-climbing
        # runs, recorded next to the results so a later run can be compared
        # honestly against this one.
        (self.logs_dir / "sun-settings.json").write_text(
            json.dumps(
                {
                    "model": self.model_name,
                    "base_url": self._base_url,
                    "max_tool_calls": self._max_tool_calls,
                    "model_max_tokens": self._model_max_tokens,
                    "exec_timeout_sec": self._exec_timeout_sec,
                    "workspace": self._resolved_workspace,
                    "unattended": True,
                    "sun_version": self.version(),
                },
                indent=2,
            )
        )
