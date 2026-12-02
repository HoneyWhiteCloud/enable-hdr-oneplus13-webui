#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT

fail() { echo "FAIL: $*" >&2; exit 1; }
assert_file() { [ -f "$1" ] || fail "missing $1"; }
assert_absent() { [ ! -e "$1" ] || fail "unexpected $1"; }
assert_count() {
  actual="$(grep -Fc "$2" "$1" || true)"
  [ "$actual" = "$3" ] || fail "$2 count in $1: expected $3, got $actual"
}

new_case() {
  name="$1"
  feature="$2"
  dir="$WORK/$name"
  mkdir -p "$dir/mod/backup" "$dir/system"
  cp "$ROOT/hdrctl.sh" "$dir/mod/hdrctl.sh"
  cp "$ROOT/module.prop" "$dir/mod/module.prop"
  cp "$ROOT/tests/fixtures/$feature" "$dir/mod/backup/multimedia_display_feature_config.xml"
  cp "$ROOT/tests/fixtures/uir.xml" "$dir/mod/backup/multimedia_display_uir_config.xml"
  printf '<application name="com.example.player"></application>\n' > "$dir/mod/appList.xml"
  printf '<app>com.example.player</app>\n' > "$dir/mod/appList_new.xml"
  CASE_DIR="$dir"
}

run_rebuild() {
  HDR_MODDIR="$CASE_DIR/mod" HDR_TARGET_DIR="$CASE_DIR/system" bash "$CASE_DIR/mod/hdrctl.sh" rebuild
}

# 1. ColorOS 16 HdrGeneric/supportApp + webui-init payload + idempotency
new_case c16 feature-c16.xml
run_rebuild
assert_count "$CASE_DIR/mod/multimedia_display_feature_config.xml" '<supportApp>com.example.player</supportApp>' 1
assert_count "$CASE_DIR/mod/multimedia_display_uir_config.xml" '<app>com.example.player</app>' 1
status="$(HDR_MODDIR="$CASE_DIR/mod" HDR_TARGET_DIR="$CASE_DIR/system" bash "$CASE_DIR/mod/hdrctl.sh" status --json)"
case "$status" in *'"featureScheme":"hdr_generic_supportApp"'*) ;; *) fail "invalid status JSON: $status" ;; esac

webui_payload="$(HDR_MODDIR="$CASE_DIR/mod" HDR_TARGET_DIR="$CASE_DIR/system" bash "$CASE_DIR/mod/hdrctl.sh" webui-init)"
case "$webui_payload" in
  *'"selected":["com.example.player"]'*'"stockFeature":["com.stock.video"]'*'"stockUir":["com.stock.video"]'*) ;;
  *) fail "invalid webui-init JSON: $webui_payload" ;;
esac

first_hash="$(sha256sum "$CASE_DIR/mod/multimedia_display_feature_config.xml" | awk '{print $1}')"
run_rebuild
second_hash="$(sha256sum "$CASE_DIR/mod/multimedia_display_feature_config.xml" | awk '{print $1}')"
[ "$first_hash" = "$second_hash" ] || fail 'ColorOS 16 rebuild is not idempotent'

# Legacy <app package="..."/> + invalid package filtering + deduplication
cat > "$CASE_DIR/mod/appList.xml" <<'EOF'
<app package="com.legacy.video"/>
<application name="com.legacy.video"></application>
<application name="../bad/pkg"></application>
<application name="invalid_no_dot"></application>
EOF
printf '<app>com.legacy.video</app>\n' > "$CASE_DIR/mod/appList_new.xml"
run_rebuild
assert_count "$CASE_DIR/mod/multimedia_display_feature_config.xml" '<supportApp>com.legacy.video</supportApp>' 1
assert_count "$CASE_DIR/mod/multimedia_display_feature_config.xml" 'bad/pkg' 0

: > "$CASE_DIR/mod/appList.xml"
: > "$CASE_DIR/mod/appList_new.xml"
run_rebuild
assert_absent "$CASE_DIR/mod/multimedia_display_feature_config.xml"
assert_absent "$CASE_DIR/mod/multimedia_display_uir_config.xml"

# 2. ColorOS 15 legacy HdrVision + OplusDolbyVision
new_case c15 feature-c15.xml
run_rebuild
assert_count "$CASE_DIR/mod/multimedia_display_feature_config.xml" '<application name="com.example.player"></application>' 2

# 3. ColorOS 16 Global HDR (including commented-out <supportApp> tags inside comment)
new_case global feature-global.xml
cat > "$CASE_DIR/mod/backup/multimedia_display_feature_config.xml" <<'EOF'
<?xml version="1.0" encoding="utf-8"?>
<root>
  <features>
    <feature name="HdrGeneric" enable="1">
      <!-- <supportApp>com.commented.out</supportApp> -->
    </feature>
  </features>
</root>
EOF
run_rebuild
assert_absent "$CASE_DIR/mod/multimedia_display_feature_config.xml"
assert_file "$CASE_DIR/mod/multimedia_display_uir_config.xml"
[ "$(cat "$CASE_DIR/mod/state/feature_scheme")" = hdr_generic_global ] || fail 'global HDR scheme with commented tag not detected'

: > "$CASE_DIR/mod/appList.xml"
: > "$CASE_DIR/mod/appList_new.xml"
run_rebuild
assert_absent "$CASE_DIR/mod/multimedia_display_feature_config.xml"
assert_absent "$CASE_DIR/mod/multimedia_display_uir_config.xml"

echo 'hdrctl fixture tests passed'
