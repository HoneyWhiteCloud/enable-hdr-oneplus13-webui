#!/system/bin/sh

MODDIR="${0%/*}"
TAG="enable-hdr-oneplus13-webui"
TARGET_DIR="/my_product/vendor/etc"
FEATURE_TARGET="$TARGET_DIR/multimedia_display_feature_config.xml"
UIR_TARGET="$TARGET_DIR/multimedia_display_uir_config.xml"

hash_file() {
    file="$1"
    if command -v sha256sum >/dev/null 2>&1; then
        sha256sum "$file" 2>/dev/null | awk '{print $1}'
    elif command -v toybox >/dev/null 2>&1 && toybox sha256sum "$file" >/dev/null 2>&1; then
        toybox sha256sum "$file" 2>/dev/null | awk '{print $1}'
    elif command -v cksum >/dev/null 2>&1; then
        cksum "$file" 2>/dev/null | awk '{print $1 ":" $2}'
    else
        wc -c < "$file" 2>/dev/null | tr -d '[:space:]'
    fi
}

is_exact_mountpoint() {
    awk -v target="$1" '$5 == target { found=1 } END { exit(found ? 0 : 1) }' /proc/self/mountinfo 2>/dev/null
}

unmount_one() {
    target="$1"
    label="$2"
    owned=0
    last_hash="$(cat "$MODDIR/state/last_${label}.hash" 2>/dev/null)"
    current_hash="$(hash_file "$target")"
    if [ -f "$MODDIR/state/${label}_bound" ] && [ -n "$last_hash" ] && [ "$current_hash" = "$last_hash" ]; then
        owned=1
    fi
    if [ "$owned" -eq 1 ] && is_exact_mountpoint "$target"; then
        umount "$target" 2>/dev/null || umount -l "$target" 2>/dev/null
    fi
}

# Preserve user choices in one explicit, recoverable location. Generated OEM
# XML is intentionally omitted because it must never survive a firmware update.
stamp="$(date +%Y%m%d_%H%M%S)"
export_dir="/data/local/tmp/hdr-webui-config-backup-$stamp"
saved=0
for file in appList.xml appList_new.xml app_cache.json config/mount_mode; do
    if [ -s "$MODDIR/$file" ]; then
        dst="$export_dir/$file"
        mkdir -p "${dst%/*}" 2>/dev/null
        cp -f "$MODDIR/$file" "$dst" 2>/dev/null && saved=$((saved + 1))
    fi
done
if [ "$saved" -gt 0 ]; then
    printf 'Enable HDR user configuration\nSaved: %s\nFiles: %s\n' "$(date)" "$saved" > "$export_dir/README.txt"
    chmod -R 0700 "$export_dir" 2>/dev/null
    log -t "$TAG" "User configuration exported to $export_dir"
fi

# Root managers normally run uninstall scripts in init's mount namespace. If a
# manager isolates it, reboot still guarantees removal; do not touch OEM files.
unmount_one "$FEATURE_TARGET" feature
unmount_one "$UIR_TARGET" uir
rm -rf "/data/adb/temp_config_enable-hdr-oneplus13-webui" 2>/dev/null

log -t "$TAG" "Uninstall cleanup complete; reboot recommended"
exit 0
