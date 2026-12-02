#!/system/bin/sh

MODDIR="${0%/*}"
TAG="enable-hdr-oneplus13-webui"

# Keep runtime-created files writable by root WebUI bridges while avoiding the
# old world-writable (0777) module tree.
[ -d "$MODDIR/webroot" ] && {
    find "$MODDIR/webroot" -type d -exec chmod 0755 {} \; 2>/dev/null
    find "$MODDIR/webroot" -type f -exec chmod 0644 {} \; 2>/dev/null
}
find "$MODDIR/bin" -type f -name aapt -exec chmod 0755 {} \; 2>/dev/null
chmod 0755 "$MODDIR/hdrctl.sh" "$MODDIR/action.sh" "$MODDIR/post-fs-data.sh" "$MODDIR/post-mount.sh" "$MODDIR/service.sh" 2>/dev/null

[ -f "$MODDIR/appList.xml" ] || : > "$MODDIR/appList.xml"
[ -f "$MODDIR/appList_new.xml" ] || : > "$MODDIR/appList_new.xml"
[ -f "$MODDIR/app_cache.json" ] || printf '%s\n' '{}' > "$MODDIR/app_cache.json"
chmod 0644 "$MODDIR/appList.xml" "$MODDIR/appList_new.xml" "$MODDIR/app_cache.json" 2>/dev/null

# Some metamodules do not implement post-mount.sh. A late verification keeps
# the module functional by applying the bind fallback if their custom
# /my_product partition handling did not work.
if [ -x "$MODDIR/hdrctl.sh" ]; then
    "$MODDIR/hdrctl.sh" repair >/dev/null 2>&1
    rc=$?
    log -t "$TAG" "runtime mount verification finished (rc=$rc)"
else
    log -t "$TAG" "hdrctl.sh missing; module inactive"
fi

exit 0
