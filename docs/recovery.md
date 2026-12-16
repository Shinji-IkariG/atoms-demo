# 回滚与恢复核对单

## 发布前

1. 先核对当前 Git 提交或源码校验和、运行目录、Compose 项目名、端口和用户 UID/GID。数据库、服务器和操作者都须属于目标实例。在同一终端明确导出项目名。下文以本机真实生成模式为例。
2. 暂停新提交，等待已有任务归零。检查原 Web 镜像、宿主 bridge 版本及依赖均可以恢复。先备份，再在另一实例验证还原。生产资料不能进源码包。
3. 在独立工作树运行全量测试，构建镜像并检查增量迁移。保存本次部署前的实际镜像，不把 latest 当作回滚依据。

```bash
set -eu
: "${COMPOSE_PROJECT_NAME:?请先在当前终端指定目标项目}"
instance_compose() {
  docker compose -p "$COMPOSE_PROJECT_NAME" -f compose.yaml -f compose.local.yaml "$@"
}
instance_compose ps
active=$(instance_compose exec -T db psql -XAtw -U atoms -d atoms \
  -c "SELECT count(*) FROM public.jobs WHERE status='running'")
test "$active" = 0
running_web=$(instance_compose ps -q web)
test -n "$running_web"
previous=$(docker inspect -f '{{.Image}}' "$running_web")
backup_image="$COMPOSE_PROJECT_NAME-web:before-$(date -u +%Y%m%d%H%M%S)"
docker image tag "$previous" "$backup_image"
printf '%s %s\n' "$previous" "$backup_image"
```

记下完整镜像 ID 和新标签。此次演练的应用表兼容旧版本读取，若后续迁移改变字段含义或删除字段，先在还原库单独验证兼容性。原地数据库降级可能造成新数据丢失。

## 先在独立实例还原

使用空目录和另一套 Compose 项目、端口、密码、容器和命名卷。推荐在可信私有机器上使用合成数据演练，不把备份传入镜像构建上下文。启动基础模式并保持数据库只在私网。以下命令必须在新的隔离目录运行。DUMP 指向已验证的私有备份文件。原实例继续服务，不替换任何已有数据库。

```bash
set -eu
umask 077
: "${DUMP:?备份文件的绝对路径}"
: "${COMPOSE_PROJECT_NAME:?新建的隔离项目名}"
: "${PORT:?单独的环回端口}"
test "$COMPOSE_PROJECT_NAME" != atoms-demo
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

## 发布或退回

在完整的隔离演练通过后，重新确认无任务、无新写入。升级按 README 的受保护入口执行，重启对应版本的宿主 bridge。使用 `node scripts/doctor.ts --compose` 核对容器、模式和协议。另行以真实请求验证模型。遇到错误先停止变更，保留现场，检查原 Web 的运行情况。

如需退回，确保数据结构兼容，先停 Web，再停止本实例对应的 bridge。按原目录和相同运行用户恢复配套源码及锁定依赖，重新启动旧 bridge。核对标签仍对应记录的镜像 ID。以下命令仅替换 Web，不重建数据库。

```bash
: "${previous:?原 Web 镜像 ID}"
: "${backup_image:?原 Web 的本地标签}"
test "$(docker image inspect -f '{{.Id}}' "$backup_image")" = "$previous"
printf '%s\n' 'services:' '  web:' "    image: $backup_image" > .local/rollback.yaml
instance_compose -f .local/rollback.yaml up -d --no-build --no-deps --pull never --wait web
curl -fsS "http://127.0.0.1:${PORT:-5173}/api/health"
```

复查镜像 ID、Web、bridge 和原浏览器中保存的数据。旧版本可能没有 doctor 命令，改用该版本的协议和手动查询。程序回退与数据还原分开处理。若版本不兼容，停写并在独立还原库核对缺口，保留原库等待人工决策。
