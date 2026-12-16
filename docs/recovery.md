# 回滚与恢复核对单

## 第一步，在原实例留存回退依据

以下以本机生成模式为例。操作者逐段执行，任一步失败立即停止并保留现场。暂停写入和新请求，等任务及独立 bridge 请求结束，全程串行操作。核对提交、原目录、用户、项目和端口，保留旧源码、锁定依赖及配套 bridge。在独立工作树完成测试、构建和迁移检查。

在原仓库根目录以启动实例的普通用户打开专用 Bash，按原实例配置显式导出 COMPOSE_PROJECT_NAME、实际 Web 端口 PORT 和数据库宿主端口 PG_LOCAL_PORT，即使使用默认端口也要填写。以下命令固定当前用户的 UID 和主组 GID。保持本机 Docker 上下文不变。**原终端丢失就停止，不得用升级后的实例重新取值。**

```bash
set -eu
export COMPOSE_PROJECT_NAME="${COMPOSE_PROJECT_NAME:?}" PORT="${PORT:?}"
export PG_LOCAL_PORT="${PG_LOCAL_PORT:?}"
origin_uid=$(id -u </dev/null)
origin_gid=$(id -g </dev/null)
test "$origin_uid" -ne 0
test "$origin_gid" -ne 0
readonly origin_uid origin_gid origin_pg_port="$PG_LOCAL_PORT"
export ATOMS_UID="$origin_uid" ATOMS_GID="$origin_gid"
origin_dir=$(pwd -P)
readonly origin_dir origin_project="$COMPOSE_PROJECT_NAME" origin_port="$PORT"
instance_compose() {
  PG_LOCAL_PORT="$origin_pg_port" ATOMS_UID="$origin_uid" ATOMS_GID="$origin_gid" \
    PORT="$origin_port" docker compose -p "$origin_project" --project-directory "$origin_dir" \
    -f "$origin_dir/compose.yaml" -f "$origin_dir/compose.local.yaml" "$@"
}
check_owner() {
  test "$(docker inspect -f '{{index .Config.Labels "com.docker.compose.project"}}' "$1" </dev/null)" = "$origin_project"
  test "$(docker inspect -f '{{index .Config.Labels "com.docker.compose.project.working_dir"}}' "$1" </dev/null)" = "$origin_dir"
}
check_instance() {
  local key db_binding
  test "$(pwd -P)" = "$origin_dir"
  test "$COMPOSE_PROJECT_NAME" = "$origin_project"
  test "$PORT" = "$origin_port"
  test "$PG_LOCAL_PORT" = "$origin_pg_port"
  test "$ATOMS_UID" = "$origin_uid"
  test "$ATOMS_GID" = "$origin_gid"
  test "$(id -u </dev/null)" = "$origin_uid"
  test "$(id -g </dev/null)" = "$origin_gid"
  for key in COMPOSE_PROJECT_NAME PORT PG_LOCAL_PORT ATOMS_UID ATOMS_GID; do
    test "$(printenv "$key" </dev/null)" = "${!key}"
  done
  test "$(instance_compose ps -q db </dev/null)" = "$origin_db"
  check_owner "$origin_db"
  db_binding=$(docker inspect -f '{{range index .NetworkSettings.Ports "5432/tcp"}}{{.HostIp}}:{{.HostPort}}|{{end}}' "$origin_db" </dev/null)
  test "$db_binding" = "127.0.0.1:$origin_pg_port|"
  web=$(instance_compose ps -aq web </dev/null)
  check_owner "$web"
  binding=$(docker inspect -f '{{range index .HostConfig.PortBindings "5173/tcp"}}{{.HostIp}}:{{.HostPort}}|{{end}}' "$web" </dev/null)
  test "$binding" = "127.0.0.1:$origin_port|"
  active=$(docker exec "$origin_db" psql -XAtw -U atoms -d atoms \
    -c "SELECT count(*) FROM public.jobs WHERE status='running'" </dev/null)
  test "$active" = 0
}
origin_db=$(instance_compose ps -q db </dev/null)
test -n "$origin_db"
readonly origin_db
check_instance
test "$(instance_compose ps -q web </dev/null)" = "$web"
previous=$(docker inspect -f '{{.Image}}' "$web" </dev/null)
backup_image="$origin_project-web:before-$(date -u +%Y%m%d%H%M%S </dev/null)"
readonly previous backup_image
docker image tag "$previous" "$backup_image" </dev/null
check_rollback() {
  check_instance
  test "$(docker image inspect -f '{{.Id}}' "$backup_image" </dev/null)" = "$previous"
}
check_rollback
readonly -f instance_compose check_owner check_instance check_rollback
set +eu
printf '%s %s\n' "$previous" "$backup_image"
```

私下记录完整镜像 ID 和标签。标签只保留旧 Web。另按 README 的备份段执行到生成并检查 dump，私密保存副本。备份不得进入构建上下文。

## 第二步，另开干净的 Bash 演练还原

仅在专用验收环境用合成数据。另开干净终端，确认 Docker 指向本机，以下命令只保留 HOME 和可信 PATH。不要加载旧环境文件或复用旧目录。先单独启动新 Bash：

```bash
env -i HOME="$HOME" PATH="$PATH" bash --noprofile --norc
```

在新 Bash 中用 `export` 设置 ARCHIVE（按[验收封包](release.md)核验过的源码 tar.gz 绝对路径）、DUMP（私有备份绝对路径）、COMPOSE_PROJECT_NAME（全新 `rehearsal-` 加小写字母或数字）、PORT 和 PG_LOCAL_PORT（两个独占的非默认空闲端口）。确认与原实例及其他实例均不冲突，禁止并发创建资源。整段执行，失败即停止，重新演练须另开终端、换名并重新解包。

```bash
set -eu
umask 077
export LC_ALL=C
[[ ${ARCHIVE:?} = /* && ${DUMP:?} = /* && -s $ARCHIVE && -s $DUMP ]]
project=${COMPOSE_PROJECT_NAME:?}
[[ $project =~ ^rehearsal-[a-z0-9]+$ ]]
for key in COMPOSE_PROJECT_NAME PORT PG_LOCAL_PORT; do
  value=$(printenv "$key" </dev/null)
  test "$value" = "${!key}"
done
for port in "$PORT" "$PG_LOCAL_PORT"; do
  [[ $port =~ ^[1-9][0-9]{3,4}$ ]]
  (( port >= 1024 && port <= 65535 && port != 5173 && port != 55432 ))
done
test "$PORT" != "$PG_LOCAL_PORT"
export ATOMS_UID="$UID" ATOMS_GID="$(id -g </dev/null)"
dir=$(mktemp -d /tmp/atoms-rehearsal-XXXXXXXX </dev/null)
cd "$dir"
tar -xzf "$ARCHIVE" </dev/null
test -f compose.yaml
check_clean() {
  test "$(pwd -P)" = "$dir"
  local key path
  for key in ${!COMPOSE_@} ${!PG@} ${!DOCKER_@} DATABASE_URL BRIDGE_SOCKET GENERATION_MODE; do
    case $key in
      COMPOSE_PROJECT_NAME|PG_LOCAL_PORT) continue ;;
    esac
    [[ ! -v $key ]]
  done
  for path in .git .local .env .env.*; do
    if [[ $path == .env.example && -f $path && ! -L $path ]]; then continue; fi
    [[ ! -e $path && ! -L $path ]]
  done
}
check_clean
pnpm install --frozen-lockfile </dev/null
check_clean
projects=$(docker compose ls --all --format json </dev/null)
node -e 'if (JSON.parse(require("fs").readFileSync(0, "utf8")).some(
  p => p.Name === process.env.COMPOSE_PROJECT_NAME)) process.exit(1)' <<< "$projects"
for kind in container network volume image; do
  args=("$kind" ls)
  case $kind in
    container) args+=(-a); field=Names ;;
    image) args+=(-a); field=Repository ;;
    *) field=Name ;;
  esac
  hits=$(docker "${args[@]}" --filter "label=com.docker.compose.project=$project" -q </dev/null)
  test -z "$hits"
  names=$(docker "${args[@]}" --format "{{.$field}}" </dev/null)
  [[ ! $names =~ (^|[[:space:]])$project([-_.[:space:]]|$) ]]
done
pnpm workspace:up </dev/null
rehearsal_compose() { docker compose -p "$COMPOSE_PROJECT_NAME" -f compose.yaml "$@"; }
rehearsal_compose exec -T db pg_restore -l < "$DUMP" >/dev/null
rehearsal_compose exec -T db createdb -U atoms -T template0 rehearsal </dev/null
rehearsal_compose exec -T db pg_restore -U atoms -d rehearsal \
  --no-privileges --no-owner --exit-on-error --single-transaction < "$DUMP"
printf '%s\n' 'services:' '  web:' '    environment:' '      PGDATABASE: rehearsal' \
  > .local/rehearsal.yaml
rehearsal_compose -f .local/rehearsal.yaml up -d --no-deps --no-build --wait web </dev/null
node scripts/doctor.ts --basic </dev/null
```

核对四表计数，并用相同主机名、原浏览器配置打开隔离端口，在项目列表确认原记录、当前版、历史和实际交互。数据恢复不会找回丢失的浏览器 Cookie。若导入出现已有对象等冲突，应停止并新建空演练库排查。禁止将备份覆盖到运行中的原库。

## 第三步，回到第一步的原 Bash 发布

第一步成功后原终端已用 `set +eu` 关闭严格模式。第三、四步的每个括号块都要作为独立命令执行。禁止裸调核验函数，禁止用 `if`、`&&`、`||` 或 `!` 包裹整个函数调用或括号块，否则 Bash 可能忽略内部失败。

演练通过后关闭演练终端，回原终端先核对停写状态：

```bash
(
  set -eu
  check_rollback
)
```

通过后按 README 停旧 bridge，在原目录更新配套源码和锁定依赖，在独立终端重启 bridge 并核对就绪与协议。回原终端升级 Web：

```bash
(
  set -eu
  check_rollback
  pnpm local:up </dev/null
  node scripts/doctor.ts --compose </dev/null
)
```

真实模型请求仅在专用验收实例验证。升级失败时保持停写，保留现场和原终端，不要重跑第一步。仅在原终端独立执行以下检查，核验失败就停止自动操作：

```bash
(
  set -eu
  check_rollback
  instance_compose ps -a </dev/null
)
```

## 第四步，仅在需要时回退程序

先在隔离还原库确认旧版本兼容当前表结构和数据。若不兼容，保持停写，保留原库等待人工决策。确认无独立请求后，在第一步原终端执行下段，检查通过才停 Web。

```bash
(
  set -eu
  check_rollback
  instance_compose stop web </dev/null
)
```

成功后停本实例 bridge，在原目录以原用户恢复配套源码和锁定依赖，启动旧 bridge。保持原数据库运行。仍在原终端执行下段，重新核对后仅替换 Web，数据库不会还原。

```bash
(
  set -eu
  check_rollback
  instance_compose -f - up -d --no-build --no-deps --pull never --wait web <<EOF
services:
  web:
    image: $backup_image
EOF
  check_instance
  test "$(docker inspect -f '{{.Image}}' "$web" </dev/null)" = "$previous"
  curl -fsS "http://127.0.0.1:$origin_port/api/health" </dev/null
)
```

按旧版协议复查 bridge 和 Web，用原浏览器核对保存的数据后再恢复写入。检查只反映当时状态。数据库容器已重建或 Web 容器缺失时停止自动回退，人工核实实例归属。
