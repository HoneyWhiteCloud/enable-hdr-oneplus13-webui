#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT
mkdir -p "$WORK/bin"

cat > "$WORK/bin/getevent" <<'EOF'
#!/usr/bin/env bash
count=0
[ ! -f "$GETEVENT_STATE" ] || count="$(cat "$GETEVENT_STATE")"
count=$((count + 1))
printf '%s\n' "$count" > "$GETEVENT_STATE"
if [ "$count" -le 5 ]; then
  printf '%s\n' '/dev/input/event0: EV_KEY KEY_VOLUMEUP DOWN'
else
  printf '%s\n' '/dev/input/event0: EV_KEY KEY_VOLUMEDOWN DOWN'
fi
EOF
chmod +x "$WORK/bin/getevent"

GETEVENT_STATE="$WORK/getevent.state" PATH="$WORK/bin:$PATH" \
  bash "$ROOT/action.sh" > "$WORK/output.txt"

grep -Fq '音量上鍵：下一項；音量下鍵：確認' "$WORK/output.txt"
grep -Fq '> 退出' "$WORK/output.txt"
grep -Fq "$(printf '\033[H\033[J')" "$WORK/output.txt"
! grep -Fq "$(printf '\033[2J\033[H')" "$WORK/output.txt"
grep -Fq 'print_screen "$screen"' "$ROOT/action.sh"
! grep -Fq 'clear_action_screen' "$ROOT/action.sh"
! grep -Fq '允許 Action 使用 getevent' "$ROOT/action.sh"
! grep -Fq 'deadline=' "$ROOT/action.sh"
[ "$(cat "$WORK/getevent.state")" = 6 ]

# Mirror ReSukiSU's ExecuteModuleActionViewModel: a line beginning with this
# exact prefix replaces the displayed state; every other line is appended.
clear_prefix="$(printf '\033[H\033[J')"
screen=''
while IFS= read -r line || [ -n "$line" ]; do
  case "$line" in
    "$clear_prefix"*) screen="${line#"$clear_prefix"}"$'\n' ;;
    *) screen+="$line"$'\n' ;;
  esac
done < "$WORK/output.txt"
[ "$(printf '%s' "$screen" | grep -Fc 'HDR 模組工具')" = 1 ]
[ "$(printf '%s' "$screen" | grep -Fc '音量上鍵：下一項；音量下鍵：確認')" = 1 ]
printf '%s' "$screen" | grep -Fq '> 退出'

# Every replacement marker emitted by the menu must share its first callback
# line with visible text.  A marker-only stdout item is ignored by v35077 once
# ksud/libsu splits the following printf into another callback.
while IFS= read -r line; do
  case "$line" in
    "$clear_prefix") echo 'bare clear-screen callback found' >&2; exit 1 ;;
  esac
done < "$WORK/output.txt"

echo 'action volume-key test passed'
