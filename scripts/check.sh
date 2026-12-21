#!/usr/bin/env bash
# Everything CI runs (.github/workflows/ci.yml), in the same way, before a PR is opened.
# «Green here, red in CI» happened when a check was run differently (11.11: `mypy src`
# instead of `mypy src tests`). Keep this file and ci.yml saying the same commands.
#
#   TEST_DATABASE_URL=postgresql+psycopg://u:p@localhost/dilovod_test scripts/check.sh
#
# Changes nothing in the repository.
set -uo pipefail
root="$(cd "$(dirname "$0")/.." && pwd)"
failed=() skipped=()

step() {  # name, command...
  local name="$1"; shift
  echo "== $name"
  if "$@"; then echo "ok: $name"; else failed+=("$name"); echo "FAILED: $name"; fi
}

: "${TEST_DATABASE_URL:?set TEST_DATABASE_URL to a *_test database}"

cd "$root/backend"
step "backend: install (uv sync --locked)" uv sync --locked --quiet
step "backend: lint (ruff check .)" uv run ruff check .
step "backend: format (ruff format --check .)" uv run ruff format --check .
step "backend: types (mypy src tests)" uv run mypy src tests
step "backend: tests (pytest -n auto)" uv run pytest -q -n auto

cd "$root/frontend"
step "frontend: install (npm ci)" npm ci --silent
step "frontend: lint (npm run lint)" npm run lint --silent
step "frontend: types + build (npm run build)" npm run build --silent

cd "$root/relay"
if command -v go >/dev/null; then
  step "relay: format (gofmt -l .)" test -z "$(gofmt -l .)"
  step "relay: vet (go vet ./...)" go vet ./...
  step "relay: tests (go test -race)" go test -race -count=1 ./...
  step "relay: Windows build" env GOOS=windows GOARCH=amd64 CGO_ENABLED=0 go build -trimpath -ldflags "-s -w -H windowsgui" -o /dev/null .
else
  skipped+=("relay: no go (CI runs it)")
fi

cd "$root"
step "release script parses" bash -n scripts/build-release.sh
# every `run:` of the workflows parses as bash: CI shows a broken quote only when that very
# step is reached on GitHub (11.11: the Caddy smoke check lost its closing quote)
workflow_scripts() {
  python3 - "$root"/.github/workflows/*.yml <<'PY'
import subprocess, sys, yaml
bad = 0
for path in sys.argv[1:]:
    for job_name, job in (yaml.safe_load(open(path, encoding="utf-8")).get("jobs") or {}).items():
        if job.get("defaults", {}).get("run", {}).get("shell") not in (None, "bash"):
            continue
        for step in job.get("steps", []):
            if "run" not in step or step.get("shell", "bash") != "bash":
                continue
            result = subprocess.run(["bash", "-n"], input=step["run"], text=True, capture_output=True)
            if result.returncode:
                bad += 1
                print(f"{path}: {job_name} / {step.get('name', '?')}: {result.stderr.strip()}")
sys.exit(1 if bad else 0)
PY
}
if python3 -c "import yaml" 2>/dev/null; then
  step "workflow scripts parse (bash -n)" workflow_scripts
else
  skipped+=("workflow scripts: no PyYAML for python3")
fi
echo
for s in "${skipped[@]}"; do echo "skipped: $s"; done
if ((${#failed[@]})); then
  for f in "${failed[@]}"; do echo "FAILED: $f"; done
  exit 1
fi
echo "all checks passed"
