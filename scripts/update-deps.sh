#!/bin/bash
#
# Updates the npm dependencies to the newest versions allowed by the semver
# ranges in package.json, rewrites package-lock.json, and then verifies the
# result with a clean install, type check, tests, and a build.
#
# This never moves a dependency to a new major version (or past any other
# range limit in package.json), so pinned ranges such as "@types/webmidi"
# "^2.x" are respected. To do a major upgrade, edit the range in package.json
# by hand and then run this script.
#
# After it finishes, review and commit both package.json and package-lock.json
# so everyone installs the same versions with "npm ci".

set -e

cd "${0%/*}/.." # Move to the top dir

echo "=== Updating dependencies within package.json ranges..."
npm update

echo "=== Reinstalling from the lock file..."
# A clean install from the new lock file is what everyone else will get, so
# verify against exactly that rather than the incrementally updated tree.
npm ci

echo "=== Type checking..."
npm run typecheck

echo "=== Running tests..."
npm test

echo "=== Building..."
npm run build

echo "=== Newer versions outside the package.json ranges (not applied):"
# "npm outdated" exits with 1 when anything is outdated, which is expected.
npm outdated || true

echo
echo "=== Lock file changes:"
git diff --stat -- package.json package-lock.json

if [[ -z "$(git status --porcelain -- package.json package-lock.json)" ]]; then
    echo "Dependencies are already up to date."
else
    echo "Done. Review and commit package.json and package-lock.json."
fi
