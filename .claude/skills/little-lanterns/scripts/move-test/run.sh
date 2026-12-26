#!/usr/bin/env bash
# Tests moving data between the cloud and a home server. Made-up data only, all in memory.
# Needs Docker, `npm install` in this repo, and the lanterns-home repo next to it.
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"; repo="$(cd "$here/../../../../.." && pwd)"; home="${LANTERNS_HOME:-$repo/../lanterns-home}"
work="$(mktemp -d)"; id="lanterns-move-$$"
trap 'docker rm -f "$id-fb" "$id-pb" >/dev/null 2>&1 || true; rm -rf "$work"' EXIT
docker build -q -t lanterns-emulator:local "$here" >/dev/null
docker build -q -t lanterns-home:local "$home" >/dev/null
cp "$repo/firestore.rules" "$work/"
echo '{"firestore":{"rules":"firestore.rules"},"emulators":{"auth":{"host":"0.0.0.0","port":9099},"firestore":{"host":"0.0.0.0","port":8089},"ui":{"enabled":false}}}' > "$work/firebase.json"
chmod -R a+rX "$work"
docker run -d --name "$id-fb" -p 127.0.0.1::9099 -p 127.0.0.1::8089 -v "$work/firebase.json:/w/firebase.json:ro" -v "$work/firestore.rules:/w/firestore.rules:ro" -w /w \
  lanterns-emulator:local firebase emulators:start --only auth,firestore --project demo-lanterns >/dev/null
docker run -d --name "$id-pb" -p 127.0.0.1::8090 --tmpfs /pb_data:uid=1000,gid=1000 \
  -v "$home/pb_migrations:/app/pb_migrations:ro" -v "$home/pb_hooks:/app/pb_hooks:ro" -v "$home/pb_public:/app/pb_public:ro" lanterns-home:local >/dev/null
port() { docker port "$1" "$2/tcp" | head -1 | sed 's/.*://'; }
export AUTH_PORT="$(port "$id-fb" 9099)" FS_PORT="$(port "$id-fb" 8089)" PB_URL="http://127.0.0.1:$(port "$id-pb" 8090)"
# The app's own lib/ with a firebaseConfig that points at the emulators.
mkdir -p "$work/src/test"; cp -r "$repo/lib" "$here/firebaseConfig.ts" "$work/src/"; cp "$here/move.test.ts" "$here/stubs.cjs" "$work/src/test/"
stub="$work/src/test/stubs.cjs"
(cd "$work/src" && NODE_PATH="$repo/node_modules" npx --yes esbuild@0.25 test/move.test.ts --bundle --platform=node --format=cjs --outfile="$work/test.cjs" --log-level=error \
  --define:__DEV__=true --alias:react-native="$stub" --alias:@react-native-async-storage/async-storage="$stub" \
  --alias:expo-crypto="$stub" --alias:expo-file-system/legacy="$stub")
for _ in $(seq 150); do docker logs "$id-fb" 2>&1 | grep -q 'All emulators ready' && curl -sf -m 2 "$PB_URL/api/health" >/dev/null && break; sleep 0.2; done
# The long history on its own, the short scenarios in two more processes.
pids=(); for p in 0 1 2; do timeout 100 node "$work/test.cjs" "$p/3" > "$work/$p.log" 2>&1 & pids+=($!); done
bad=0; for p in 0 1 2; do wait "${pids[$p]}" || bad=1; cat "$work/$p.log"; done
[ $bad = 0 ] || { echo "-- server log"; docker logs --tail 15 "$id-pb" 2>&1; exit 1; }
