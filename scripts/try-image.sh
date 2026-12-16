#!/usr/bin/env bash
# Run from a trusted checkout with a local Docker Engine and Compose v2.
set -euo pipefail
umask 077
fail() { printf '%s\n' "$*" >&2; exit 1; }
action=${1:-start}
case $action in start|stop|down) ;; *) fail '用法：scripts/try-image.sh [start|stop|down]' ;; esac
(( $# <= 1 )) || fail '仅接受 start、stop 或 down。'
(( EUID != 0 )) || fail '请使用能运行 Docker 的普通用户，勿用 sudo。'
cd -P "$(dirname "$0")/.."
file=compose.image.yaml
project=atoms-demo-image
[[ -f $file ]] || fail '缺少 compose.image.yaml。'
for var in "${!COMPOSE_@}"; do unset "$var"; done
export COMPOSE_DISABLE_ENV_FILE=1 ATOMS_IMAGE_ROOT="$PWD" ATOMS_UID="$(id -u)" ATOMS_GID="$(id -g)"
export PORT=${PORT:-15173} ATOMS_IMAGE_TAG=${ATOMS_IMAGE_TAG:-latest}
[[ $PORT =~ ^[1-9][0-9]{3,4}$ ]] && (( PORT >= 1024 && PORT <= 65535 )) || fail 'PORT 应为 1024 至 65535。'
[[ $ATOMS_IMAGE_TAG =~ ^(latest|sha-[0-9a-f]{12})$ ]] || fail '仅支持 latest 或 sha- 加 12 位小写十六进制提交号。'
web_image=ikarishinji/atoms-demo:$ATOMS_IMAGE_TAG
command -v docker >/dev/null || fail '找不到 docker 命令。请安装 Docker Desktop 或 Docker CLI，并确认 docker 在 PATH 中。'
[[ -z ${DOCKER_HOST:-} || ${DOCKER_HOST:-} == unix:///?* ]] ||
  fail 'DOCKER_HOST 未指向本机 Unix 套接字。请在使用本机 Docker 的终端核对 DOCKER_HOST 后重试。'
endpoint=$(docker context inspect --format '{{(index .Endpoints "docker").Host}}' 2>/dev/null) ||
  fail '无法读取 Docker 上下文。请用 docker context ls 核对当前上下文和 DOCKER_CONTEXT。'
[[ $endpoint == unix:///?* ]] || fail '当前 Docker 上下文未使用本机 Unix 套接字。请用 docker context ls 确认本机上下文。'
docker compose version >/dev/null 2>&1 || fail '无法使用 docker compose。请安装支持 up --wait 的 Compose v2 插件。'
docker version --format '{{.Server.Version}}' >/dev/null 2>&1 ||
  fail '无法连接本机 Docker。请启动 Docker Desktop 或 Docker Engine，确认当前普通用户可运行 docker info。'

# Keep provenance on the volume even after down removes both containers.
compose() {
  docker compose -p "$project" --env-file /dev/null -f "$file" -f - "$@" <<'YAML'
volumes:
  image_db_data:
    labels: &owner
      io.atoms-demo.try-root: "${ATOMS_IMAGE_ROOT:?}"
networks:
  private:
    labels: *owner
services:
  db:
    labels: *owner
  web:
    labels: *owner
YAML
}

if [[ $action != stop ]]; then
  images=$(compose config --images)
  [[ $images == "$web_image"$'\n'postgres:17-alpine || $images == postgres:17-alpine$'\n'"$web_image" ]] ||
    fail '镜像名称与预期不符，请检查 compose.image.yaml。'
fi
[[ ! -L .local ]] || fail '拒绝使用链接目录 .local。'
mkdir -p .local
[[ -O .local ]] || fail '请核对 .local 所有者。'
lock=.local/try-image.lock
mkdir "$lock" 2>/dev/null || fail '已有启动操作或残留锁，请先核对 .local/try-image.lock。'
trap 'rmdir "$lock"' EXIT

foreign() { fail '同名资源归属不同、已被其他容器使用或无法核实。请回到创建它的目录操作，切勿删除数据库卷。'; }
filter=label=com.docker.compose.project=$project
volume=${project}_image_db_data
network=${project}_private
state=
has_resources=false
has_network=false
for type in volume network; do
  expected=$network
  if [[ $type == volume ]]; then expected=$volume; fi
  found=$(docker "$type" ls --filter "$filter" --format '{{.Name}}')
  named=$(docker "$type" ls --filter "name=^$expected$" --format '{{.Name}}')
  [[ $found == "$named" ]] || foreign
  [[ -n $found ]] || continue
  has_resources=true
  [[ $found == "$expected" ]] || foreign
  [[ $(docker "$type" inspect --format '{{index .Labels "io.atoms-demo.try-root"}}' "$expected") == "$PWD" ]] || foreign
  if [[ $type == volume ]]; then state=existing; else has_network=true; fi
done
ids=$(docker ps -aq --no-trunc --filter "$filter")
reserved=$(docker ps -aq --no-trunc --filter "name=^/$project[-_](web|db)[-_]1$")
for id in $reserved; do
  [[ " ${ids//$'\n'/ } " == *" $id "* ]] || foreign
done
running=false
web=
db=
for id in $ids; do
  [[ $(docker inspect --format '{{index .Config.Labels "io.atoms-demo.try-root"}}' "$id") == "$PWD" ]] || foreign
  [[ $(docker inspect --format '{{index .Config.Labels "com.docker.compose.project.working_dir"}}' "$id") == "$PWD" ]] || foreign
  case $(docker inspect --format '{{index .Config.Labels "com.docker.compose.service"}}' "$id") in
    db) [[ -z $db ]] || foreign; db=$id ;;
    web) [[ -z $web ]] || foreign; web=$id; running=$(docker inspect --format '{{.State.Running}}' "$id") ;;
    *) foreign ;;
  esac
done
# Stop only the inspected containers, even if the password file is missing.
# Never let a second project lookup select containers that joined later.
if [[ $action == stop ]]; then
  [[ -n $ids ]] || fail '当前没有可停止的项目。'
  if [[ -n $web ]]; then docker stop "$web"; fi
  if [[ -n $db ]]; then docker stop "$db"; fi
  exit 0
fi
[[ -z $ids || $state == existing ]] || fail '容器仍在但数据库卷缺失，已停止。'
# Check attachments independently of the Compose project label, including
# stopped containers. Only the verified database may mount its data volume.
if [[ $state == existing ]]; then
  attached=$(docker ps -aq --no-trunc --filter "volume=$volume")
  [[ -z $attached || $attached == "$db" ]] || foreign
fi
if [[ $has_network == true ]]; then
  attached=$(docker ps -aq --no-trunc --filter "network=$network")
  for id in $attached; do
    [[ $id == "$web" || $id == "$db" ]] || foreign
  done
fi
password_path=.local/pg-password
[[ ! -L $password_path ]] || fail '密码文件不能为链接。'
port_busy() {
  { command -v lsof >/dev/null && lsof -nP -t -iTCP:"$1" -sTCP:LISTEN >/dev/null; } ||
    { command -v ss >/dev/null && [[ -n $(ss -H -ltn "sport = :$1") ]]; }
}
if [[ $action == start && $running == false ]] && port_busy "$PORT"; then
  [[ -z $web ]] || fail "端口 $PORT 已占用。请等原端口空闲后重启。已有容器换端口前需备份并在原目录执行 ./scripts/try-image.sh down。"
  for candidate in 25173 35173; do
    [[ $candidate != "$PORT" ]] && ! port_busy "$candidate" || continue
    fail "端口 $PORT 已占用。可尝试 ATOMS_IMAGE_TAG=$ATOMS_IMAGE_TAG PORT=$candidate ./scripts/try-image.sh。"
  done
  fail "端口 $PORT 已占用。请将 PORT 设为其他空闲端口（1024 至 65535），再用原参数启动。"
fi
if [[ ! -e $password_path ]]; then
  [[ $has_resources == false && -z $ids ]] || fail '已有项目缺少原 .local/pg-password，请从备份恢复原文件。'
  [[ $action == start ]] || fail '当前没有可停止的项目。'
  (set -C; od -An -v -N32 -tx1 /dev/urandom | tr -d ' \n' > "$password_path")
fi
[[ -f $password_path && -s $password_path && -r $password_path && -O $password_path ]] || fail '密码文件为空、不可读或所有者不匹配，请核对原文件。'
mode=$(stat -c '%a:%h' "$password_path" 2>/dev/null || stat -f '%Lp:%l' "$password_path")
[[ $mode == 600:1 ]] || fail '原密码文件应为单一普通文件，权限 0600。'
if [[ $action == down ]]; then compose down; exit; fi
if [[ -n $web ]]; then
  addr=$(docker inspect --format '{{range index .HostConfig.PortBindings "5173/tcp"}}{{.HostIp}}:{{.HostPort}}{{end}}' "$web")
  [[ $addr == 127.0.0.1:"$PORT" && $(docker inspect --format '{{.Config.Image}}' "$web") == "$web_image" ]] ||
    fail '已有容器的端口或标签不同。请沿用原参数，或备份后先执行 scripts/try-image.sh down。'
fi
set -- up -d --no-build --no-recreate --wait --wait-timeout 100
if [[ -n $web ]]; then set -- "$@" --pull never; fi
compose "$@" || fail '启动失败。请检查端口、镜像和原密码权限。若需换端口，先 down 保留卷，再设 PORT。'
printf 'Atoms Demo 已就绪  http://127.0.0.1:%s/\n' "$PORT"
