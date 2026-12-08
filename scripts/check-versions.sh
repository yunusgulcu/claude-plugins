#!/bin/bash
# Copyright (C) 2026 Yunus Gülcü
# SPDX-License-Identifier: GPL-3.0-only
# Fails when a plugin changed since <base> without a proper release: Claude Code only delivers an
# update when the version in plugin.json goes up, so an unbumped change never reaches anyone.
# Usage: scripts/check-versions.sh <base-commit>   (CI runs it; run it yourself before pushing)
base=$1 fail=0
semver='^(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)$'
git cat-file -e "$base^{commit}" 2>/dev/null || base=$(git hash-object -t tree /dev/null) # first push: compare with nothing
err() { echo "$name: $*"; fail=1; }
for dir in plugins/*/; do
  name=$(basename "$dir") manifest=$dir.claude-plugin/plugin.json
  git diff --quiet "$base" HEAD -- "$dir" && continue
  new=$(jq -r .version "$manifest")
  old=$(git show "$base:$manifest" 2>/dev/null | jq -r .version)
  [[ $new =~ $semver ]] || { err "version '$new' is not MAJOR.MINOR.PATCH"; continue; }
  if [ -n "$old" ] && [ "$(printf '%s\n' "$old" "$new" | sort -V | head -n 1)" = "$new" ]; then # new is not above old
    err "changed but still at $old: raise the version in $manifest"
  fi
  grep -q "^## $new\b" "${dir}CHANGELOG.md" 2>/dev/null || err "no '## $new' entry in ${dir}CHANGELOG.md"
done
exit $fail
