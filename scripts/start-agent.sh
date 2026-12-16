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
test -f bridge/codex-exec.sh && test -x bridge/codex-exec.sh || { echo '请检查 bridge/codex-exec.sh 执行位。' >&2; exit 1; }
command -v codex >/dev/null
codex login status >/dev/null 2>&1 || { echo '请先在 Ubuntu 登录 Codex。'; exit 1; }
if systemctl --user is-active --quiet "$unit"; then
  test "$directory" = "$PWD" || exit 1
  echo 'Codex bridge already running'
else
  umask 077
  mkdir -p .local/bridge
  systemd-run --user --quiet --collect --unit=atoms-demo-codex --working-directory="$PWD" \
    --property=Restart=on-failure --property=RestartSec=3 --property=UMask=0077 \
    --setenv=PATH="$PATH" --setenv=CODEX_MODEL="${CODEX_MODEL:-}" \
    --setenv=CODEX_HOME="${CODEX_HOME:-$HOME/.codex}" "$(command -v node)" bridge/main.ts
fi
for n in 1 2 3 4 5 6 7 8; do
  if curl --silent --fail --max-time 2 --unix-socket .local/bridge/agent.sock http://localhost/ready; then echo; exit 0; fi
  sleep 1
done
echo "Codex bridge did not start." >&2
exit 1
