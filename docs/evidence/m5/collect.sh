#!/usr/bin/env bash
# Copy a finished run's record into docs/evidence/m5/<run-id>/ for the M5 checkpoint.
#   docs/evidence/m5/collect.sh ~/code/expense-cli            # newest run
#   docs/evidence/m5/collect.sh ~/code/expense-cli RUN_ID     # a specific run
# Your home directory is shortened to ~ in the copied text, so the files carry no user name.
set -euo pipefail
repo=${1:?usage: collect.sh REPO [RUN_ID]}
runs="$repo/.factory/runs"
id=${2:-$(ls -1 "$runs" | sort | tail -n 1)}
src="$runs/$id"
[ -f "$src/run.json" ] || { echo "no run at $src" >&2; exit 1; }
dest="$(cd "$(dirname "$0")" && pwd)/$id"
rm -rf "$dest"
cp -R "$src" "$dest"
find "$dest" -type f -exec sed -i "s#$HOME#~#g" {} +
git -C "$repo" log --stat -1 "tsf/$id" > "$dest/commit.txt" 2>/dev/null || echo "(no commit on tsf/$id)" > "$dest/commit.txt"
echo "copied $src → $dest"
