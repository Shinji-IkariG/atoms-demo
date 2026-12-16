# 预构建镜像的备份与恢复演练

[English](image-recovery.en.md) · [镜像安装](self-host.md#image-install)

**只做备份，完成第 1–2 节。验证能否恢复，完成第 1–6 节。** 演练期间保持原服务运行，暂停写入。恢复目标是独立的新卷。更换应用镜像请另看[升级与回退操作卡](image-upgrade.md)。

适用于用 `scripts/try-image.sh` 创建的本机项目 `atoms-demo-image`。启动器默认打开 `http://127.0.0.1:15173`。直接运行 `compose.image.yaml` 时，Web 宿主端口默认 5173，容器端口始终为 5173。源码安装使用另一份 `compose.yaml` 和卷。本指南依赖启动器的目录标签，手工部署或源码安装遇到归属不符请停下。

**备份前选好核对样本。** 在独立测试实例中，可用「陶杯验收簿」保存两条记录，手动修改样式并保存 v2，等检查完成。真实实例只选已有项目，记下版本、记录、样式和检查结果。不要写入测试数据或重新生成应用。

**先保护访问权。** 保留原浏览器配置、站点数据和匿名会话 Cookie `atoms_workspace`。别清除、复制或展示 Cookie。数据库只保留会话标识的摘要，恢复数据库无法找回已丢失或过期的浏览器会话。另用加密备份工具保存原 `.local/pg-password`，保留所有者和 0600 权限。原卷缺少口令文件时从安全备份找回，切勿重新生成。

演练只向独立新卷写入。原服务保持运行，暂停提交，等待所有写入完成。使用原普通用户，在原安装目录打开专用 Bash。使用本机 Docker、支持 `up --wait` 的 Compose v2、OpenSSL 和 curl。确认 HOME 位于仓库外的私有加密存储，空间足够容纳完整归档和恢复目录。禁止开启 shell 调试或打印环境变量。按顺序逐块执行，任何失败或不符预期都立即停止，期间不要切换 Docker 上下文、更新镜像或操作别的项目。

**先打开演练终端。** 在原目录的 Bash 或 zsh 中单独运行下一行，等提示符变成 `atoms-image>`。子进程已关闭行编辑，先改好端口或标签再粘贴。每次只粘贴一整块，等同一提示符再次出现。若出现 `Skipped.`，请先核对步骤和提示符。检查失败只结束这个子进程，原终端仍保留。提示符消失时停止并核对原因，误贴到原终端的整段命令会跳过。完成后只在演练提示符下按 Ctrl+D 退出。

```bash
ATOMS_IMAGE_PARENT=$$ ATOMS_IMAGE_STEP=0 HISTFILE=/dev/null PS1='atoms-image> ' bash --noprofile --norc --noediting +H -i || printf '%s\n' 'Image session stopped.' >&2
```

## 1. 确认原实例

核对原始端口、镜像 ID、目录及数据库卷的唯一挂载者。记录原提交、标签和镜像 ID，保留两份镜像。

```bash
if [[ ${ATOMS_IMAGE_PARENT:-} == "$PPID" && ${ATOMS_IMAGE_STEP:-} == 0 ]]; then
set -euo pipefail
umask 077
cd -P .
test "$EUID" -ne 0
test -x scripts/try-image.sh
test -f compose.image.yaml
for key in "${!COMPOSE_@}"; do unset "$key"; done
unset DOCKER_DEFAULT_PLATFORM
export COMPOSE_DISABLE_ENV_FILE=1
endpoint=$(docker context inspect --format '{{(index .Endpoints "docker").Host}}')
[[ $endpoint == unix://* && ${DOCKER_HOST:-unix://} == unix://* ]] || exit 1
source_project=atoms-demo-image
source_dir=$PWD
check_file() {
  local f=$1 mode
  [[ -f $f && ! -L $f && -O $f && -s $f ]] || return 1
  mode=$(stat -c '%a:%h' "$f" 2>/dev/null || stat -f '%Lp:%l' "$f")
  test "$mode" = 600:1
}
check_file .local/pg-password
service_id() {
  local p=$1 dir=$2 service=$3 id
  id=$(docker ps -aq --no-trunc --filter "label=com.docker.compose.project=$p" \
    --filter "label=com.docker.compose.service=$service") || return 1
  [[ $id =~ ^[0-9a-f]{64}$ ]] || return 1
  test "$(docker inspect -f '{{index .Config.Labels "com.docker.compose.project.working_dir"}}' "$id")" = "$dir" || return 1
  test "$(docker inspect -f '{{index .Config.Labels "io.atoms-demo.try-root"}}' "$id")" = "$dir" || return 1
  test "$(docker inspect -f '{{.State.Health.Status}}' "$id")" = healthy || return 1
  printf '%s\n' "$id"
}
check_volume() {
  local p=$1 dir=$2 db=$3 vol=${1}_image_db_data
  test "$(docker volume inspect -f '{{index .Labels "com.docker.compose.project"}}' "$vol")" = "$p"
  test "$(docker volume inspect -f '{{index .Labels "com.docker.compose.volume"}}' "$vol")" = image_db_data
  test "$(docker volume inspect -f '{{index .Labels "io.atoms-demo.try-root"}}' "$vol")" = "$dir"
  test "$(docker inspect -f '{{range .Mounts}}{{if eq .Destination "/var/lib/postgresql/data"}}{{.Name}}{{end}}{{end}}' "$db")" = "$vol"
  test "$(docker ps -aq --no-trunc --filter "volume=$vol")" = "$db"
}
src_db=$(service_id "$source_project" "$source_dir" db)
src_web=$(service_id "$source_project" "$source_dir" web)
check_volume "$source_project" "$source_dir" "$src_db"
web_ref=$(docker inspect -f '{{.Config.Image}}' "$src_web")
[[ $web_ref =~ ^ikarishinji/atoms-demo:(latest|sha-[0-9a-f]{12})$ ]] || exit 1
web_id=$(docker inspect -f '{{.Image}}' "$src_web")
db_id=$(docker inspect -f '{{.Image}}' "$src_db")
docker port "$src_web" 5173/tcp
printf 'Web %s %s\nDB %s\n' "$web_ref" "$web_id" "$db_id"
ATOMS_IMAGE_STEP=1
else
  printf '%s\n' 'Skipped. Check the atoms-image prompt and step order.' >&2
fi
```

## 2. 只读备份

通过容器内本地套接字核对当前角色、库名、库所有者和 PostgreSQL 主版本。输出依次为项目、版本、任务、应用数据行、内容请求和已有检查报告的版本数。`app_data` 按项目保存，一行可以包含多条业务记录。

```bash
if [[ ${ATOMS_IMAGE_PARENT:-} == "$PPID" && ${ATOMS_IMAGE_STEP:-} == 1 ]]; then
sql() {
  docker exec "$1" psql -X -Aqt -w -U atoms -d atoms -v ON_ERROR_STOP=1 -c "$2"
}
identity="SELECT current_user, current_database(), pg_get_userbyid(datdba),
 current_setting('server_version_num')::int/10000
 FROM pg_database WHERE datname=current_database();"
counts='SELECT (SELECT count(*) FROM public.projects),
 (SELECT count(*) FROM public.versions), (SELECT count(*) FROM public.jobs),
 (SELECT count(*) FROM public.app_data), (SELECT count(*) FROM public.content_requests),
 (SELECT count(*) FROM public.versions WHERE verification IS NOT NULL);'
test "$(sql "$src_db" "$identity")" = 'atoms|atoms|atoms|17'
backup=$(mktemp -d "$HOME/atoms-backup.XXXXXXXX")
printf 'Backup %s\n' "$backup"
sql "$src_db" "$counts" > "$backup/counts.txt"
cat "$backup/counts.txt"
docker exec "$src_db" pg_dump -w -U atoms -d atoms -Fc > "$backup/atoms.dump.part"
test -s "$backup/atoms.dump.part"
docker exec -i "$src_db" pg_restore --list < "$backup/atoms.dump.part" > /dev/null
mv "$backup/atoms.dump.part" "$backup/atoms.dump"
openssl dgst -sha256 -binary < "$backup/atoms.dump" > "$backup/atoms.sha256"
ATOMS_IMAGE_STEP=2
else
  printf '%s\n' 'Skipped. Check the atoms-image prompt and step order.' >&2
fi
```

将整个备份目录转存到独立加密存储并核验副本。归档包含项目内容和业务数据，请勿上传或提交。它不含集群角色、口令文件、浏览器 Cookie 或镜像。能列出目录和核对摘要只证明归档可读取且字节一致。恢复时只信任自己确认来源的备份。

## 3. 仅启动独立的空数据库

下方 25174 是演练专用端口。先确认空闲，换端口时避开原服务。演练使用新的随机项目、独立目录、独立卷和新口令。若原标签已指向不同镜像，请先在隔离环境找回匹配版本，勿改动现有实例。不要在演练目录使用固定项目名的启动器。

```bash
if [[ ${ATOMS_IMAGE_PARENT:-} == "$PPID" && ${ATOMS_IMAGE_STEP:-} == 2 ]]; then
export PORT=25174
export ATOMS_IMAGE_TAG="${web_ref##*:}"
ATOMS_UID=$(id -u)
ATOMS_GID=$(id -g)
export ATOMS_UID ATOMS_GID
test "$(docker image inspect -f '{{.Id}}' "$web_ref")" = "$web_id"
test "$(docker image inspect -f '{{.Id}}' postgres:17-alpine)" = "$db_id"
nonce=$(openssl rand -hex 8)
[[ $nonce =~ ^[a-f0-9]{16}$ ]] || exit 1
trial=atoms-restore-$nonce
test "$trial" != "$source_project"
work=$(mktemp -d "$HOME/atoms-restore.XXXXXXXX")
work=$(cd -P "$work" && pwd -P)
printf 'Rehearsal %s %s\n' "$trial" "$work"
filter=label=com.docker.compose.project=$trial
empty() {
  local found
  found=$("$@") || return 1
  test -z "$found"
}
empty docker ps -aq --filter "$filter"
empty docker ps -aq --filter "name=^/$trial[-_](web|db)[-_]1$"
empty docker volume ls -q --filter "$filter"
empty docker volume ls -q --filter "name=^${trial}_image_db_data$"
empty docker network ls -q --filter "$filter"
empty docker network ls -q --filter "name=^${trial}_private$"
mkdir "$work/.local"
openssl rand -hex 32 | tr -d '\n' > "$work/.local/pg-password"
check_file "$work/.local/pg-password"
cp compose.image.yaml "$work/"
export TRIAL_ROOT="$work"
cat > "$work/owner.yaml" <<'YAML'
volumes:
  image_db_data:
    labels: &owner
      io.atoms-demo.try-root: "${TRIAL_ROOT:?}"
networks:
  private:
    labels: *owner
services:
  db:
    labels: *owner
  web:
    labels: *owner
YAML
rehearse() {
  docker compose --project-directory "$work" --env-file /dev/null -p "$trial" \
    -f "$work/compose.image.yaml" -f "$work/owner.yaml" "$@"
}
start() {
  rehearse up -d --no-build --pull never --wait --wait-timeout 100 "$@"
}
start db
dst_db=$(service_id "$trial" "$work" db)
test "$src_db" != "$dst_db"
test "$(docker inspect -f '{{.Image}}' "$dst_db")" = "$db_id"
check_volume "$trial" "$work" "$dst_db"
test "$(docker ps -aq --no-trunc --filter "$filter")" = "$dst_db"
ready() {
  docker exec "$dst_db" sh -c 'test "$(cat /proc/1/comm)" = postgres && pg_isready -q -U atoms -d atoms'
}
for i in {1..60}; do if ready; then break; fi; sleep 1; done
ready
test "$(sql "$dst_db" "$identity")" = 'atoms|atoms|atoms|17'
empty_sql="SELECT count(*) FROM pg_tables WHERE schemaname !~ '^pg_' AND schemaname <> 'information_schema';"
test "$(sql "$dst_db" "$empty_sql")" = 0
ATOMS_IMAGE_STEP=3
else
  printf '%s\n' 'Skipped. Check the atoms-image prompt and step order.' >&2
fi
```

## 4. 导入并比对

继续在同一 Bash 执行。要验证异地副本，可将 `backup` 设为已核验的完整副本目录。这里恢复整个应用数据库，使用默认单角色安装的 `atoms` 身份。Web 会在启动时创建表，必须等导入和比对完成。失败时保留现场，下一次从独立新卷重新开始。

```bash
if [[ ${ATOMS_IMAGE_PARENT:-} == "$PPID" && ${ATOMS_IMAGE_STEP:-} == 3 ]]; then
openssl dgst -sha256 -binary < "$backup/atoms.dump" | cmp - "$backup/atoms.sha256"
test "$dst_db" = "$(service_id "$trial" "$work" db)"
check_volume "$trial" "$work" "$dst_db"
test "$trial" != "$source_project"
test "$dst_db" != "$src_db"
test "$(docker ps -aq --no-trunc --filter "$filter")" = "$dst_db"
test "$(sql "$dst_db" "$empty_sql")" = 0
docker exec -i "$dst_db" pg_restore -w -U atoms -d atoms --exit-on-error \
  --single-transaction --no-owner --no-privileges < "$backup/atoms.dump"
sql "$dst_db" "$counts" > "$work/restored.txt"
diff -u "$backup/counts.txt" "$work/restored.txt"
cat "$work/restored.txt"
ATOMS_IMAGE_STEP=4
else
  printf '%s\n' 'Skipped. Check the atoms-image prompt and step order.' >&2
fi
```

## 5. 打开恢复后的项目

启动相同镜像，核对端口、数据库卷、健康和计数。

```bash
if [[ ${ATOMS_IMAGE_PARENT:-} == "$PPID" && ${ATOMS_IMAGE_STEP:-} == 4 ]]; then
check_stack() {
  local db web
  db=$(service_id "$trial" "$work" db)
  web=$(service_id "$trial" "$work" web)
  check_volume "$trial" "$work" "$db"
  test "$(docker inspect -f '{{.Image}}' "$db")" = "$db_id"
  test "$(docker inspect -f '{{.Image}}' "$web")" = "$web_id"
  test "$(docker port "$web" 5173/tcp)" = "127.0.0.1:$PORT"
  empty docker port "$db"
  sql "$db" "$counts" > "$work/online.txt"
  diff -u "$backup/counts.txt" "$work/online.txt"
  curl --noproxy '*' -fsS "http://127.0.0.1:$PORT/api/health"
}
start web
test "$dst_db" = "$(service_id "$trial" "$work" db)"
dst_web=$(service_id "$trial" "$work" web)
check_stack
ATOMS_IMAGE_STEP=5
else
  printf '%s\n' 'Skipped. Check the atoms-image prompt and step order.' >&2
fi
```

健康结果应含 `status=ok`、`provider=disabled`、`generation=false` 和 `trials=true`。用原浏览器配置和原主机名访问演练端口，例如 `http://127.0.0.1:25174`。同一主机的 Cookie 可能跨端口共享，只访问自己核实过的恢复实例。不要把 `localhost` 与 `127.0.0.1` 互换。

从项目库打开备份前选定的项目，核对当前版本、记录、样式和已有检查报告。刷新后复核。项目不可见时先核对浏览器会话、地址和版本，避免把空项目库当作导入失败。

## 6. 重建演练容器并复核

仅对上面刚建的演练项目执行。保持原环境可用，不切换流量。

```bash
if [[ ${ATOMS_IMAGE_PARENT:-} == "$PPID" && ${ATOMS_IMAGE_STEP:-} == 5 ]]; then
check_stack
test "$dst_db" = "$(service_id "$trial" "$work" db)"
test "$dst_web" = "$(service_id "$trial" "$work" web)"
start --force-recreate db web
check_stack
new_db=$(service_id "$trial" "$work" db)
new_web=$(service_id "$trial" "$work" web)
test "$dst_db" != "$new_db"
test "$dst_web" != "$new_web"
ATOMS_IMAGE_STEP=6
else
  printf '%s\n' 'Skipped. Check the atoms-image prompt and step order.' >&2
fi
```

再次从项目库打开并刷新，核对相同记录、版本、样式和检查报告。行数相同不能保证每条数据、权限和应用逻辑均正确。确认演练完成后，可在同一 Bash 核对 `trial` 和 `work`，执行 `rehearse stop` 暂停演练，保留独立目录、口令和卷。正式迁移须另行计划停写、最终备份、会话验证和回退。

日常管理原项目时，用原目录、原 PORT 和 ATOMS_IMAGE_TAG 执行 `./scripts/try-image.sh start`。`stop` 暂停两项服务，`down` 移除容器和网络但保留卷。先备份再停止。切勿向原库执行恢复、删除原卷、执行 `down -v` 或清理卷。
