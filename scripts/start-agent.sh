#!/bin/sh
# Linux private workspace, transient user service. Does not install anything at login.
set -eu
cd -P "$(dirname "$0")/.."
unit=atoms-demo-codex.service
directory=$(systemctl --user show "$unit" -p WorkingDirectory --value) || { test "$?" -eq 4 || exit 1; directory=; }
if [ -n "$directory" ] && [ "$directory" != "$PWD" ]; then
  echo '固定 bridge 单元属于其他目录，请使用独立前台 bridge。' >&2
  exit 1
fi
# The fixed unit uses the repository socket, independent of caller overrides.
export BRIDGE_SOCKET="$PWD/.local/bridge/agent.sock"
state=$(systemctl --user show "$unit" -p ActiveState --value) || { test "$?" -eq 4 || exit 1; state=inactive; }
probe_unit() {
  node scripts/doctor.ts --bridge-only && exit 0
  echo '探测失败，固定单元可能仍在运行，请检查 systemctl --user status atoms-demo-codex.service。' >&2
  exit 1
}
case "$state" in
  active)
    test "$directory" = "$PWD" || { echo '无法确认单元目录，停止启动。' >&2; exit 1; }
    probe_unit
    ;;
  inactive) ;;
  *) echo '固定单元状态异常或正在切换，请先核实。' >&2; exit 1 ;;
esac
if [ -e "$BRIDGE_SOCKET" ] || [ -L "$BRIDGE_SOCKET" ]; then
  echo '已有前台 bridge 或残留套接字，请先核实，拒绝启动固定单元。' >&2
  exit 1
fi
test -f bridge/codex-exec.sh && test -x bridge/codex-exec.sh || { echo '请检查 bridge/codex-exec.sh 执行位。' >&2; exit 1; }
command -v codex >/dev/null
codex login status >/dev/null 2>&1 || { echo '请先在 Ubuntu 登录 Codex。'; exit 1; }
umask 077
mkdir -p .local/bridge
systemd-run --user --quiet --collect --unit=atoms-demo-codex --working-directory="$PWD" \
    --property=Restart=on-failure --property=RestartSec=3 --property=UMask=0077 \
    --setenv=BRIDGE_SOCKET="$BRIDGE_SOCKET" --setenv=PATH="$PATH" --setenv=CODEX_MODEL="${CODEX_MODEL:-}" \
    --setenv=CODEX_HOME="${CODEX_HOME:-$HOME/.codex}" "$(command -v node)" bridge/main.ts
for n in 1 2 3 4 5 6 7 8; do
  if [ -S "$BRIDGE_SOCKET" ]; then
    probe_unit
  fi
  sleep 1
done
echo 'bridge 套接字未就绪，固定单元可能仍在运行，请检查 systemctl --user status atoms-demo-codex.service。' >&2
exit 1
