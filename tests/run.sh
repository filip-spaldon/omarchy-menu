#!/usr/bin/env bash
# Every check of the repository, one after another:
#
#   tests/run.sh              what this machine can run
#   tests/run.sh --no-skips   a skipped check fails the run: for a machine
#                             whose green tick has to mean that all of it ran
#
# The QML linter comes first: it fails on a file that would not load, and says
# where. Then every suite in tests/: a *.js or *.py file put there is picked
# up by being there.
#
# A check this machine cannot run is named as skipped, never counted as
# passed: it exits with 77 and gives the reason in its last line.
#
# Needs node, python3 and perl; PySide6 for the Qt suites and qmllint
# (qt6-declarative; QMLLINT names another one) for the linter.
set -uo pipefail
cd "$(dirname -- "${BASH_SOURCE[0]}")/.." || exit 1

case ${1-} in
  "") skips_fail=false ;;
  --no-skips) skips_fail=true ;;
  *) echo "usage: tests/run.sh [--no-skips]" >&2; exit 2 ;;
esac

failed=() skipped=()

# check NAME COMMAND...: one line when it passes, its last lines when not.
check() {
  local name=$1 out code
  shift
  printf '%-28s' "$name"
  out=$("$@" 2>&1)
  code=$?
  case $code in
    0) echo ok ;;
    77)
      echo "skipped: $(tail -n 1 <<<"$out")"
      skipped+=("$name")
      ;;
    *)
      echo FAILED
      tail -n 40 <<<"$out"
      failed+=("$name")
      ;;
  esac
}

# The Qt 6 linter. A plain `qmllint` can be the one of Qt 5 (qt5-declarative),
# which cannot read these files, so one from PATH has to say that it is Qt 6.
find_qmllint() {
  local it
  if [[ -n ${QMLLINT-} ]]; then echo "$QMLLINT"; return; fi
  for it in /usr/lib/qt6/bin/qmllint qmllint6 qmllint; do
    it=$(type -P "$it") && [[ $("$it" --version 2>/dev/null) == "qmllint 6."* ]] && { echo "$it"; return; }
  done
}

# Only the exit code says that a file cannot load. The linter's warnings are
# mostly names it cannot look up outside the shell (about a thousand), so of
# a failed run only the others are shown.
lint() {
  local out qmllint
  qmllint=$(find_qmllint)
  [[ -x $qmllint ]] || { echo "no Qt 6 qmllint (qt6-declarative)"; return 77; }
  out=$("$qmllint" ./*.qml 2>&1) && return
  grep -E -A 2 '^(Warning|Error): .*\[syntax' <<<"$out" ||
    grep -E '^(Warning|Error)' <<<"$out" | grep -vE '\[(unqualified|import|unused-imports)\]$' ||
    { echo "$qmllint failed:"; tail -n 5 <<<"$out"; }
  return 1
}

check qmllint lint
for suite in tests/*.js; do check "${suite#tests/}" node "$suite"; done
for suite in tests/*.py; do check "${suite#tests/}" python3 "$suite"; done

((${#skipped[@]})) && echo "Skipped: ${skipped[*]}"
if ((${#failed[@]})); then
  echo "FAILED: ${failed[*]}"
  exit 1
fi
if $skips_fail && ((${#skipped[@]})); then
  echo "FAILED: skipped checks are not allowed here"
  exit 1
fi
echo "All that ran passed."
