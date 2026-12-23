#!/bin/sh
# Proves that the type-aware Effect rules run: a deliberate violation has to
# fail. Without the patched compiler they would be skipped, not reported.
set -eu
probe=src/lint-probe.ts
trap 'rm -f "$probe"' EXIT
cat > "$probe" <<'TS'
import { Effect } from 'effect'

Effect.log('this Effect is never run')
TS
if output=$(effect-tsgo vp lint "$probe" 2>&1); then
  echo 'A floating Effect passed the linter' >&2
  exit 1
fi
echo "$output" | grep -q 'effecttsgo(floating-effect)'
echo 'A floating Effect fails the linter, as it should'
