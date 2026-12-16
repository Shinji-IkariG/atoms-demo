# 固定标签镜像升级与回退

[English](image-upgrade.en.md) · [启动说明](try-image.md)

适用于 `scripts/try-image.sh` 管理的本机实例，例如从 `sha-b352bd391a84` 切换到另一个已发布的固定标签。**只更换 Web 镜像，仍用原 PostgreSQL 17 卷。** `down` 会移除容器和网络。禁止加 `-v`、删卷、覆盖密码或把备份导回原库。

## 1. 停写并核对版本

- 先按[备份与恢复指南](image-recovery.md)在独立新卷验证还原。另用隔离副本验证这对镜像能按旧版、目标版、旧版的顺序读写数据。仅同版重建成功无法证明跨版兼容。跨库迁移、PostgreSQL 主版本变更或数据格式不兼容时，保留原库，在副本中另行迁移。
- 保留原 Web 和数据库镜像，提前拉取已核准的目标标签。停止新写入，等在途保存结束。用原普通用户在原目录打开专用 Bash，重新执行备份指南**第 1–2 节**，保存最终备份和原密码。停在第 2 节，保留 `atoms-image>` 提示符、原浏览器会话和 Docker 上下文。逐段执行，失败即停。
- 用目标标签替换下方占位符。原标签为 `latest` 时请先确认实际运行版本和回退方案，此卡仅接受两个固定标签。核对打印的两个镜像 ID 和仓库摘要与发布记录一致后再继续。

```bash
if [[ ${ATOMS_IMAGE_PARENT:-} == "$PPID" && ${ATOMS_IMAGE_STEP:-} == 2 ]]; then
set -euo pipefail
NEW_TAG=sha-xxxxxxxxxxxx
OLD_TAG=${web_ref##*:}
[[ $OLD_TAG =~ ^sha-[0-9a-f]{12}$ && $NEW_TAG =~ ^sha-[0-9a-f]{12}$ && $OLD_TAG != "$NEW_TAG" ]] || exit 1
repo=ikarishinji/atoms-demo
binding=$(docker port "$src_web" 5173/tcp)
[[ $binding =~ ^127\.0\.0\.1:[0-9]{4,5}$ ]] || exit 1
export PORT=${binding##*:}
vol=${source_project}_image_db_data
born=$(docker volume inspect -f '{{.CreatedAt}}' "$vol")
new_id=$(docker image inspect -f '{{.Id}}' "$repo:$NEW_TAG")
[[ -n $born && -n $new_id && $new_id != "$web_id" ]] || exit 1
docker image inspect -f '{{.Id}} {{json .RepoDigests}}' "$web_ref" "$repo:$NEW_TAG"
ATOMS_IMAGE_STEP=pinned
else
  printf '%s\n' 'Skipped. Check the atoms-image prompt and step order.' >&2
fi
```

## 2. 更换镜像，暂不开放写入

```bash
if [[ ${ATOMS_IMAGE_PARENT:-} == "$PPID" && ${ATOMS_IMAGE_STEP:-} == pinned ]]; then
switch_web() {
  local from=$1 current=$2 to=$3 expected=$4 web db
  test "$PWD" = "$source_dir"
  web=$(service_id "$source_project" "$source_dir" web)
  db=$(service_id "$source_project" "$source_dir" db)
  check_volume "$source_project" "$source_dir" "$db"
  test "$(docker inspect -f '{{.Image}}' "$web")" = "$current"
  test "$(docker inspect -f '{{.Image}}' "$db")" = "$db_id"
  test "$(docker port "$web" 5173/tcp)" = "$binding"
  test "$(sql "$db" "$counts")" = "$(cat "$backup/counts.txt")"
  test "$(docker image inspect -f '{{.Id}}' "$repo:$from")" = "$current"
  test "$(docker image inspect -f '{{.Id}}' "$repo:$to")" = "$expected"
  test "$(docker image inspect -f '{{.Id}}' postgres:17-alpine)" = "$db_id"
  ATOMS_IMAGE_TAG="$from" ./scripts/try-image.sh down
  test "$(docker volume inspect -f '{{.CreatedAt}}' "$vol")" = "$born"
  ATOMS_IMAGE_TAG="$to" ./scripts/try-image.sh start
  web=$(service_id "$source_project" "$source_dir" web)
  db=$(service_id "$source_project" "$source_dir" db)
  check_volume "$source_project" "$source_dir" "$db"
  test "$(docker inspect -f '{{.Image}}' "$web")" = "$expected"
  test "$(docker inspect -f '{{.Image}}' "$db")" = "$db_id"
  test "$(docker port "$web" 5173/tcp)" = "$binding"
  test "$(sql "$db" "$counts")" = "$(cat "$backup/counts.txt")"
  curl --noproxy '*' -fsS "http://127.0.0.1:$PORT/api/health"
}
switch_web "$OLD_TAG" "$web_id" "$NEW_TAG" "$new_id"
ATOMS_IMAGE_STEP=updated
else
  printf '%s\n' 'Skipped. Check the atoms-image prompt and step order.' >&2
fi
```

健康结果应含 `status=ok`、`provider=disabled`、`generation=false` 和 `trials=true`。用原浏览器和原地址打开同一项目，核对当前版本、记录、样式与检查报告，刷新再核对。确认无误后记录今后使用的端口和新标签，恢复写入。

## 3. 可选回退

仅在**仍停写、两项服务健康、原版已验证可读写当前数据**时，在同一 Bash 执行。随后重复第 2 节的页面核对，后续使用旧标签。

```bash
if [[ ${ATOMS_IMAGE_PARENT:-} == "$PPID" && ${ATOMS_IMAGE_STEP:-} == updated ]]; then
switch_web "$NEW_TAG" "$new_id" "$OLD_TAG" "$web_id"
ATOMS_IMAGE_STEP=rolled-back
else
  printf '%s\n' 'Skipped. Check the atoms-image prompt and step order.' >&2
fi
```

镜像回退保留当前数据库状态。若启动或检查失败、原终端丢失、已有新写入或兼容性不明，保持停写并保留现场。先在独立副本核对当前数据和升级前备份，确定如何保留新增记录后再决定切换方案。
