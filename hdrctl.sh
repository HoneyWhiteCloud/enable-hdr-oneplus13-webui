#!/system/bin/sh

# Runtime controller for Enable HDR. Keep this script POSIX-ish: it runs in
# Magisk, KernelSU and APatch environments where only toybox/busybox is assured.

MODDIR="${HDR_MODDIR:-${0%/*}}"
MODULE_ID="enable-hdr-oneplus13-webui"
TARGET_DIR="${HDR_TARGET_DIR:-/my_product/vendor/etc}"
BACKUP_DIR="$MODDIR/backup"
STATE_DIR="$MODDIR/state"
CONFIG_DIR="$MODDIR/config"
STAGE_DIR="$MODDIR/my_product/vendor/etc"
TMP_DIR="$MODDIR/.hdr-tmp"
LOG_FILE="$MODDIR/log.txt"
CACHE_FILE="$MODDIR/app_cache.json"

FEATURE_NAME="multimedia_display_feature_config.xml"
UIR_NAME="multimedia_display_uir_config.xml"
FEATURE_TARGET="$TARGET_DIR/$FEATURE_NAME"
UIR_TARGET="$TARGET_DIR/$UIR_NAME"
FEATURE_BACKUP="$BACKUP_DIR/$FEATURE_NAME"
UIR_BACKUP="$BACKUP_DIR/$UIR_NAME"
FEATURE_OUTPUT="$MODDIR/$FEATURE_NAME"
UIR_OUTPUT="$MODDIR/$UIR_NAME"
FEATURE_STAGE="$STAGE_DIR/$FEATURE_NAME"
UIR_STAGE="$STAGE_DIR/$UIR_NAME"
APP_LIST="$MODDIR/appList.xml"
APP_LIST_NEW="$MODDIR/appList_new.xml"
MODE_FILE="$CONFIG_DIR/mount_mode"

log_msg() {
    level="$1"
    shift
    mkdir -p "$MODDIR" 2>/dev/null
    if [ -f "$LOG_FILE" ]; then
        log_size="$(wc -c < "$LOG_FILE" 2>/dev/null | tr -d '[:space:]')"
        if [ "${log_size:-0}" -gt 131072 ]; then
            tail -n 200 "$LOG_FILE" > "$LOG_FILE.tmp.$$" 2>/dev/null && mv -f "$LOG_FILE.tmp.$$" "$LOG_FILE" 2>/dev/null
            rm -f "$LOG_FILE.tmp.$$" 2>/dev/null
        fi
    fi
    printf '[%s] [%s] %s\n' "$(date '+%Y-%m-%d %H:%M:%S')" "$level" "$*" >> "$LOG_FILE"
}

ensure_layout() {
    mkdir -p "$BACKUP_DIR" "$STATE_DIR" "$CONFIG_DIR" "$STAGE_DIR" "$TMP_DIR" 2>/dev/null || return 1
    [ -f "$MODE_FILE" ] || printf '%s\n' auto > "$MODE_FILE"
    [ -f "$APP_LIST" ] || : > "$APP_LIST"
    [ -f "$APP_LIST_NEW" ] || : > "$APP_LIST_NEW"
    [ -f "$CACHE_FILE" ] || printf '%s\n' '{}' > "$CACHE_FILE"
    chmod 0755 "$MODDIR/hdrctl.sh" 2>/dev/null
    chmod 0644 "$MODE_FILE" "$APP_LIST" "$APP_LIST_NEW" "$CACHE_FILE" 2>/dev/null
}

atomic_copy() {
    copy_src="$1"
    copy_dst="$2"
    copy_dst_dir="${copy_dst%/*}"
    copy_dst_name="${copy_dst##*/}"
    mkdir -p "$copy_dst_dir" 2>/dev/null || return 1
    # Keep the temporary file beside its destination so rename remains atomic
    # even when a metamodule stores content in a loop-mounted ext4 image.
    copy_tmp="$copy_dst_dir/.${copy_dst_name}.$$.tmp"
    if ! cp -f "$copy_src" "$copy_tmp" 2>/dev/null; then
        rm -f "$copy_tmp" 2>/dev/null
        return 1
    fi
    chmod 0644 "$copy_tmp" 2>/dev/null
    mv -f "$copy_tmp" "$copy_dst" 2>/dev/null || {
        rm -f "$copy_tmp" 2>/dev/null
        return 1
    }
}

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

xml_looks_valid() {
    file="$1"
    [ -s "$file" ] || return 1
    grep -q '<' "$file" 2>/dev/null && grep -q '>' "$file" 2>/dev/null
}

# Strip XML comments across single or multiple lines so commented-out tags
# cannot mislead scheme detection or duplicate extraction.
strip_xml_comments() {
    awk '
        {
            line = $0
            out = ""
            while (length(line) > 0) {
                if (in_comment) {
                    end_pos = index(line, "-->")
                    if (end_pos == 0) {
                        line = ""
                    } else {
                        line = substr(line, end_pos + 3)
                        in_comment = 0
                    }
                } else {
                    start_pos = index(line, "<!--")
                    if (start_pos == 0) {
                        out = out line
                        line = ""
                    } else {
                        out = out substr(line, 1, start_pos - 1)
                        line = substr(line, start_pos + 4)
                        in_comment = 1
                    }
                }
            }
            if (length(out) > 0 || !in_comment) print out
        }
    ' "$1" 2>/dev/null
}

module_mount_covers() {
    covered_target="$1"
    awk -v target="$covered_target" '
        {
            mountpoint=$5
            covers=(target == mountpoint || index(target, mountpoint "/") == 1)
            managed=($0 ~ /(^|[ =\/])(KSU|APatch|magisk)([ ,\/]|$)/ || $0 ~ / - overlay / || $0 ~ /\/data\/adb/)
            if (covers && managed) { found=1; exit }
        }
        END { exit(found ? 0 : 1) }
    ' /proc/self/mountinfo 2>/dev/null
}

view_is_generated() {
    checked_target="$1"
    checked_generated="$2"
    checked_backup="$3"
    [ -f "$checked_target" ] && [ -f "$checked_generated" ] && cmp -s "$checked_target" "$checked_generated" 2>/dev/null || return 1
    module_mount_covers "$checked_target" && return 0
    # Without mount metadata, only treat the view as replaced when it differs
    # from the last known-clean copy (or no clean copy exists yet).
    [ ! -f "$checked_backup" ] || ! cmp -s "$checked_target" "$checked_backup" 2>/dev/null
}

sync_source_one() {
    target="$1"
    backup="$2"
    key="$3"
    generated="$4"

    if [ ! -f "$target" ]; then
        log_msg WARN "System source is missing: $target"
        return 1
    fi
    if view_is_generated "$target" "$generated" "$backup"; then
        log_msg WARN "Source view is already replaced; keeping the last clean $key backup"
        return 2
    fi
    if ! xml_looks_valid "$target"; then
        log_msg ERROR "Refusing to back up malformed XML: $target"
        return 1
    fi

    current_hash="$(hash_file "$target")"
    saved_hash="$(cat "$STATE_DIR/source_${key}.hash" 2>/dev/null)"
    if [ ! -f "$backup" ] || [ "$current_hash" != "$saved_hash" ]; then
        if atomic_copy "$target" "$backup"; then
            printf '%s\n' "$current_hash" > "$STATE_DIR/source_${key}.hash"
            log_msg INFO "Captured current system $key XML (hash $current_hash)"
            return 0
        fi
        log_msg ERROR "Failed to update $key backup"
        return 1
    fi
    log_msg DEBUG "$key backup is current"
    return 0
}

sync_sources() {
    sync_source_one "$FEATURE_TARGET" "$FEATURE_BACKUP" feature "$FEATURE_OUTPUT"
    feature_rc=$?
    sync_source_one "$UIR_TARGET" "$UIR_BACKUP" uir "$UIR_OUTPUT"
    uir_rc=$?
    [ "$feature_rc" -eq 0 ] || [ "$feature_rc" -eq 2 ] || true
    [ "$uir_rc" -eq 0 ] || [ "$uir_rc" -eq 2 ] || true
}

# Single-pass awk normaliser: extracts <application name="...">, <app package="..."/>,
# or <app>...</app>, validates Android package syntax, and deduplicates in O(N).
normalise_list() {
    src="$1"
    kind="$2"
    dst="$3"
    : > "$dst"
    [ -f "$src" ] || return 0
    strip_xml_comments "$src" | awk -v kind="$kind" '
        function trim(s) {
            gsub(/^[ \t\r\n]+|[ \t\r\n]+$/, "", s)
            return s
        }
        function is_valid_pkg(p) {
            if (length(p) < 3) return 0
            if (p ~ /^\./ || p ~ /\.$/ || index(p, "..") > 0) return 0
            if (index(p, ".") == 0) return 0
            if (p ~ /[^A-Za-z0-9._]/) return 0
            return 1
        }
        function emit_pkg(p) {
            p = trim(p)
            if (is_valid_pkg(p) && !seen[p]++) {
                print p
            }
        }
        {
            line = $0
            if (match(line, /<application[ \t][^>]*name="[^"]+"/)) {
                seg = substr(line, RSTART, RLENGTH)
                sub(/.*name="/, "", seg)
                sub(/".*/, "", seg)
                emit_pkg(seg)
                next
            }
            if (match(line, /<app[ \t][^>]*package="[^"]+"/)) {
                seg = substr(line, RSTART, RLENGTH)
                sub(/.*package="/, "", seg)
                sub(/".*/, "", seg)
                emit_pkg(seg)
                next
            }
            if (match(line, /<app>[ \t]*[^<]+[ \t]*<\/app>/)) {
                seg = substr(line, RSTART, RLENGTH)
                sub(/^<app>/, "", seg)
                sub(/<\/app>$/, "", seg)
                emit_pkg(seg)
                next
            }
            if (match(line, /<supportApp>[ \t]*[^<]+[ \t]*<\/supportApp>/)) {
                seg = substr(line, RSTART, RLENGTH)
                sub(/^<supportApp>/, "", seg)
                sub(/<\/supportApp>$/, "", seg)
                emit_pkg(seg)
                next
            }
        }
    ' > "$dst" 2>/dev/null
}

has_feature() {
    file="$1"
    target="$2"
    strip_xml_comments "$file" | awk -v target="$target" '
        index($0, "<feature") && (index($0, "name=\"" target "\"") || index($0, "name=\047" target "\047")) { found=1; exit }
        END { exit(found ? 0 : 1) }
    ' 2>/dev/null
}

block_has_tag() {
    block_file="$1"
    block_target="$2"
    block_tag="$3"
    strip_xml_comments "$block_file" | awk -v target="$block_target" -v tag="$block_tag" '
        index($0, "<feature") && (index($0, "name=\"" target "\"") || index($0, "name=\047" target "\047")) { inside=1 }
        inside && index($0, "<" tag) { found=1; exit }
        inside && index($0, "</feature>") { inside=0 }
        END { exit(found ? 0 : 1) }
    ' 2>/dev/null
}

extract_block_apps() {
    file="$1"
    target="$2"
    tag="$3"
    dst="$4"
    : > "$dst"
    [ -f "$file" ] || return 0
    strip_xml_comments "$file" | awk -v target="$target" -v tag="$tag" '
        function trim(s) { gsub(/^[ \t\r\n]+|[ \t\r\n]+$/, "", s); return s }
        index($0, "<feature") && (index($0, "name=\"" target "\"") || index($0, "name=\047" target "\047")) { inside=1 }
        inside {
            line = $0
            if (tag == "supportApp" && match(line, /<supportApp>[ \t]*[^<]+[ \t]*<\/supportApp>/)) {
                seg = substr(line, RSTART, RLENGTH)
                sub(/^<supportApp>/, "", seg)
                sub(/<\/supportApp>$/, "", seg)
                seg = trim(seg)
                if (length(seg) > 0 && !seen[seg]++) print seg
            } else if (tag != "supportApp" && match(line, /<application[ \t][^>]*name="[^"]+"/)) {
                seg = substr(line, RSTART, RLENGTH)
                sub(/.*name="/, "", seg)
                sub(/".*/, "", seg)
                seg = trim(seg)
                if (length(seg) > 0 && !seen[seg]++) print seg
            }
        }
        inside && index($0, "</feature>") { exit }
    ' > "$dst" 2>/dev/null
}

# Single-pass awk set difference: writes items in $selected not present in $existing.
build_missing() {
    selected="$1"
    existing="$2"
    missing="$3"
    : > "$missing"
    [ -s "$selected" ] || return 0
    awk '
        NR == FNR {
            gsub(/^[ \t\r\n]+|[ \t\r\n]+$/, "", $0)
            if (length($0) > 0) have[$0] = 1
            next
        }
        {
            gsub(/^[ \t\r\n]+|[ \t\r\n]+$/, "", $0)
            if (length($0) > 0 && !have[$0] && !added[$0]++) print $0
        }
    ' "$existing" "$selected" > "$missing" 2>/dev/null
}

insert_feature_apps() {
    input="$1"
    output="$2"
    target="$3"
    tag="$4"
    additions="$5"
    awk -v target="$target" -v tag="$tag" -v additions="$additions" '
        function trim(s) { gsub(/^[ \t]+|[ \t]+$/, "", s); return s }
        function emit(indent,    i) {
            for (i=1; i<=count; i++) {
                if (tag == "supportApp") print indent "<supportApp>" app[i] "</supportApp>"
                else print indent "<application name=\"" app[i] "\"></application>"
            }
        }
        BEGIN {
            while ((getline line < additions) > 0) if (length(line)) app[++count]=line
            close(additions)
        }
        {
            line=$0
            if (!inside && index(line, "<feature") && (index(line, "name=\"" target "\"") || index(line, "name=\047" target "\047"))) {
                inside=1; found=1
            }
            if (inside && index(line, "</feature>")) {
                pos=index(line, "</feature>")
                before=substr(line, 1, pos-1)
                after=substr(line, pos)
                match(line, /^[ \t]*/)
                indent=substr(line, RSTART, RLENGTH)
                if (length(trim(before))) print before
                emit(indent "    ")
                print indent after
                inside=0
                next
            }
            print line
        }
        END { if (!found) exit 42 }
    ' "$input" > "$output"
}

merge_one_feature() {
    input="$1"
    output="$2"
    target="$3"
    tag="$4"
    selected="$5"
    existing="$TMP_DIR/existing.$$.txt"
    missing="$TMP_DIR/missing.$$.txt"
    : > "$existing"
    extract_block_apps "$input" "$target" "$tag" "$existing"
    build_missing "$selected" "$existing" "$missing"
    if [ ! -s "$missing" ]; then
        atomic_copy "$input" "$output"
        rc=$?
    else
        insert_feature_apps "$input" "$output" "$target" "$tag" "$missing"
        rc=$?
    fi
    rm -f "$existing" "$missing" 2>/dev/null
    return "$rc"
}

discover_hdr_features() {
    file="$1"
    strip_xml_comments "$file" |
        sed -n 's/.*<feature[[:space:]][^>]*name="\([^"]*\)"[^>]*>.*/\1/p' 2>/dev/null |
        grep -Ei 'hdr|dolby.*vision' 2>/dev/null |
        awk '!seen[$0]++'
}

extract_stock_feature_apps() {
    dst="$1"
    : > "$dst"
    xml_looks_valid "$FEATURE_BACKUP" || return 0
    if has_feature "$FEATURE_BACKUP" HdrGeneric; then
        if block_has_tag "$FEATURE_BACKUP" HdrGeneric supportApp; then
            extract_block_apps "$FEATURE_BACKUP" HdrGeneric supportApp "$dst"
        elif block_has_tag "$FEATURE_BACKUP" HdrGeneric application; then
            extract_block_apps "$FEATURE_BACKUP" HdrGeneric application "$dst"
        fi
        return 0
    fi
    targets="HdrVision OplusDolbyVision $(discover_hdr_features "$FEATURE_BACKUP")"
    tmp_block="$TMP_DIR/stock-feature.$$.txt"
    raw_union="$TMP_DIR/stock-feature-union.$$.txt"
    : > "$raw_union"
    for target in $targets; do
        has_feature "$FEATURE_BACKUP" "$target" || continue
        tag=application
        block_has_tag "$FEATURE_BACKUP" "$target" supportApp && tag=supportApp
        extract_block_apps "$FEATURE_BACKUP" "$target" "$tag" "$tmp_block"
        cat "$tmp_block" >> "$raw_union" 2>/dev/null
    done
    awk 'length($0) > 0 && !seen[$0]++' "$raw_union" > "$dst" 2>/dev/null
    rm -f "$tmp_block" "$raw_union" 2>/dev/null
}

generate_feature() {
    selected="$1"
    [ -f "$FEATURE_OUTPUT" ] && hash_file "$FEATURE_OUTPUT" > "$STATE_DIR/last_feature.hash"
    rm -f "$STATE_DIR/feature_scheme" 2>/dev/null
    if [ ! -s "$selected" ]; then
        [ -f "$FEATURE_OUTPUT" ] && hash_file "$FEATURE_OUTPUT" > "$STATE_DIR/last_feature.hash"
        rm -f "$FEATURE_OUTPUT" "$FEATURE_STAGE" 2>/dev/null
        if xml_looks_valid "$FEATURE_BACKUP" && has_feature "$FEATURE_BACKUP" HdrGeneric && \
            ! block_has_tag "$FEATURE_BACKUP" HdrGeneric supportApp && \
            ! block_has_tag "$FEATURE_BACKUP" HdrGeneric application; then
            printf '%s\n' hdr_generic_global > "$STATE_DIR/feature_scheme"
        else
            printf '%s\n' inactive > "$STATE_DIR/feature_scheme"
        fi
        return 0
    fi
    if ! xml_looks_valid "$FEATURE_BACKUP"; then
        log_msg ERROR "Feature backup is unavailable or invalid"
        rm -f "$FEATURE_OUTPUT" "$FEATURE_STAGE" 2>/dev/null
        printf '%s\n' missing_backup > "$STATE_DIR/feature_scheme"
        return 1
    fi

    work_a="$TMP_DIR/feature.$$.a"
    work_b="$TMP_DIR/feature.$$.b"
    atomic_copy "$FEATURE_BACKUP" "$work_a" || return 1
    processed=0

    if has_feature "$FEATURE_BACKUP" HdrGeneric; then
        if block_has_tag "$FEATURE_BACKUP" HdrGeneric supportApp; then
            merge_one_feature "$work_a" "$work_b" HdrGeneric supportApp "$selected" || return 1
            mv -f "$work_b" "$work_a"
            printf '%s\n' hdr_generic_supportApp > "$STATE_DIR/feature_scheme"
            processed=1
        elif block_has_tag "$FEATURE_BACKUP" HdrGeneric application; then
            merge_one_feature "$work_a" "$work_b" HdrGeneric application "$selected" || return 1
            mv -f "$work_b" "$work_a"
            printf '%s\n' hdr_generic_application > "$STATE_DIR/feature_scheme"
            processed=1
        else
            # On known ColorOS 16 builds an empty HdrGeneric whitelist means
            # global HDR support. Do not accidentally turn it back into a list.
            log_msg INFO "HdrGeneric is present without a whitelist; preserving system-wide HDR behavior"
            [ -f "$FEATURE_OUTPUT" ] && hash_file "$FEATURE_OUTPUT" > "$STATE_DIR/last_feature.hash"
            rm -f "$FEATURE_OUTPUT" "$FEATURE_STAGE" "$work_a" "$work_b" 2>/dev/null
            printf '%s\n' hdr_generic_global > "$STATE_DIR/feature_scheme"
            return 0
        fi
    else
        targets="HdrVision OplusDolbyVision"
        discovered="$(discover_hdr_features "$FEATURE_BACKUP")"
        for item in $discovered; do
            case " $targets " in *" $item "*) ;; *) targets="$targets $item" ;; esac
        done
        used=""
        for target in $targets; do
            has_feature "$FEATURE_BACKUP" "$target" || continue
            tag=application
            block_has_tag "$FEATURE_BACKUP" "$target" supportApp && tag=supportApp
            merge_one_feature "$work_a" "$work_b" "$target" "$tag" "$selected" || continue
            mv -f "$work_b" "$work_a"
            used="$used${used:+,}$target:$tag"
            processed=$((processed + 1))
        done
        [ "$processed" -gt 0 ] && printf '%s\n' "legacy:$used" > "$STATE_DIR/feature_scheme"
    fi

    if [ "$processed" -eq 0 ]; then
        log_msg ERROR "No compatible HDR whitelist block was found; feature XML left untouched"
        rm -f "$FEATURE_OUTPUT" "$FEATURE_STAGE" "$work_a" "$work_b" 2>/dev/null
        printf '%s\n' unsupported > "$STATE_DIR/feature_scheme"
        return 1
    fi
    if xml_looks_valid "$work_a" && atomic_copy "$work_a" "$FEATURE_OUTPUT" && atomic_copy "$work_a" "$FEATURE_STAGE"; then
        log_msg INFO "Generated feature XML using $(cat "$STATE_DIR/feature_scheme")"
        rm -f "$work_a" "$work_b" 2>/dev/null
        return 0
    fi
    log_msg ERROR "Feature XML generation failed validation"
    rm -f "$FEATURE_OUTPUT" "$FEATURE_STAGE" "$work_a" "$work_b" 2>/dev/null
    return 1
}

extract_uir_apps() {
    file="$1"
    dst="$2"
    : > "$dst"
    [ -f "$file" ] || return 0
    strip_xml_comments "$file" | awk '
        function trim(s) { gsub(/^[ \t\r\n]+|[ \t\r\n]+$/, "", s); return s }
        index($0, "<app_list") { inside=1 }
        inside {
            line = $0
            if (match(line, /<app>[ \t]*[^<]+[ \t]*<\/app>/)) {
                seg = substr(line, RSTART, RLENGTH)
                sub(/^<app>/, "", seg)
                sub(/<\/app>$/, "", seg)
                seg = trim(seg)
                if (length(seg) > 0 && !seen[seg]++) print seg
            }
        }
        inside && index($0, "</app_list>") { exit }
    ' > "$dst" 2>/dev/null
}

insert_uir_apps() {
    input="$1"
    output="$2"
    additions="$3"
    awk -v additions="$additions" '
        function trim(s) { gsub(/^[ \t]+|[ \t]+$/, "", s); return s }
        BEGIN {
            while ((getline line < additions) > 0) if (length(line)) app[++count]=line
            close(additions)
        }
        {
            line=$0
            if (!inside && index(line, "<app_list")) { inside=1; found=1 }
            if (inside && index(line, "</app_list>")) {
                pos=index(line, "</app_list>")
                before=substr(line, 1, pos-1)
                after=substr(line, pos)
                match(line, /^[ \t]*/)
                indent=substr(line, RSTART, RLENGTH)
                if (length(trim(before))) print before
                for (i=1; i<=count; i++) print indent "    <app>" app[i] "</app>"
                print indent after
                inside=0
                next
            }
            print line
        }
        END { if (!found) exit 42 }
    ' "$input" > "$output"
}

generate_uir() {
    selected="$1"
    [ -f "$UIR_OUTPUT" ] && hash_file "$UIR_OUTPUT" > "$STATE_DIR/last_uir.hash"
    if [ ! -s "$selected" ]; then
        [ -f "$UIR_OUTPUT" ] && hash_file "$UIR_OUTPUT" > "$STATE_DIR/last_uir.hash"
        rm -f "$UIR_OUTPUT" "$UIR_STAGE" 2>/dev/null
        printf '%s\n' inactive > "$STATE_DIR/uir_scheme"
        return 0
    fi
    if ! xml_looks_valid "$UIR_BACKUP" || ! strip_xml_comments "$UIR_BACKUP" | grep -q '<app_list' 2>/dev/null; then
        log_msg ERROR "UIR backup has no compatible app_list block"
        rm -f "$UIR_OUTPUT" "$UIR_STAGE" 2>/dev/null
        printf '%s\n' unsupported > "$STATE_DIR/uir_scheme"
        return 1
    fi
    existing="$TMP_DIR/uir-existing.$$.txt"
    missing="$TMP_DIR/uir-missing.$$.txt"
    work="$TMP_DIR/uir.$$.xml"
    : > "$existing"
    extract_uir_apps "$UIR_BACKUP" "$existing"
    build_missing "$selected" "$existing" "$missing"
    if [ -s "$missing" ]; then
        insert_uir_apps "$UIR_BACKUP" "$work" "$missing" || {
            rm -f "$existing" "$missing" "$work" 2>/dev/null
            return 1
        }
    else
        atomic_copy "$UIR_BACKUP" "$work" || return 1
    fi
    if xml_looks_valid "$work" && atomic_copy "$work" "$UIR_OUTPUT" && atomic_copy "$work" "$UIR_STAGE"; then
        printf '%s\n' app_list > "$STATE_DIR/uir_scheme"
        log_msg INFO "Generated UIR XML"
        rm -f "$existing" "$missing" "$work" 2>/dev/null
        return 0
    fi
    log_msg ERROR "UIR XML generation failed validation"
    rm -f "$UIR_OUTPUT" "$UIR_STAGE" "$existing" "$missing" "$work" 2>/dev/null
    return 1
}

sync_known_meta_content() {
    for content_root in \
        "/data/adb/metamodule/mnt/$MODULE_ID" \
        "/data/adb/metamodule/mnt/modules/$MODULE_ID"; do
        [ -d "$content_root" ] || continue
        content_stage="$content_root/my_product/vendor/etc"
        mkdir -p "$content_stage" 2>/dev/null || continue
        if [ -f "$FEATURE_OUTPUT" ]; then atomic_copy "$FEATURE_OUTPUT" "$content_stage/$FEATURE_NAME"; else rm -f "$content_stage/$FEATURE_NAME" 2>/dev/null; fi
        if [ -f "$UIR_OUTPUT" ]; then atomic_copy "$UIR_OUTPUT" "$content_stage/$UIR_NAME"; else rm -f "$content_stage/$UIR_NAME" 2>/dev/null; fi
        log_msg DEBUG "Synchronized staged XML into metamodule content: $content_root"
    done
}

rebuild_configs() {
    ensure_layout || return 1
    feature_list="$TMP_DIR/feature-list.$$.txt"
    uir_list="$TMP_DIR/uir-list.$$.txt"
    normalise_list "$APP_LIST" feature "$feature_list"
    normalise_list "$APP_LIST_NEW" uir "$uir_list"
    generate_feature "$feature_list"
    feature_rc=$?
    generate_uir "$uir_list"
    uir_rc=$?
    sync_known_meta_content || true
    rm -f "$feature_list" "$uir_list" 2>/dev/null
    [ "$feature_rc" -eq 0 ] && [ "$uir_rc" -eq 0 ]
}

configured_mode() {
    mode="$(cat "$MODE_FILE" 2>/dev/null | tr -d '[:space:]')"
    case "$mode" in auto|meta|bind) printf '%s\n' "$mode" ;; *) printf '%s\n' auto ;; esac
}

meta_id() {
    if [ -f /data/adb/metamodule/module.prop ]; then
        sed -n 's/^id=//p' /data/adb/metamodule/module.prop 2>/dev/null | head -n 1
    fi
}

module_version() {
    if [ -f "$MODDIR/module.prop" ]; then
        sed -n 's/^version=//p' "$MODDIR/module.prop" 2>/dev/null | head -n 1 | tr -cd 'A-Za-z0-9._+-'
    fi
}

root_impl() {
    if [ -d /data/adb/ap ] || command -v apd >/dev/null 2>&1; then
        printf '%s\n' APatch
    elif [ -d /data/adb/ksu ] || command -v ksud >/dev/null 2>&1; then
        printf '%s\n' KernelSU
    elif [ -d /data/adb/magisk ] || command -v magisk >/dev/null 2>&1; then
        printf '%s\n' Magisk
    else
        printf '%s\n' unknown
    fi
}

meta_supports_custom_partition() {
    id="$(meta_id | tr '[:upper:]' '[:lower:]')"
    case "$id" in
        *hybrid*|*magic*mount*) return 0 ;;
        *) return 1 ;;
    esac
}

choose_effective_mode() {
    requested="$(configured_mode)"
    case "$requested" in
        bind) printf '%s\n' bind ;;
        meta)
            if [ -n "$(meta_id)" ]; then printf '%s\n' meta; else printf '%s\n' bind; fi
            ;;
        auto)
            if meta_supports_custom_partition; then printf '%s\n' meta; else printf '%s\n' bind; fi
            ;;
    esac
}

set_mount_marker() {
    effective="$1"
    if [ "$effective" = meta ]; then
        rm -f "$MODDIR/skip_mount" 2>/dev/null
    else
        : > "$MODDIR/skip_mount"
        chmod 0644 "$MODDIR/skip_mount" 2>/dev/null
    fi
    printf '%s\n' "$effective" > "$STATE_DIR/effective_mode"
}

is_exact_mountpoint() {
    target="$1"
    awk -v target="$target" '$5 == target { found=1 } END { exit(found ? 0 : 1) }' /proc/self/mountinfo 2>/dev/null
}

apply_one_bind() {
    source="$1"
    target="$2"
    label="$3"
    backup="$4"
    if [ ! -f "$source" ]; then
        current_hash="$(hash_file "$target")"
        last_hash="$(cat "$STATE_DIR/last_${label}.hash" 2>/dev/null)"
        if is_exact_mountpoint "$target" && [ -f "$STATE_DIR/${label}_bound" ] && \
            [ -n "$last_hash" ] && [ "$current_hash" = "$last_hash" ]; then
            umount "$target" 2>/dev/null || umount -l "$target" 2>/dev/null || return 1
            log_msg INFO "Removed stale $label file mount"
        elif is_exact_mountpoint "$target" && [ -f "$STATE_DIR/${label}_bound" ]; then
            log_msg WARN "$label mount marker exists but content changed; leaving the external mount untouched"
        elif is_exact_mountpoint "$target"; then
            log_msg INFO "$label output is inactive and the existing external mount is left untouched"
        fi
        rm -f "$STATE_DIR/${label}_bound" 2>/dev/null
        return 0
    fi
    if [ ! -f "$target" ]; then
        log_msg ERROR "$label target does not exist: $target"
        return 1
    fi
    if cmp -s "$source" "$target" 2>/dev/null && is_exact_mountpoint "$target"; then
        log_msg DEBUG "$label is already mounted and current"
        return 0
    fi
    if is_exact_mountpoint "$target"; then
        current_hash="$(hash_file "$target")"
        last_hash="$(cat "$STATE_DIR/last_${label}.hash" 2>/dev/null)"
        if [ -f "$STATE_DIR/${label}_bound" ] && [ -n "$last_hash" ] && [ "$current_hash" = "$last_hash" ]; then
            umount "$target" 2>/dev/null || umount -l "$target" 2>/dev/null || {
                log_msg ERROR "Could not replace the module-owned mount at $target"
                return 1
            }
        else
            # Do not tear down a mount owned by another module. A new bind can
            # safely be stacked on top and uninstalling ours reveals it again.
            log_msg WARN "$label target is already mounted externally; stacking this module's bind without unmounting it"
        fi
    fi
    chown 0:0 "$source" 2>/dev/null
    chmod 0644 "$source" 2>/dev/null
    chcon --reference="$target" "$source" 2>/dev/null || true
    if mount -o bind "$source" "$target" 2>/dev/null || mount --bind "$source" "$target" 2>/dev/null; then
        mount -o remount,bind,ro "$target" 2>/dev/null || true
        if cmp -s "$source" "$target" 2>/dev/null && is_exact_mountpoint "$target"; then
            : > "$STATE_DIR/${label}_bound"
            hash_file "$source" > "$STATE_DIR/last_${label}.hash"
            log_msg INFO "$label bind mount verified"
            return 0
        fi
    fi
    log_msg ERROR "$label bind mount failed verification"
    return 1
}

apply_bind_local() {
    ok=0
    apply_one_bind "$FEATURE_OUTPUT" "$FEATURE_TARGET" feature "$FEATURE_BACKUP" || ok=1
    apply_one_bind "$UIR_OUTPUT" "$UIR_TARGET" uir "$UIR_BACKUP" || ok=1
    all_outputs_effective || ok=1
    [ "$ok" -eq 0 ] && printf '%s\n' bind > "$STATE_DIR/runtime_mode"
    return "$ok"
}

namespace_id() {
    readlink "$1/ns/mnt" 2>/dev/null
}

apply_bind_global() {
    if [ "$(namespace_id /proc/self)" != "$(namespace_id /proc/1)" ] && command -v nsenter >/dev/null 2>&1; then
        nsenter -t 1 -m -- "$MODDIR/hdrctl.sh" _apply-bind
    else
        apply_bind_local
    fi
}

all_outputs_effective() {
    ok=0
    if [ -f "$FEATURE_OUTPUT" ] && ! cmp -s "$FEATURE_OUTPUT" "$FEATURE_TARGET" 2>/dev/null; then ok=1; fi
    if [ ! -f "$FEATURE_OUTPUT" ] && [ -f "$FEATURE_BACKUP" ] && ! cmp -s "$FEATURE_BACKUP" "$FEATURE_TARGET" 2>/dev/null; then ok=1; fi
    if [ -f "$UIR_OUTPUT" ] && ! cmp -s "$UIR_OUTPUT" "$UIR_TARGET" 2>/dev/null; then ok=1; fi
    if [ ! -f "$UIR_OUTPUT" ] && [ -f "$UIR_BACKUP" ] && ! cmp -s "$UIR_BACKUP" "$UIR_TARGET" 2>/dev/null; then ok=1; fi
    [ "$ok" -eq 0 ]
}

boot_prepare() {
    ensure_layout || return 1
    rm -f "$STATE_DIR/feature_bound" "$STATE_DIR/uir_bound" "$STATE_DIR/runtime_mode" 2>/dev/null
    sync_sources
    rebuild_configs || log_msg WARN "One or more XML files could not be generated"
    effective="$(choose_effective_mode)"
    set_mount_marker "$effective"
    log_msg INFO "Mount policy: configured=$(configured_mode), effective=$effective, root=$(root_impl), meta=$(meta_id)"
    if [ "$effective" = bind ]; then
        apply_bind_local
    else
        log_msg INFO "Staged files for metamodule; post-mount fallback is armed"
    fi
}

post_mount_check() {
    ensure_layout || return 1
    effective="$(cat "$STATE_DIR/effective_mode" 2>/dev/null)"
    [ "$effective" = meta ] || return 0
    if all_outputs_effective; then
        printf '%s\n' meta > "$STATE_DIR/runtime_mode"
        log_msg INFO "Metamodule mount verified"
        return 0
    fi
    log_msg WARN "Metamodule did not expose the staged my_product files; falling back to bind mounts"
    apply_bind_local
}

repair_mount() {
    ensure_layout || return 1
    rebuild_configs || true
    if all_outputs_effective; then
        log_msg DEBUG "Runtime XML view is current"
        return 0
    fi
    log_msg WARN "Runtime XML view is stale; applying bind fallback"
    apply_bind_global
}

set_mode() {
    mode="$1"
    case "$mode" in auto|meta|bind) ;; *) printf 'Invalid mode: %s\n' "$mode" >&2; return 2 ;; esac
    ensure_layout || return 1
    printf '%s\n' "$mode" > "$MODE_FILE"
    effective="$(choose_effective_mode)"
    set_mount_marker "$effective"
    printf 'configured=%s\neffective_next_boot=%s\n' "$mode" "$effective"
    log_msg INFO "User selected mount mode: $mode (next boot: $effective)"
}

count_lines_in_file() {
    [ -s "$1" ] || { printf '0'; return; }
    wc -l < "$1" 2>/dev/null | tr -d '[:space:]'
}

count_selected() {
    list="$TMP_DIR/count.$$.txt"
    normalise_list "$1" "$2" "$list"
    count_lines_in_file "$list"
    rm -f "$list" 2>/dev/null
}

json_bool() { if "$@"; then printf true; else printf false; fi; }

json_pkg_array() {
    awk '
        BEGIN { printf "[" }
        length($0) > 0 {
            if (n++ > 0) printf ","
            printf "\"%s\"", $0
        }
        END { printf "]" }
    ' "$1" 2>/dev/null
}

file_effective() {
    generated="$1"
    backup="$2"
    target="$3"
    if [ -f "$generated" ]; then
        cmp -s "$generated" "$target" 2>/dev/null
    elif [ -f "$backup" ]; then
        cmp -s "$backup" "$target" 2>/dev/null
    else
        return 0
    fi
}

print_status_json() {
    configured="$(configured_mode)"
    effective="$(cat "$STATE_DIR/effective_mode" 2>/dev/null)"
    [ -n "$effective" ] || effective="$(choose_effective_mode)"
    runtime="$(cat "$STATE_DIR/runtime_mode" 2>/dev/null)"
    meta="$(meta_id | tr -cd 'A-Za-z0-9._-')"
    ver="$(module_version)"
    feature_scheme="$(cat "$STATE_DIR/feature_scheme" 2>/dev/null | tr -cd 'A-Za-z0-9_.,:-')"
    uir_scheme="$(cat "$STATE_DIR/uir_scheme" 2>/dev/null | tr -cd 'A-Za-z0-9_.,:-')"
    feature_count="$(count_selected "$APP_LIST" feature)"
    uir_count="$(count_selected "$APP_LIST_NEW" uir)"
    stock_feat_tmp="$TMP_DIR/status-stock-feat.$$.txt"
    stock_uir_tmp="$TMP_DIR/status-stock-uir.$$.txt"
    extract_stock_feature_apps "$stock_feat_tmp"
    extract_uir_apps "$UIR_BACKUP" "$stock_uir_tmp"
    stock_feat_count="$(count_lines_in_file "$stock_feat_tmp")"
    stock_uir_count="$(count_lines_in_file "$stock_uir_tmp")"
    rm -f "$stock_feat_tmp" "$stock_uir_tmp" 2>/dev/null
    printf '{"version":"%s","configuredMode":"%s","effectiveMode":"%s","runtimeMode":"%s","root":"%s","metaId":"%s","featureScheme":"%s","uirScheme":"%s","featureSelected":%s,"uirSelected":%s,"stockFeatureCount":%s,"stockUirCount":%s,"featureBackupExists":%s,"uirBackupExists":%s,"featureGenerated":%s,"uirGenerated":%s,"featureEffective":%s,"uirEffective":%s,"refreshPending":%s}\n' \
        "${ver:-unknown}" "$configured" "$effective" "$runtime" "$(root_impl)" "$meta" "$feature_scheme" "$uir_scheme" \
        "${feature_count:-0}" "${uir_count:-0}" \
        "${stock_feat_count:-0}" "${stock_uir_count:-0}" \
        "$(json_bool xml_looks_valid "$FEATURE_BACKUP")" "$(json_bool xml_looks_valid "$UIR_BACKUP")" \
        "$(json_bool test -f "$FEATURE_OUTPUT")" "$(json_bool test -f "$UIR_OUTPUT")" \
        "$(json_bool file_effective "$FEATURE_OUTPUT" "$FEATURE_BACKUP" "$FEATURE_TARGET")" \
        "$(json_bool file_effective "$UIR_OUTPUT" "$UIR_BACKUP" "$UIR_TARGET")" \
        "$(json_bool test -f "$STATE_DIR/refresh_pending")"
}

# Single-shot bootstrap payload for WebUI so startup needs only one shell call
# instead of a dozen separate existence checks and file reads.
print_webui_init() {
    ensure_layout || return 1
    sel_tmp="$TMP_DIR/webui-sel.$$.txt"
    sel_new_tmp="$TMP_DIR/webui-sel-new.$$.txt"
    sel_merged="$TMP_DIR/webui-sel-merged.$$.txt"
    stock_feat_tmp="$TMP_DIR/webui-stock-feat.$$.txt"
    stock_uir_tmp="$TMP_DIR/webui-stock-uir.$$.txt"

    normalise_list "$APP_LIST" feature "$sel_tmp"
    normalise_list "$APP_LIST_NEW" uir "$sel_new_tmp"
    awk 'length($0) > 0 && !seen[$0]++' "$sel_tmp" "$sel_new_tmp" > "$sel_merged" 2>/dev/null
    extract_stock_feature_apps "$stock_feat_tmp"
    extract_uir_apps "$UIR_BACKUP" "$stock_uir_tmp"

    printf '{"status":'
    print_status_json | tr -d '\r\n'
    printf ',"selected":'
    json_pkg_array "$sel_merged"
    printf ',"stockFeature":'
    json_pkg_array "$stock_feat_tmp"
    printf ',"stockUir":'
    json_pkg_array "$stock_uir_tmp"
    printf '}\n'

    rm -f "$sel_tmp" "$sel_new_tmp" "$sel_merged" "$stock_feat_tmp" "$stock_uir_tmp" 2>/dev/null
}

print_status_text() {
    print_status_json
    printf '\nMount entries:\n'
    awk -v a="$FEATURE_TARGET" -v b="$UIR_TARGET" '$5 == a || $5 == b { print }' /proc/self/mountinfo 2>/dev/null
    printf '\nRecent log:\n'
    tail -n 30 "$LOG_FILE" 2>/dev/null
}

schedule_refresh() {
    ensure_layout || return 1
    : > "$STATE_DIR/refresh_pending"
    log_msg INFO "Clean source refresh scheduled for next boot"
    printf '%s\n' 'refresh_scheduled=true'
}

case "$1" in
    boot)
        ensure_layout || exit 1
        if [ -f "$STATE_DIR/refresh_pending" ]; then
            rm -f "$STATE_DIR/source_feature.hash" "$STATE_DIR/source_uir.hash" "$STATE_DIR/refresh_pending" 2>/dev/null
        fi
        boot_prepare
        ;;
    rebuild|prepare)
        ensure_layout && rebuild_configs
        ;;
    post-mount)
        post_mount_check
        ;;
    repair|apply)
        repair_mount
        ;;
    _apply-bind)
        apply_bind_local
        ;;
    set-mode)
        set_mode "$2"
        ;;
    refresh)
        schedule_refresh
        ;;
    webui-init)
        print_webui_init
        ;;
    status)
        ensure_layout || exit 1
        if [ "$2" = --json ]; then print_status_json; else print_status_text; fi
        ;;
    *)
        printf 'Usage: %s {boot|rebuild|post-mount|repair|apply|set-mode auto|meta|bind|refresh|webui-init|status [--json]}\n' "$0" >&2
        exit 2
        ;;
esac
