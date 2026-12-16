#!/bin/sh
# The SDK runs "codex exec". Do not load the user's interactive tools or persist project turns.
set -eu
test "$1" = exec
shift
exec codex exec --ephemeral --ignore-user-config "$@"
