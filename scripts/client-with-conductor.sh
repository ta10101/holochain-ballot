#!/usr/bin/env bash
# Start a temporary conductor and run scripts/minimal-client.mjs against it.
# Runs inside the container started by: npm run docker:client
set -euo pipefail

root="$(cd "$(dirname "$0")/.." && pwd)"
happ="$root/workdir/holochain-ballot.happ"
log=/tmp/conductor.log

cd "$root"
npm ci

# hc sandbox writes its .hc file to the current directory, so run it outside the repo.
(cd /tmp && echo pass | hc sandbox --piped -f 65000 generate "$happ" --in-process-lair --run 0) >"$log" 2>&1 &

for _ in $(seq 60); do
  if (exec 3<>/dev/tcp/127.0.0.1/65000) 2>/dev/null; then break; fi
  sleep 1
done

node scripts/minimal-client.mjs || { tail -50 "$log"; exit 1; }
