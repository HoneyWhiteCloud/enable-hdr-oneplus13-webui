#!/system/bin/sh

# Runs before regular Android services. hdrctl owns backup refresh, XML
# generation and the selected mount backend so all entry points stay in sync.
MODDIR="${0%/*}"
LOG_FILE="$MODDIR/log.txt"

: > "$LOG_FILE"
printf '[%s] [START] post-fs-data: module=%s sdk=%s build=%s\n' \
    "$(date '+%Y-%m-%d %H:%M:%S')" \
    "$(sed -n 's/^version=//p' "$MODDIR/module.prop" 2>/dev/null)" \
    "$(getprop ro.build.version.sdk)" \
    "$(getprop ro.build.fingerprint)" >> "$LOG_FILE"

if [ -x "$MODDIR/hdrctl.sh" ]; then
    "$MODDIR/hdrctl.sh" boot >> "$LOG_FILE" 2>&1
    rc=$?
else
    printf '[%s] [ERROR] hdrctl.sh is missing or not executable\n' "$(date '+%Y-%m-%d %H:%M:%S')" >> "$LOG_FILE"
    rc=1
fi

printf '[%s] [END] post-fs-data rc=%s\n' "$(date '+%Y-%m-%d %H:%M:%S')" "$rc" >> "$LOG_FILE"
# A malformed OEM update must disable this module's effect, not block boot.
exit 0
