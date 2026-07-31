#!/usr/bin/env bash
# Terminal-Bench 2 baseline for Sun + GLM-5.2.
#
#   ./run-baseline.sh subset [job-name]   # 12-task diagnostic set (Stage B)
#   ./run-baseline.sh full   [job-name]   # all 89 tasks (the quotable baseline)
#   ./run-baseline.sh oracle [job-name]   # health check: canned solutions
#
# Every knob that affects the score is pinned here rather than passed at the
# prompt, so two runs are comparable by construction. Change a value only when
# you intend to invalidate comparison against earlier runs, and say so in the
# job name.
set -euo pipefail

SUN_DIR=/project/inniang/sun
DATASET_DIR=/project/inniang/terminal-bench-2
SIF_CACHE=/project/inniang/.cache/harbor-sif
JOBS_DIR="$SUN_DIR/bench/jobs"
# A historical Sun build can be measured with the current, frozen adapter by
# pointing these two variables at its binary and checkout. This changes only
# what is uploaded; every Harbor and model control below remains identical.
EVAL_BINARY=${SUN_EVAL_BINARY:-"$SUN_DIR/dist/sun"}
EVAL_SOURCE_DIR=${SUN_EVAL_SOURCE_DIR:-"$SUN_DIR"}

# --- frozen settings -------------------------------------------------------
MODEL=glm-5.2
BASE_URL=http://127.0.0.1:4000/v1
MAX_TOOL_CALLS=200      # Sun's own default is 50, which several tasks exhaust
# GLM-5.2 is served by llama.cpp with N_PARALLEL=1 — one request at a time, so
# that a single request gets the whole 512k context. Harbor's task timeouts are
# wall-clock, so concurrent trials would sit in the model queue and time out on
# work they never got to do. Serial is not a throughput choice here, it is the
# only setting that measures the agent. Raising it requires re-serving GLM with
# more slots, which divides the context per slot (see inference/README.md).
N_CONCURRENT=1
N_ATTEMPTS=1
TIMEOUT_MULTIPLIER=1.0

# Retries cover the model server going away, not the agent doing badly. GLM-5.2
# runs under a SLURM job that resubmits itself at its wall clock; a reload
# mid-run makes LiteLLM answer 503 and Sun exits within a minute, which would
# otherwise be recorded as a failed task. The adapter classifies only its own
# BLOCKED verdict lines, so a task that merely mentions a rate limit is not
# retried. Named individually: Harbor matches exception names by string, so
# listing a base class would match nothing.
MAX_RETRIES=2
RETRY_ON=(
  ApiOverloadedError
  ApiInternalServerError
  ApiRateLimitError
  ApiConnectionClosedError
)
# ---------------------------------------------------------------------------

# No braces in this message: they would close the ${...} expansion early.
mode=${1:?usage: run-baseline.sh subset-or-full-or-oracle [job-name]}
job_name=${2:-sun-$mode-$(date +%Y%m%d-%H%M%S)}

if [[ ! -x "$EVAL_BINARY" ]]; then
  echo "Sun evaluation binary is missing or not executable: $EVAL_BINARY" >&2
  exit 1
fi

# Record exactly what is being measured, next to the results.
mkdir -p "$JOBS_DIR/$job_name"
{
  echo "job_name       $job_name"
  echo "mode           $mode"
  echo "sun_version    $("$EVAL_BINARY" --version)"
  echo "sun_commit     $(git -C "$EVAL_SOURCE_DIR" rev-parse HEAD 2>/dev/null || echo uncommitted)"
  echo "sun_dirty      $(git -C "$EVAL_SOURCE_DIR" status --porcelain 2>/dev/null | wc -l) file(s)"
  echo "binary_path    $EVAL_BINARY"
  echo "binary_sha256  $(sha256sum "$EVAL_BINARY" | cut -d' ' -f1)"
  echo "model          $MODEL"
  echo "base_url       $BASE_URL"
  echo "max_tool_calls $MAX_TOOL_CALLS"
  echo "n_concurrent   $N_CONCURRENT"
  echo "n_attempts     $N_ATTEMPTS"
  echo "timeout_mult   $TIMEOUT_MULTIPLIER"
  echo "max_retries    $MAX_RETRIES on ${RETRY_ON[*]}"
  echo "glm_slurm_job  $(squeue -u "$USER" -h -o '%i %j %M' 2>/dev/null | grep -i glm || echo unknown)"
  echo "started_at     $(date -Is)"
} > "$JOBS_DIR/$job_name/baseline-metadata.txt"

common=(
  --env singularity
  --ek "singularity_image_cache_dir=$SIF_CACHE"
  -o "$JOBS_DIR"
  --job-name "$job_name"
  -n "$N_CONCURRENT"
  -k "$N_ATTEMPTS"
  --timeout-multiplier "$TIMEOUT_MULTIPLIER"
  -r "$MAX_RETRIES"
  -y
)
for exception in "${RETRY_ON[@]}"; do
  common+=(--retry-include "$exception")
done

agent=(
  -a bench.sun_harbor:Sun
  -m "$MODEL"
  --ak "binary_path=$EVAL_BINARY"
  --ak "base_url=$BASE_URL"
  --ak "max_tool_calls=$MAX_TOOL_CALLS"
)

case "$mode" in
  oracle)
    set -- -d terminal-bench/terminal-bench-2 -a oracle "${common[@]}"
    ;;
  full)
    set -- -d terminal-bench/terminal-bench-2 "${agent[@]}" "${common[@]}"
    ;;
  subset)
    includes=()
    while read -r task; do
      [[ -z "$task" || "$task" == \#* ]] && continue
      # Dataset task names are namespaced ("terminal-bench/fix-git"), and the
      # filter matches the full name. The glob keeps the subset file free of
      # the namespace.
      includes+=(-i "*/$task")
    done < "$SUN_DIR/bench/diagnostic-subset.txt"
    set -- -d terminal-bench/terminal-bench-2 "${includes[@]}" "${agent[@]}" "${common[@]}"
    ;;
  *)
    echo "unknown mode: $mode" >&2
    exit 1
    ;;
esac

echo "harbor run $*" | tee -a "$JOBS_DIR/$job_name/baseline-metadata.txt"
cd "$SUN_DIR"
PYTHONPATH="$SUN_DIR" exec harbor run "$@"
