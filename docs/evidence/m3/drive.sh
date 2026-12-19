#!/usr/bin/env bash
# Drives one fake run through both gates using only curl. Usage: drive.sh TOKEN PORT
set -euo pipefail
T=$1; P=$2; B=http://127.0.0.1:$P/api
H=(-s -H "Authorization: Bearer $T" -H "Content-Type: application/json")
say() { printf '\n$ %s\n' "$*"; }
state() { curl "${H[@]}" $B/runs/$ID | python3 -c 'import json,sys; r=json.load(sys.stdin); print(r["state"], "-", r.get("stopReason") or "")'; }
wait_for() { for _ in $(seq 1 120); do s=$(state); case "$s" in $1*) echo "$s"; return;; esac; sleep 0.5; done; echo "timeout, at: $s"; exit 1; }

say "POST /api/runs (wrong budget ack)"
curl "${H[@]}" -X POST $B/runs -d '{"task":"x","ackBudgetUsd":1}'; echo
say "POST /api/runs"
ID=$(curl "${H[@]}" -X POST $B/runs -d '{"task":"The summary command should accept --month 2026-11 and only total that month.","ackBudgetUsd":3}' | python3 -c 'import json,sys; print(json.load(sys.stdin)["id"])')
echo "run $ID"
wait_for awaiting_answers
say "POST /answer"
curl "${H[@]}" -X POST $B/runs/$ID/answer -d '{"text":"Yes, exit 2. Yes, combine."}' -o /dev/null -w "%{http_code}\n"
wait_for plan_proposed
say "POST /plan/approve"
curl "${H[@]}" -X POST $B/runs/$ID/plan/approve -o /dev/null -w "%{http_code}\n"
say "GET /api/state → asks"
for _ in $(seq 1 60); do A=$(curl "${H[@]}" $B/state | python3 -c 'import json,sys; a=json.load(sys.stdin)["asks"]; print(json.dumps(a[0]) if a else "")'); [ -n "$A" ] && break; sleep 0.5; done
echo "$A"
ASK=$(echo "$A" | python3 -c 'import json,sys; print(json.load(sys.stdin)["id"])')
say "POST /api/asks/$ASK (deny)"
curl "${H[@]}" -X POST $B/asks/$ASK -d '{"allow":false,"note":"no new dependencies for this"}'; echo
wait_for awaiting_land
HASH=$(curl "${H[@]}" $B/runs/$ID | python3 -c 'import json,sys; print(json.load(sys.stdin)["diffHash"])')
say "POST /land/approve with a wrong hash"
curl "${H[@]}" -X POST $B/runs/$ID/land/approve -d "{\"diffHash\":\"$(printf '0%.0s' $(seq 1 64))\"}"; echo
say "POST /land/approve with the reported hash"
curl "${H[@]}" -X POST $B/runs/$ID/land/approve -d "{\"diffHash\":\"$HASH\"}" -o /dev/null -w "%{http_code}\n"
state
say "GET /report (head)"
curl "${H[@]}" $B/runs/$ID/report | head -20
