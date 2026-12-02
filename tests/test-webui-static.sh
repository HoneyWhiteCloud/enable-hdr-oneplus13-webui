#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"

if command -v node >/dev/null 2>&1; then
  node --check "$ROOT/webroot/scripts/main.js"
  node --check "$ROOT/webroot/scripts/i18n.js"
  node --check "$ROOT/webroot/scripts/bridge.js"
  node --check "$ROOT/webroot/scripts/icon-loader.js"
  node --check "$ROOT/webroot/scripts/logger-service.js"
  node --check "$ROOT/webroot/scripts/assets/kernelsu.js"
fi

# Ensure obsolete legacy files are absent
for legacy in \
  "$ROOT/webroot/scripts/ui-controller.js" \
  "$ROOT/webroot/scripts/xml-merger.js" \
  "$ROOT/webroot/scripts/logger-daemon.js" \
  "$ROOT/webroot/scripts/logger-manager.sh" \
  "$ROOT/webroot/styles/global.css" \
  "$ROOT/webroot/styles/header.css" \
  "$ROOT/webroot/styles/search_menu.css"; do
  [ ! -e "$legacy" ] || { echo "Legacy file still present: $legacy" >&2; exit 1; }
done

! grep -R -E 'getPackagesIcons|logger-manager|logger-daemon' \
  "$ROOT/webroot/scripts" >/dev/null

# No blocking native dialogs or anti-pattern CSS transitions
! grep -R -E '\b(confirm|alert|prompt)\s*\(' "$ROOT/webroot/scripts" >/dev/null
! grep -R -E 'transition:\s*all\b' "$ROOT/webroot/styles" >/dev/null

# Verify WebUI X v438 icon bridge invariants
grep -Fq "typeof \$packageManager !== 'undefined'" "$ROOT/webroot/scripts/icon-loader.js"
grep -Fq 'getApplicationIcon(packageName, 0, 0)' "$ROOT/webroot/scripts/icon-loader.js"
grep -Fq "typeof raw.readChunk === 'function'" "$ROOT/webroot/scripts/icon-loader.js"
grep -Fq 'scanVisibleIconContainers(true)' "$ROOT/webroot/scripts/icon-loader.js"
grep -Fq 'wrapInputStream.mjs' "$ROOT/webroot/scripts/icon-loader.js"
grep -Fq 'arrayBufferToBase64(buffer)' "$ROOT/webroot/scripts/icon-loader.js"
! grep -E 'ksu://icon|iconctl\.sh|iconFallbackText|data-fallback' \
  "$ROOT/webroot/scripts/icon-loader.js" >/dev/null

# Verify Base64 shell-safe file writes
grep -Fq 'base64 -d > "$old_tmp"' "$ROOT/webroot/scripts/bridge.js"
grep -Fq 'base64 -d >> "${LOG_PATH}"' "$ROOT/webroot/scripts/logger-service.js"

echo 'WebUI syntax/security static tests passed'
