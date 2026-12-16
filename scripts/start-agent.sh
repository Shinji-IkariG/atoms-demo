#!/bin/sh
# Linux private workspace, transient user service. Does not install anything at login.
set -eu
cd "$(dirname "$0")/.."
node scripts/prepare.ts
command -v codex >/dev/null
codex login status >/dev/null 2>&1 || { echo '请先在 Ubuntu 登录 Codex。'; exit 1; }
if systemctl --user is-active --quiet atoms-demo-codex.service; then
  echo 'Codex bridge already running'
else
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
