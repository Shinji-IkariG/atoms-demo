# 回滚与恢复核对单

仅适用于 **Linux 从源码部署的本机 Codex 模式**（`compose.yaml` 加 `compose.local.yaml`），使用普通用户、Bash、GNU 核心工具、cmp 和本机 Docker。按[自托管说明](self-host.md#终端二用-docker-构建)确认部署方式。用 `scripts/try-image.sh` 启动的预构建镜像请看[镜像备份与恢复](image-recovery.md)及[固定标签升级与回退](image-upgrade.md)。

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
  local key db_binding has_content query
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
  has_content=$(docker exec "$origin_db" psql -XAtw -U atoms -d atoms -v ON_ERROR_STOP=1 \
    -c "SELECT to_regclass('public.content_requests') IS NOT NULL" </dev/null)
  query="SELECT count(*) FROM public.jobs WHERE status='running'"
  case "$has_content" in
    t) query="SELECT ($query) + (SELECT count(*) FROM public.content_requests
         WHERE status='running' AND created_at > floor(extract(epoch FROM statement_timestamp()) * 1000)::bigint - 75000)" ;;
    f) ;;
    *) return 1 ;;
  esac
  active=$(docker exec "$origin_db" psql -XAtw -U atoms -d atoms -v ON_ERROR_STOP=1 \
    -c "$query" </dev/null)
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

旧 v5 库可能尚无内容表。每次检查重新探测，v6 迁移后即使回退到 v5 也要计入未满 75 秒的在途内容请求。检查失败或非零立即停止，另行核实 bridge 无活动。

### 备份原数据库

上面的标签只保留旧 Web。记录镜像 ID 和标签，另用加密工具保存原 `.local/pg-password`（原用户，0600）和配套配置。保留原浏览器的站点数据，不复制或展示 Cookie。数据库备份不含集群角色、口令文件和浏览器会话。

在原终端将 `BACKUP_ROOT` 设为仓库和构建上下文之外、本人所有的 0700 私有加密目录绝对路径，确认空间充足。维持停写，勿打印环境变量或开启 shell 跟踪。**下列括号块单独执行**，不要放在 `if`、`&&`、`||` 或 `!` 中。失败马上停止，勿使用残留文件。

```bash
(
  set -euo pipefail
  umask 077
  check_rollback
  [[ ${BACKUP_ROOT:?} = /* && -d $BACKUP_ROOT && ! -L $BACKUP_ROOT && -O $BACKUP_ROOT ]] || exit 1
  root=$(cd -P "$BACKUP_ROOT" && pwd -P)
  [[ $root != "$origin_dir" && $root != "$origin_dir/"* ]] || exit 1
  test "$(stat -c %a "$root")" = 700
  identity="SELECT current_user, current_database(), pg_get_userbyid(datdba),
    current_setting('server_version_num')::int/10000
    FROM pg_database WHERE datname=current_database()"
  test "$(docker exec "$origin_db" psql -XAtw -U atoms -d atoms -v ON_ERROR_STOP=1 -c "$identity" </dev/null)" = 'atoms|atoms|atoms|17'
  backup=$(mktemp -d "$root/atoms-backup.XXXXXXXX")
  docker exec -i "$origin_db" psql -XAtqw -U atoms -d atoms -v ON_ERROR_STOP=1 > "$backup/counts.txt" <<'SQL'
SELECT (SELECT count(*) FROM public.projects), (SELECT count(*) FROM public.jobs),
       (SELECT count(*) FROM public.versions), (SELECT count(*) FROM public.app_data);
SELECT to_regclass('public.content_requests') IS NOT NULL AS has_content \gset
\if :has_content
SELECT count(*), count(*) FILTER (WHERE status='running') FROM public.content_requests;
\else
\echo content_requests absent
\endif
SQL
  test -s "$backup/counts.txt"
  docker exec "$origin_db" pg_dump -w -U atoms -d atoms -Fc </dev/null > "$backup/atoms.dump.part"
  test -s "$backup/atoms.dump.part"
  docker exec -i "$origin_db" pg_restore --list < "$backup/atoms.dump.part" >/dev/null
  check_rollback
  cd "$backup"
  mv atoms.dump.part atoms.dump
  sha256sum atoms.dump counts.txt > SHA256SUMS
  sha256sum -c SHA256SUMS
  cat counts.txt
  printf 'DUMP=%s/atoms.dump\n' "$backup"
)
```

将整个新目录转存到独立加密存储，保留权限，核验摘要并单独保管可信副本。完整归档包含业务记录和项目源码，不要上传、提交或只导出 `public`。第一行依次为 `projects`、`jobs`、`versions`、`app_data` 的行数，应用数据按项目计行。第二行是 `content_requests` 总数和运行中数量，旧库缺表时标明 absent。目录可读和摘要一致不能证明恢复成功。

## 第二步，另开干净的 Bash 演练还原

仅在专用验收环境用合成数据。另开干净终端，确认 Docker 指向本机，以下命令只保留 HOME 和可信 PATH。不要加载旧环境文件或复用旧目录。先单独启动新 Bash：

```bash
env -i HOME="$HOME" PATH="$PATH" bash --noprofile --norc
```

在新 Bash 中用 `export` 设置 ARCHIVE（按[验收封包](release.md)核验过的源码 tar.gz 绝对路径）、DUMP（第一步输出的 `atoms.dump` 绝对路径，同目录保留 `counts.txt` 和 `SHA256SUMS`）、COMPOSE_PROJECT_NAME（全新 `rehearsal-` 加小写字母或数字）、PORT 和 PG_LOCAL_PORT（两个独占的非默认空闲端口）。确认与原实例及其他实例均不冲突，禁止并发创建资源。只恢复可信归档，先与另存的可信摘要核对。整段执行，失败即停止，重新演练须另开终端、换名并重新解包。

```bash
set -euo pipefail
umask 077
export LC_ALL=C
[[ ${ARCHIVE:?} = /* && -f $ARCHIVE && -s $ARCHIVE && ${DUMP:?} = /*/atoms.dump ]] || exit 1
backup=${DUMP%/*}
verify_backup() {
  local file
  [[ -d $backup && ! -L $backup && -O $backup ]] || exit 1
  test "$(cd -P "$backup" && pwd -P)" = "$backup"
  test "$(stat -c %a "$backup")" = 700
  for file in "$DUMP" "$backup/counts.txt" "$backup/SHA256SUMS"; do
    [[ -f $file && ! -L $file && -O $file && -s $file ]] || exit 1
    test "$(stat -c '%a:%h' "$file")" = 600:1
  done
  (cd "$backup" && sha256sum atoms.dump counts.txt | cmp - SHA256SUMS) || exit 1
}
verify_backup
project=${COMPOSE_PROJECT_NAME:?}
[[ $project =~ ^rehearsal-[a-z0-9]+$ ]] || exit 1
for key in COMPOSE_PROJECT_NAME PORT PG_LOCAL_PORT; do
  value=$(printenv "$key" </dev/null)
  test "$value" = "${!key}"
done
for port in "$PORT" "$PG_LOCAL_PORT"; do
  [[ $port =~ ^[1-9][0-9]{3,4}$ ]] || exit 1
  (( port >= 1024 && port <= 65535 && port != 5173 && port != 55432 )) || exit 1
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
    [[ -z ${!key+x} ]] || exit 1
  done
  for path in .git .local .env .env.*; do
    if [[ $path == .env.example && -f $path && ! -L $path ]]; then continue; fi
    [[ ! -e $path && ! -L $path ]] || exit 1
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
  [[ ! $names =~ (^|[[:space:]])$project([-_.[:space:]]|$) ]] || exit 1
done
pnpm workspace:up </dev/null
rehearsal_compose() { docker compose -p "$COMPOSE_PROJECT_NAME" -f compose.yaml "$@"; }
verify_backup
rehearsal_compose exec -T db pg_restore -l < "$DUMP" >/dev/null
rehearsal_compose exec -T db createdb -w -U atoms -T template0 rehearsal </dev/null
empty_db="SELECT current_user, current_database(), pg_get_userbyid(datdba),
  current_setting('server_version_num')::int/10000,
  (SELECT count(*) FROM pg_tables WHERE schemaname !~ '^pg_' AND schemaname <> 'information_schema')
  FROM pg_database WHERE datname=current_database()"
test "$(rehearsal_compose exec -T db psql -XAtw -U atoms -d rehearsal -v ON_ERROR_STOP=1 -c "$empty_db" </dev/null)" = 'atoms|rehearsal|atoms|17|0'
rehearsal_compose exec -T db pg_restore -U atoms -d rehearsal \
  --no-privileges --no-owner --exit-on-error --single-transaction < "$DUMP"
rehearsal_compose exec -T db psql -XAtqw -U atoms -d rehearsal -v ON_ERROR_STOP=1 > .local/restored-counts.txt <<'SQL'
SELECT (SELECT count(*) FROM public.projects), (SELECT count(*) FROM public.jobs),
       (SELECT count(*) FROM public.versions), (SELECT count(*) FROM public.app_data);
SELECT to_regclass('public.content_requests') IS NOT NULL AS has_content \gset
\if :has_content
SELECT count(*), count(*) FILTER (WHERE status='running') FROM public.content_requests;
\else
\echo content_requests absent
\endif
SQL
cmp "$backup/counts.txt" .local/restored-counts.txt
cat .local/restored-counts.txt
```

核对四表、内容表存在性及计数。有差异立即停止。确认一致后在同一演练终端执行下一段。旧库首次迁移后新增的内容表应为空。

```bash
printf '%s\n' 'services:' '  web:' '    environment:' '      PGDATABASE: rehearsal' \
  > .local/rehearsal.yaml
rehearsal_compose -f .local/rehearsal.yaml up -d --no-deps --no-build --wait web </dev/null
node scripts/doctor.ts --basic </dev/null
```

迁移后复核上述计数，检查内容请求是否按预期超时或清理，并用相同主机名、原浏览器配置打开隔离端口，在项目列表确认原记录、当前版、历史和实际交互。数据恢复不会找回丢失的浏览器 Cookie。若导入出现已有对象等冲突，应停止并新建空演练库排查。禁止将备份覆盖到运行中的原库。

## 第三步，回到第一步的原 Bash 发布

第一步成功后原终端已用 `set +eu` 关闭严格模式。第三、四步的每个括号块都要作为独立命令执行。禁止裸调核验函数，禁止用 `if`、`&&`、`||` 或 `!` 包裹整个函数调用或括号块，否则 Bash 可能忽略内部失败。

演练通过后关闭演练终端，回原终端先核对停写状态：

```bash
(
  set -eu
  check_rollback
)
```

核对通过后，按[检查和重启](self-host.md#检查和重启)在启动旧 bridge 的终端用 Ctrl+C 停止它，保留数据库。在原目录更新配套源码与锁定依赖，按[终端一](self-host.md#ai-bridge)用原身份启动对应 bridge。在另一终端用 `node scripts/doctor.ts --bridge-only` 检查就绪与协议。回原终端升级 Web。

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

先在隔离还原库确认旧版本兼容当前表结构和数据。演练协议 7 → 6 → 7 时每次切换均暂停入口、重查在途数量并成对替换 Web 和 bridge。保留新增表和列，检查协议 6 能读取旧版 blueprint、协议 7 恢复后内容权限和去重记录符合预期。若不兼容，保持停写，保留原库等待人工决策。确认无独立请求后，在第一步原终端执行下段，检查通过才停 Web。

```bash
(
  set -eu
  check_rollback
  instance_compose stop web </dev/null
)
```

成功后[停止本实例 bridge](self-host.md#检查和重启)，在原目录以原用户恢复配套源码和锁定依赖，[启动旧 bridge](self-host.md#ai-bridge)。保持原数据库运行。仍在原终端执行下段，重新核对后仅替换 Web，数据库不会还原。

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
