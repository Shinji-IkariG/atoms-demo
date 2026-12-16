# 回滚与恢复核对单

## 第一步，在原实例留存回退依据

以下以本机生成模式为例。操作者逐段执行，任一步失败立即停止并保留现场。暂停写入和新请求，等任务及独立 bridge 请求结束，全程串行操作。核对提交、原目录、用户、项目和端口，保留旧源码、锁定依赖及配套 bridge。在独立工作树完成测试、构建和迁移检查。

在原仓库根目录用专用 Bash，按 README 导出 ATOMS_UID、ATOMS_GID、COMPOSE_PROJECT_NAME 和实际 PORT。保持本机 Docker 上下文不变。**原终端丢失就停止，不得用升级后的实例重新取值。**

```bash
set -eu
export COMPOSE_PROJECT_NAME="${COMPOSE_PROJECT_NAME:?}" PORT="${PORT:?}"
origin_dir=$(pwd -P)
readonly origin_dir origin_project="$COMPOSE_PROJECT_NAME" origin_port="$PORT"
instance_compose() {
  PORT="$origin_port" docker compose -p "$origin_project" --project-directory "$origin_dir" \
    -f "$origin_dir/compose.yaml" -f "$origin_dir/compose.local.yaml" "$@"
}
check_owner() {
  test "$(docker inspect -f '{{index .Config.Labels "com.docker.compose.project"}}' "$1")" = "$origin_project"
  test "$(docker inspect -f '{{index .Config.Labels "com.docker.compose.project.working_dir"}}' "$1")" = "$origin_dir"
}
check_instance() {
  test "$(pwd -P)" = "$origin_dir"
  test "$COMPOSE_PROJECT_NAME" = "$origin_project"
  test "$PORT" = "$origin_port"
  test "$(instance_compose ps -q db)" = "$origin_db"
  check_owner "$origin_db"
  web=$(instance_compose ps -aq web)
  check_owner "$web"
  binding=$(docker inspect -f '{{range index .HostConfig.PortBindings "5173/tcp"}}{{.HostIp}}:{{.HostPort}}|{{end}}' "$web")
  test "$binding" = "127.0.0.1:$origin_port|"
  active=$(docker exec "$origin_db" psql -XAtw -U atoms -d atoms \
    -c "SELECT count(*) FROM public.jobs WHERE status='running'")
  test "$active" = 0
}
origin_db=$(instance_compose ps -q db)
test -n "$origin_db"
readonly origin_db
check_instance
test "$(instance_compose ps -q web)" = "$web"
previous=$(docker inspect -f '{{.Image}}' "$web")
backup_image="$origin_project-web:before-$(date -u +%Y%m%d%H%M%S)"
readonly previous backup_image
docker image tag "$previous" "$backup_image"
check_rollback() {
  check_instance
  test "$(docker image inspect -f '{{.Id}}' "$backup_image")" = "$previous"
}
check_rollback
readonly -f instance_compose check_owner check_instance check_rollback
printf '%s %s\n' "$previous" "$backup_image"
```

私下记录完整镜像 ID 和标签。标签只保留旧 Web。另按 README 的备份段执行到生成并检查 dump，私密保存副本。备份不得进入构建上下文。

## 第二步，另开干净的 Bash 演练还原

在专用验收环境用合成数据。准备全新的隔离源码目录，安装锁定依赖，按 README 导出 UID/GID 对应变量和全新的 COMPOSE_PROJECT_NAME、PORT、PG_LOCAL_PORT，确认与原实例及其他实例均不冲突。使用独立密码、容器和命名卷。仅在新目录执行以下命令，DUMP 指向私有备份的绝对路径。

```bash
set -eu
umask 077
: "${DUMP:?备份文件的绝对路径}"
: "${COMPOSE_PROJECT_NAME:?新建的隔离项目名}"
: "${PORT:?单独的环回端口}"
: "${PG_LOCAL_PORT:?单独的数据库端口}"
test -s "$DUMP"
pnpm workspace:up
rehearsal_compose() { docker compose -p "$COMPOSE_PROJECT_NAME" -f compose.yaml "$@"; }
rehearsal_compose exec -T db pg_restore -l < "$DUMP" >/dev/null
rehearsal_compose exec -T db createdb -U atoms -T template0 rehearsal
rehearsal_compose exec -T db pg_restore -U atoms -d rehearsal \
  --no-privileges --no-owner --exit-on-error --single-transaction < "$DUMP"
printf '%s\n' 'services:' '  web:' '    environment:' '      PGDATABASE: rehearsal' \
  > .local/rehearsal.yaml
rehearsal_compose -f .local/rehearsal.yaml up -d --no-deps --no-build --wait web
node scripts/doctor.ts --basic
```

核对四表计数，并用相同主机名、原浏览器配置打开隔离端口，在项目列表确认原记录、当前版、历史和实际交互。数据恢复不会找回丢失的浏览器 Cookie。若导入出现已有对象等冲突，应停止并新建空演练库排查。禁止将备份覆盖到运行中的原库。

## 第三步，回到第一步的原 Bash 发布

演练通过后关闭演练终端。在原终端单独执行 `check_rollback`，确认仍无写入。按 README 配套升级 bridge 和 Web，用 `node scripts/doctor.ts --compose` 检查。真实模型请求仅在专用验收实例验证。失败时暂停变更并保留现场。

## 第四步，仅在需要时回退程序

先在隔离还原库确认旧版本兼容当前表结构和数据。若不兼容，保持停写，保留原库等待人工决策。确认无独立请求后，在第一步原终端执行下段，检查通过才停 Web。

```bash
(
  set -eu
  check_rollback
  instance_compose stop web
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
  test "$(docker inspect -f '{{.Image}}' "$web")" = "$previous"
  curl -fsS "http://127.0.0.1:$origin_port/api/health"
)
```

按旧版协议复查 bridge 和 Web，用原浏览器核对保存的数据后再恢复写入。检查只反映当时状态。数据库容器已重建或 Web 容器缺失时停止自动回退，人工核实实例归属。
