#!/usr/bin/env bash
# Tests firestore.rules in the local Firestore emulator.
# Uses an offline "demo-" project, so it never touches the real Firebase project.
# Needs: firebase CLI, Java 21+, and `npm install` in the repo root.
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "$SCRIPT_DIR/../../../.." && pwd)"
PORT="${RULES_TEST_PORT:-8089}"

command -v firebase >/dev/null || { echo "firebase CLI not found: npm i -g firebase-tools"; exit 1; }
command -v java >/dev/null || { echo "Java not found: the Firestore emulator needs Java 21+"; exit 1; }
[ -d "$REPO_ROOT/node_modules/firebase" ] || { echo "Run npm install in $REPO_ROOT first"; exit 1; }

WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT
cp "$REPO_ROOT/firestore.rules" "$WORK/"
cat > "$WORK/firebase.json" <<JSON
{ "firestore": { "rules": "firestore.rules" },
  "emulators": { "firestore": { "port": $PORT }, "ui": { "enabled": false } } }
JSON

cd "$WORK"
firebase emulators:exec --only firestore --project demo-lanterns \
  "node '$SCRIPT_DIR/rules.test.cjs'" 2>&1 \
  | grep -vE '@firebase/firestore: .*PERMISSION_DENIED|^i  '
exit "${PIPESTATUS[0]}"
