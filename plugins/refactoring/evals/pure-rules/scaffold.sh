#!/usr/bin/env bash
# pure-rules: a TypeScript thermostat whose class decides heating and cooling in private methods that read
# `this`. The repository goes in ./thermostat, so the workspace around it, where the eval sandbox allows
# writes, is outside the repository. The files in ./fixture beside this script are the base commit, and
# the scorer in ../score rebuilds the same base from them.
set -euo pipefail

here="$(cd "$(dirname "$0")" && pwd)"
skill_scripts="$here/../../skills/refactoring/scripts"

# Keep the operator's git config out of the fixture, and fix identities and dates, so the base commit
# hashes the same everywhere.
export GIT_CONFIG_GLOBAL=/dev/null GIT_CONFIG_NOSYSTEM=1
export GIT_AUTHOR_NAME="Fixture" GIT_AUTHOR_EMAIL="fixture@example.invalid"
export GIT_COMMITTER_NAME="Fixture" GIT_COMMITTER_EMAIL="fixture@example.invalid"
export GIT_AUTHOR_DATE="2026-01-01T12:00:00Z" GIT_COMMITTER_DATE="2026-01-01T12:00:00Z"

cp -R "$here/fixture" thermostat
git -C thermostat -c init.defaultBranch=main init -q
git -C thermostat add -A
git -C thermostat -c commit.gpgsign=false commit -q -m "Thermostat with a schedule, holds, and a minimum cycle"

# The agent's sandbox has no network, so the dependencies are installed here, outside it: the fixture's
# into ./thermostat/node_modules (ignored by git), and the skill's measuring tools into the run's home,
# where the skill's scripts look for them. Both installs share one npm download cache.
npm_cache="$HOME/.cache/repertoire-refactoring/npm-cache"
(cd thermostat && npm ci --ignore-scripts --no-audit --no-fund --update-notifier=false --loglevel=error --cache "$npm_cache")
node "$skill_scripts/typescript/setup.mjs" > /dev/null
