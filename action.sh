#!/system/bin/sh

MODDIR="${0%/*}"
HDRCTL="$MODDIR/hdrctl.sh"

print_line() { printf '%s\n' "$*"; }
# ReSukiSU v35077 only replaces the current Action output when one complete
# stdout item begins with this prefix.  Emit the prefix and the first visible
# line in the same printf call so ksud/libsu cannot deliver a bare prefix as a
# separate callback.  The final printf receives the entire frame as one string
# argument rather than formatting the escape prefix and body separately.
print_screen() {
    frame="$(printf '\033[H\033[J')$1"
    printf '%s\n' "$frame"
}

GETEVENT_BIN=/system/bin/getevent
[ -x "$GETEVENT_BIN" ] || GETEVENT_BIN="$(command -v getevent 2>/dev/null)"

capture_volume_events() {
    if [ -x /system/bin/timeout ]; then
        /system/bin/timeout 1 "$GETEVENT_BIN" -ql 2>/dev/null
    elif command -v timeout >/dev/null 2>&1; then
        timeout 1 "$GETEVENT_BIN" -ql 2>/dev/null
    elif command -v toybox >/dev/null 2>&1; then
        toybox timeout 1 "$GETEVENT_BIN" -ql 2>/dev/null
    else
        # A press/release normally produces at least four MSC/KEY/SYN events.
        # This fallback blocks until a key is pressed, but does not lose the
        # volume event by reading only one low-level event.
        "$GETEVENT_BIN" -qlc 4 2>/dev/null
    fi
}

wait_volume_key() {
    while :; do
        if [ -z "$GETEVENT_BIN" ] || [ ! -x "$GETEVENT_BIN" ]; then
            GETEVENT_BIN="$(command -v getevent 2>/dev/null)"
            [ -n "$GETEVENT_BIN" ] || { sleep 1; continue; }
        fi
        events="$(capture_volume_events)"
        case "$events" in
            *KEY_VOLUMEUP*DOWN*) sleep 0.20; return 0 ;;
            *KEY_VOLUMEDOWN*DOWN*) sleep 0.20; return 1 ;;
        esac
    done
}

pause_for_return() {
    print_line ""
    print_line "按任一音量鍵返回選單"
    wait_volume_key >/dev/null 2>&1
}

choose_item() {
    title="$1"
    shift
    count=$#
    selected=1
    while :; do
        screen="$(printf '%s\n%s' "$title" "音量上鍵：下一項；音量下鍵：確認")"
        index=1
        for item in "$@"; do
            if [ "$index" -eq "$selected" ]; then
                line="> $item"
            else
                line="  $item"
            fi
            screen="${screen}
${line}"
            index=$((index + 1))
        done
        # Send the whole frame through one shell builtin invocation.  This is
        # deliberately not split into a clear printf followed by menu lines.
        print_screen "$screen"
        wait_volume_key
        case "$?" in
            0)
                selected=$((selected + 1))
                [ "$selected" -le "$count" ] || selected=1
                ;;
            1)
                CHOICE="$selected"
                return 0
                ;;
        esac
    done
}

choose_mode() {
    choose_item "選擇掛載方式" \
        "自動（推薦：相容元模組，失敗時 bind 回退）" \
        "元模組優先（實驗性）" \
        "強制 bind（最穩定）" \
        "返回" || return 1
    case "$CHOICE" in
        1) "$HDRCTL" set-mode auto ;;
        2) "$HDRCTL" set-mode meta ;;
        3) "$HDRCTL" set-mode bind ;;
        4) return ;;
    esac
    print_screen "設定已保存；重新開機後完整套用。"
    pause_for_return
}

main_menu() {
    while :; do
        choose_item "HDR 模組工具" \
            "查看狀態與診斷" \
            "選擇掛載方式" \
            "重新生成 XML" \
            "立即套用（bind 到全域 mount namespace）" \
            "下次開機重新擷取系統原檔" \
            "退出" || return 1
        case "$CHOICE" in
            1)
                print_screen "狀態與診斷"
                "$HDRCTL" status
                pause_for_return
                ;;
            2) choose_mode ;;
            3)
                print_screen "重新生成 XML"
                "$HDRCTL" rebuild && print_line "XML 已重新生成。"
                pause_for_return
                ;;
            4)
                print_screen "立即套用"
                "$HDRCTL" apply && print_line "已套用；若顯示服務已讀取舊設定，仍需重新開機。"
                pause_for_return
                ;;
            5)
                print_screen "重新擷取系統原檔"
                "$HDRCTL" refresh && print_line "已排程；下次開機會從未掛載的系統檔重新備份並生成。"
                pause_for_return
                ;;
            6) return 0 ;;
        esac
    done
}

if [ ! -x "$HDRCTL" ]; then
    print_line "錯誤：hdrctl.sh 不存在或不可執行。"
    exit 1
fi

# Arguments are useful over adb: action.sh status, action.sh mode bind, etc.
case "$1" in
    status) "$HDRCTL" status ;;
    mode) "$HDRCTL" set-mode "$2" ;;
    rebuild) "$HDRCTL" rebuild ;;
    apply) "$HDRCTL" apply ;;
    refresh) "$HDRCTL" refresh ;;
    '') main_menu ;;
    *) print_line "Usage: action.sh [status|mode auto|meta|bind|rebuild|apply|refresh]"; exit 2 ;;
esac
