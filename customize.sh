#!/system/bin/sh

SKIPMOUNT=true
PROPFILE=false
POSTFSDATA=true
LATESTARTSERVICE=true

ui_print "- Enable HDR: preparing adaptive ColorOS configuration"
ui_print "- Device: $(getprop ro.product.model)"
ui_print "- Android: $(getprop ro.build.version.release) (API $(getprop ro.build.version.sdk))"

# v2.0.x changed most runtime and WebUI files. Build the update from a clean
# staging tree while preserving only user choices and the selected mount mode.
MODULE_ID="enable-hdr-oneplus13-webui"
OLD_MODDIR="/data/adb/modules/$MODULE_ID"
STAGE_DIR="${MODPATH%/}"
saved_mode=auto
if [ -f "$OLD_MODDIR/config/mount_mode" ]; then
    candidate_mode="$(sed -n '1p' "$OLD_MODDIR/config/mount_mode" 2>/dev/null)"
    case "$candidate_mode" in auto|meta|bind) saved_mode="$candidate_mode" ;; esac
fi

case "$STAGE_DIR" in
    "/data/adb/modules/$MODULE_ID"|"/data/adb/modules_update/$MODULE_ID")
        if [ -d "$OLD_MODDIR" ]; then
            old_version="$(sed -n 's/^version=//p' "$OLD_MODDIR/module.prop" 2>/dev/null)"
            ui_print "- Clean upgrade from ${old_version:-an earlier version}"
        fi

        # Remove stale top-level files left by older or manually packed builds.
        # Every deletion target is first constrained to this module's exact dir.
        for entry in "$STAGE_DIR"/* "$STAGE_DIR"/.[!.]* "$STAGE_DIR"/..?*; do
            [ -e "$entry" ] || [ -L "$entry" ] || continue
            name="${entry##*/}"
            case "$name" in
                META-INF|bin|webroot|backup|config|state|my_product|\
                action.sh|customize.sh|hdrctl.sh|module.prop|\
                post-fs-data.sh|post-mount.sh|service.sh|uninstall.sh|skip_mount|\
                License|README.md|README_zh.md|appList.xml|appList_new.xml|\
                disable|remove|update) ;;
                *) rm -rf "$entry" 2>/dev/null ;;
            esac
        done
        ;;
    *)
        abort "- Refusing unsafe/non-standard module staging path: $STAGE_DIR"
        ;;
esac

if [ "$OLD_MODDIR" != "$STAGE_DIR" ]; then
    rm -f "$STAGE_DIR/appList.xml" "$STAGE_DIR/appList_new.xml" 2>/dev/null
    if [ -d "$OLD_MODDIR" ]; then
        for file in appList.xml appList_new.xml; do
            [ -f "$OLD_MODDIR/$file" ] && cp -f "$OLD_MODDIR/$file" "$STAGE_DIR/$file" 2>/dev/null
        done
    fi
fi

# Old backups/state may describe a different firmware view or mounting backend.
# They are intentionally regenerated on the first boot after this update.
rm -rf \
    "$STAGE_DIR/backup" "$STAGE_DIR/config" "$STAGE_DIR/state" \
    "$STAGE_DIR/my_product" "$STAGE_DIR/.hdr-tmp" 2>/dev/null
mkdir -p "$STAGE_DIR/backup" "$STAGE_DIR/config" "$STAGE_DIR/state" "$STAGE_DIR/my_product/vendor/etc"
[ -f "$STAGE_DIR/appList.xml" ] || : > "$STAGE_DIR/appList.xml"
[ -f "$STAGE_DIR/appList_new.xml" ] || : > "$STAGE_DIR/appList_new.xml"
printf '%s\n' '{}' > "$STAGE_DIR/app_cache.json"
printf '%s\n' "$saved_mode" > "$STAGE_DIR/config/mount_mode"

# Default to script-managed mounting. hdrctl may remove this marker during
# post-fs-data when a compatible custom-partition metamodule is selected.
: > "$STAGE_DIR/skip_mount"

# Development-only fixtures and build scripts are shipped in source archives
# but are not needed on device.
rm -rf "$STAGE_DIR/tests" "$STAGE_DIR/scripts" "$STAGE_DIR/dist" 2>/dev/null
rm -f \
    "$STAGE_DIR/.gitattributes" "$STAGE_DIR/.gitignore" \
    "$STAGE_DIR/webui.log" "$STAGE_DIR/log.txt" \
    "$STAGE_DIR/音量鍵控制action選單示範.sh" \
    "$STAGE_DIR/webroot/scripts/logger-manager.sh" \
    "$STAGE_DIR/webroot/scripts/logger-daemon.js" \
    "$STAGE_DIR/webroot/scripts/ui-controller.js" \
    "$STAGE_DIR/webroot/scripts/xml-merger.js" \
    "$STAGE_DIR/webroot/styles/global.css" \
    "$STAGE_DIR/webroot/styles/header.css" \
    "$STAGE_DIR/webroot/styles/search_menu.css" 2>/dev/null

# Never trust generated XML accidentally included by a local packager. The
# first post-fs-data run rebuilds both copies from this firmware's clean files.
rm -f \
    "$STAGE_DIR/multimedia_display_feature_config.xml" \
    "$STAGE_DIR/multimedia_display_uir_config.xml" \
    "$STAGE_DIR/my_product/vendor/etc/multimedia_display_feature_config.xml" \
    "$STAGE_DIR/my_product/vendor/etc/multimedia_display_uir_config.xml" 2>/dev/null

set_perm_recursive "$MODPATH" 0 0 0755 0644
for script in customize.sh post-fs-data.sh post-mount.sh service.sh action.sh uninstall.sh hdrctl.sh; do
    [ -f "$MODPATH/$script" ] && set_perm "$MODPATH/$script" 0 0 0755
done
find "$MODPATH/bin" -type f -name aapt -exec chmod 0755 {} \; 2>/dev/null

ui_print "- Mount policy: auto (metamodule-aware with verified bind fallback)"
ui_print "- Use the module Action or WebUI to change mount mode and view diagnostics"
ui_print "- Reboot once, then choose HDR-enabled apps in WebUI"
