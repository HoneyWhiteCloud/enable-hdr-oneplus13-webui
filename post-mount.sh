#!/system/bin/sh

# KernelSU/APatch metamodules run this after their mount phase. Verify actual
# file contents and immediately fall back to exact bind mounts when necessary.
MODDIR="${0%/*}"
[ -x "$MODDIR/hdrctl.sh" ] && "$MODDIR/hdrctl.sh" post-mount >/dev/null 2>&1
exit 0
