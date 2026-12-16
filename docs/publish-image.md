# 由维护者从公开 main 发布镜像

适用于 `https://github.com/Shinji-IkariG/atoms-demo`，唯一目标是 `docker.io/ikarishinji/atoms-demo`。发布由维护者在自己的终端发起。GitHub 提交不会触发构建，脚本也不会帮你登录或上传 Docker 凭据。

## 第一步，发布提交标签

1. 在 Mac 或 Ubuntu 上使用 Git、Python 3、Bash 3.2+ 和当前版 Docker Buildx。确认 Docker Hub 的目标仓库公开、当前 Docker CLI 账户可写。GitHub Desktop 的登录与 Docker CLI 独立。
2. 在 GitHub Desktop 或 Git 中确认工作区干净并已将 main 推到 GitHub。origin 的读取和推送地址都需指向上述仓库，支持标准 HTTPS 和 GitHub SSH。终端中进入仓库根目录。先按项目说明完成测试。
3. 检查 `docker context show` 和 `docker buildx inspect`。使用已配置、可信的本地构建器，确认支持 linux/amd64、linux/arm64、多架构推送和证明材料。Docker Desktop 可使用开启 containerd 镜像存储的构建器，Linux 可使用已配置模拟或原生节点的 docker-container 构建器。详见 [Docker 多平台构建](https://docs.docker.com/build/building/multi-platform/)。
4. 在同一终端逐条执行。先看检查结果，确定要公开发布后再执行第二条。

```bash
scripts/publish-image.sh
scripts/publish-image.sh --push
```

第一条通过公开 HTTPS 读取 GitHub 实时 main，核对 HEAD、工作区、发布文件扫描和 Buildx 版本。它不访问镜像仓库，也不验证推送权限或执行项目测试。

第二条把指定提交的 Git 归档作为唯一构建上下文。Buildx 的 [registry 导出器](https://docs.docker.com/build/exporters/image-registry/) 只推送 `sha-<提交前12位>`，请求最小来源证明和 SBOM。脚本从仓库回读索引原始字节，与构建输出的完整 SHA-256 比较。随后用 `scripts/check-image.py` 校验平台及证明引用，并核对索引与两份平台配置的来源、完整提交、版本和时间。该流程不校验证明签名或 SBOM 内容。

请记录完整提交号、标签、构建日志及索引摘要。只有命令成功退出并打印 `Verified candidate` 才完成这一步。`--push` 不读取或更新 `latest`。构建器给出的摘要即使已经打印，也可能尚未通过回读检查。

## 第二步，分别在原生机器验收

在原生 `linux/amd64` 和 `linux/arm64` Docker 环境中各执行一遍。两端都使用上一步记录的同一个索引摘要和对应提交。不要用模拟架构代替原生验证。每端使用全新检出目录、独立 Compose 项目、空数据库卷、可用的本机端口和匿名浏览器窗口。以下示例在仓库根目录的 Bash 终端逐条运行，任一步失败即停止。首次运行需 OpenSSL 和 Docker Compose v2。

```bash
digest='sha256:<上一步记录的64位小写十六进制索引摘要>'
head=$(git rev-parse HEAD)
export ATOMS_IMAGE_TAG="sha-${head:0:12}@$digest"
export PORT=15173
export ATOMS_UID="$(id -u)" ATOMS_GID="$(id -g)"
project="atoms-verify-$(openssl rand -hex 8)"
unset DOCKER_DEFAULT_PLATFORM
mkdir .local && (umask 077 && set -C && openssl rand -hex 32 > .local/pg-password)
verify_compose() { docker compose --env-file /dev/null -p "$project" -f compose.image.yaml "$@"; }
docker info --format '{{.OSType}}/{{.Architecture}}'
verify_compose up -d --pull always --no-build --wait
web=$(verify_compose ps -q web)
docker inspect --format '{{.Config.Image}} {{.State.Health.Status}}' "$web"
docker image inspect "$(docker inspect --format '{{.Image}}' "$web")" \
  --format '{{.Os}}/{{.Architecture}} {{index .Config.Labels "org.opencontainers.image.revision"}}'
curl --fail --noproxy '*' "http://127.0.0.1:$PORT/api/health"
```

1. 核对运行镜像引用包含记录的摘要，镜像架构匹配宿主（x86_64 对应 amd64，aarch64 对应 arm64），提交号等于完整 HEAD。Web 容器为 `healthy`，健康接口返回 `status=ok`、`provider=disabled`、`generation=false` 和 `trials=true`。
2. 在该端口打开首页，对照[免模型首页截图](images/manual-home.png)，核对「AI 生成未启用」提示和三款带数据的体验应用。点「空白副本（6）」，确认「从空白副本开始」列出六款应用，再选「发稿清单」。新增一条带平台标记的测试稿和日期。确认保存后刷新，核对标题和日期。保持匿名浏览器窗口打开，在原终端运行 `verify_compose restart web`。待健康恢复，再次打开该项目，核对记录仍在且无重复。勿输入真实业务资料。
3. 记录每端的架构、完整提交号、索引摘要、健康结果和重开结果。仅对本次临时项目执行 `verify_compose down`。该命令保留数据库卷，清理前核对归属。

## 第三步，由维护者显式晋级

两端都通过并复核记录后，维护者在原发布目录将 `digest` 设为上述完整索引摘要，执行以下命令。脚本不会判断人工验收是否完成。

```bash
scripts/publish-image.sh --push --promote-only "${digest:?请先设置已验证的索引摘要}"
```

此命令不会重新构建。它先记录当前 `latest`，再验证同一提交标签和摘要、平台配置及 GitHub main。更新前若 `latest` 已被其他发布者改成另一摘要，则停止。若目标已是同一摘要，则跳过写入。否则[按单个摘要复制原索引](https://docs.docker.com/reference/cli/docker/buildx/imagetools/create/) 到 `latest`。最后回读两个标签并核对它们的原始字节摘要都等于指定值。

## 失败后

- 候选回读或任一原生验收失败时，保持 `latest` 不变。核对构建日志，修复问题后用新提交重走流程。晋级中断时，先检查远端两份标签和 main，确认无并发发布且原验收仍然适用，方可用原摘要重试第三步。
- 已有 SHA 标签不会被脚本主动覆盖。若没有原始摘要，先核对构建日志和发布记录。不要直接把来源不明的标签摘要当作重试依据。main 已前进时，从最新已测试的提交开始。
- 同一份 Git 仓库有本地发布锁。异常中断后，仅在确认没有发布进程时检查 `$(git rev-parse --git-common-dir)/atoms-publish.lock`。GitHub 和 Docker Hub 之间没有跨系统事务，请安排单一发布者。可在 Hub 仅对 `^sha-[0-9a-f]{12}$` 设置[不可变标签](https://docs.docker.com/docker-hub/repos/manage/hub-images/immutable-tags/)，保留 latest 可更新。晋升后的检查失败时，远端可能已经改变，脚本不会自动回滚。

## 无网络演练

在项目根目录执行 `python3 -I tests/publish-image.py`。它在临时目录建立本地 Git 仓库，使用真实预检和索引检查器，模拟 GitHub 查询和 Docker CLI，不读取登录信息。覆盖分叉、未同步、缺失或被拒绝的标签、提交和配置错配、仅发布提交标签、竞态、晋级中断与重试。模拟测试不证明镜像可运行，两端原生验收仍须单独执行。
