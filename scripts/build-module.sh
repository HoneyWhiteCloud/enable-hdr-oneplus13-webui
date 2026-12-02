#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"

if [ "${1:-}" != "--skip-tests" ]; then
    echo "[1/3] Running test suite..."
    node tests/test-webui-icon.mjs
    bash tests/test-webui-static.sh
    bash tests/test-hdrctl.sh
    bash tests/test-action.sh
fi

MODULE_ID="$(sed -n 's/^id=//p' module.prop | tr -d '\r')"
VERSION="$(sed -n 's/^version=//p' module.prop | tr -d '\r')"
mkdir -p dist
OUT="dist/${MODULE_ID}-${VERSION}.zip"
rm -f "$OUT"

echo "[2/3] Packaging $OUT..."
STAGE="$(mktemp -d)"
trap 'rm -rf "$STAGE"' EXIT

for item in \
    META-INF bin webroot \
    action.sh customize.sh hdrctl.sh module.prop \
    post-fs-data.sh post-mount.sh service.sh skip_mount uninstall.sh \
    License README.md README_zh.md; do
    [ -e "$item" ] && cp -R "$item" "$STAGE/"
done

(
    cd "$STAGE"
    if command -v zip >/dev/null 2>&1; then
        zip -r -q "$ROOT/$OUT" .
    else
        python3 -m zipfile -c "$ROOT/$OUT" .
    fi
)

echo "[3/3] Done: $OUT"
