#!/usr/bin/env sh
# Runs every test: rules (perft), engine, opponent model, learning loop, lessons, server, and browser E2E.
set -e
cd "$(dirname "$0")/.."
node tests/perft.test.js
node tests/engine.test.js
node tests/model.test.js
node tests/learning.test.js | tail -1
node tests/learn.test.js | tail -1
GAMES=2 node tests/ladder.test.js | tail -1
python3 -m unittest -q tests.test_server
if node -e "require('playwright')" 2>/dev/null || NODE_PATH="$(npm root -g)" node -e "require('playwright')" 2>/dev/null; then
  NODE_PATH="$(npm root -g)" node tests/e2e.test.js
else
  echo "(playwright not installed - skipping browser E2E test)"
fi
