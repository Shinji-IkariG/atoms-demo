# 在自己的 Linux 主机部署

[中文 README](../README.zh-CN.md#本地启动) · [English](self-host.en.md)

只想体验应用，可直接[用预构建镜像](#image-install)。从仓库构建时，先[准备环境](#准备环境)，再选[手动模式](#manual-workspace)或[连接 AI](#ai-bridge)。用普通用户在同一仓库根目录操作。工作区没有公网登录保护，请保持本机监听，远程访问可用 SSH 本地端口转发。

<a id="image-install"></a>

## 用预构建镜像体验

**Linux 和 macOS 通用**

准备 Git、Bash 3.2+、本机 Docker Desktop 或 Docker Engine，以及支持 `up --wait` 的 Compose v2。使用能访问本机 Docker 套接字的普通用户。首次拉取需要联网，宿主机无需安装 Node.js、pnpm 或配置模型凭据。

```bash
git clone https://github.com/Shinji-IkariG/atoms-demo.git &&
cd atoms-demo &&
./scripts/try-image.sh
```

已有仓库时，在原目录运行[启动脚本](../scripts/try-image.sh)即可。脚本通过 [compose.image.yaml](../compose.image.yaml) 启动 Web 和 PostgreSQL 17，只在本机环回地址开放 Web 端口。打开脚本显示的地址，默认为 [127.0.0.1:15173](http://127.0.0.1:15173/)。

镜像版使用手动模式。首页「体验应用」提供三款带示例数据的应用。想创建不含示例数据的项目，点「空白副本（6）」再选一款。首版镜像中的同一入口叫「全部示例」。[操作教程](creator-walkthrough.md#examples)

- 首次启动可指定空闲端口，例如 `PORT=25173 ./scripts/try-image.sh`。端口占用时按提示另选，脚本不会自动换端口。执行 `./scripts/try-image.sh stop` 暂停，重开时沿用原启动命令和参数。
- 若无法连接 Docker，先核对 `docker context ls`、`DOCKER_CONTEXT` 和 `DOCKER_HOST`。确认目标是本机 Unix 套接字后，用当前普通用户运行 `docker info`。
- 镜像实例的项目名固定为 `atoms-demo-image`。始终在原目录用脚本管理。若资源属于另一份克隆或旧的手工 Compose 部署，脚本会停止。保留数据库卷、原始 `.local/pg-password` 和用于找回项目的浏览器 Cookie。
- 改端口前先备份数据库及原密码。执行 `./scripts/try-image.sh down` 移除容器和网络、保留卷，再用新端口和原标签启动。[镜像说明](./dockerhub.md) · [启动排错](./try-image.md)

更换镜像或迁移前，先[备份数据库并在独立新卷中验证恢复](image-recovery.md)。只更换 Web 镜像时，按[升级与回退操作卡](image-upgrade.md)核对版本和原卷。

以下章节用于从源码部署独立的 Linux 实例，请使用另一份仓库目录和数据库。

## 准备环境

准备 Node.js 24.14 或更高版本、pnpm 10.34.10。使用 AI 时还需要安装支持 `codex exec --ephemeral --ignore-user-config` 的 [Codex CLI](https://developers.openai.com/codex/cli/)。安装完整依赖，宿主机的连接服务也会用到其中的 SDK。

```sh
pnpm install --frozen-lockfile
```

源码部署准备 PostgreSQL 17，容器部署准备 Docker 和 Compose v2。不同实例使用独立的数据库、卷、密码文件和套接字。

<a id="ai-bridge"></a>

## 终端一选择 AI 身份

以下命令二选一。启动后保持终端运行。两种方式都通过宿主机上的 Codex SDK 和 CLI 工作。连接服务监听 `.local/bridge/agent.sock`。使用同一普通用户运行连接服务和 Web，保持套接字目录私有（`0700`），套接字权限为 `0600`。密钥只留在宿主机。

**本机 Codex 登录**（`local`）支持拟定方案、构建、修改和内置示例。临时体验关闭应用内 AI。支持 AI 的项目在每次生成内容前都会请求确认。已登录可跳过第一行。

```sh
codex login
codex login status
BRIDGE_AUTH=local pnpm agent
```

**OpenAI API Key**（`service`）支持拟定方案、构建和修改，无需登录 ChatGPT。此模式不提供首页体验卡、空白副本入口或应用内 AI，即使设置 `ATOMS_TRIALS=1` 也不会开启。若成品需要根据新输入生成文字，请在构建前选择本机 Codex 登录，或把方案改为手动录入。

用密钥管理工具或仓库外的私有文件保存[自己的密钥](https://platform.openai.com/api-keys)，替换下面的文件路径。仅允许运行连接服务的用户读取。不要把密钥值写进命令行、Git、`.env` 或镜像。

```sh
export OPENAI_API_KEY_FILE=/run/secrets/openai_api_key
BRIDGE_AUTH=service pnpm agent
```

连接服务从启动它的终端读取配置，不自动加载仓库的 `.env`。若 `OPENAI_API_KEY_FILE` 指定了路径，启动时读取文件并去除首尾空白，覆盖继承的 `OPENAI_API_KEY`。文件不可读或内容为空会启动失败。仅未指定路径时才使用环境中的密钥。

API 用量[单独计费](https://developers.openai.com/api/docs/quickstart)，需要具备对应模型的访问权限。可以在连接服务进程设置 `CODEX_MODEL`。需求、方案和相关代码可能发送给模型服务。切换身份时，等在途任务结束，停止原连接服务，启动另一种服务，再用匹配的命令启动 Web。系统不会自动切换计费方式。

## 本机 PostgreSQL

仅用于源码部署。已有独立 PostgreSQL 17 数据库时，应用角色需要能在 public 模式下建表。请在**终端二**按实际情况填写连接信息。

宿主 Web 启动时会加载仓库的 `.env`。连接池优先使用非空的 `PGPASSWORD`，否则读取 `PG_PASSWORD_FILE` 指定的文件，默认路径为 `.local/pg-password`。使用文件前，确认 `.env` 没有设置 `PGPASSWORD`，再取消终端里继承的值。以下示例用于已有数据库。

```sh
unset PGPASSWORD
export PGHOST=127.0.0.1 PGPORT=5432 PGUSER=atoms PGDATABASE=atoms
export PG_PASSWORD_FILE=/run/secrets/atoms_db_password
```

**从零开始时**，跳过上面的环境变量设置。使用没有数据库和 Compose 实例的全新目录，确保 PostgreSQL 17 命令行工具在 PATH 中，当前 Linux 普通用户名不是 `atoms`，55432 端口空闲，终端没有继承其他实例的 PG 变量。以下命令只执行一次，用于[初始化本机数据库](https://www.postgresql.org/docs/17/app-initdb.html)并建立独立的应用角色。

```sh
pnpm setup:local
initdb -D .local/pgdata --auth-local=peer --auth-host=scram-sha-256
pg_ctl -D .local/pgdata -l .local/pg.log -o "-h 127.0.0.1 -p 55432 -k '$PWD/.local'" start
psql -X -v ON_ERROR_STOP=1 -h "$PWD/.local" -p 55432 -d postgres <<'SQL'
\set dbpass `cat .local/pg-password`
CREATE ROLE atoms LOGIN PASSWORD :'dbpass';
CREATE DATABASE atoms OWNER atoms;
SQL
```

此时应用可以直接使用默认连接参数。妥善保管 `.local/pgdata` 和配套的 `.local/pg-password`。单独更改文件不会更新数据库角色口令。轮换时应在维护窗口内暂停读写，同步更新角色口令和凭据文件，重启 Web 并检查连接。若原文件遗失，先从安全备份恢复。

## 终端二从源码构建

[准备好数据库](#本机-postgresql)后执行 `pnpm build`，再按下表选一条命令启动 Web，保持终端运行。应用启动时会自动建表。

| AI 身份 | 启动 Web |
| --- | --- |
| 本机 Codex 登录 | `GENERATION_MODE=local pnpm start` |
| OpenAI API Key | `GENERATION_MODE=service pnpm start` |

## 终端二用 Docker 构建

Web 容器通过只读挂载的套接字目录连接宿主机上的 AI 服务。接入 AI 时，Web 和数据库端口都只绑定到 127.0.0.1。手动模式只发布 Web 端口。请用有权运行 Docker 的普通用户，选择独立的项目名和空闲端口。

```sh
export COMPOSE_PROJECT_NAME=atoms-home
export ATOMS_UID="$(id -u)"
export ATOMS_GID="$(id -g)"
export PORT=5173 PG_LOCAL_PORT=55432
```

| AI 身份 | 构建并启动 Web 和 PostgreSQL |
| --- | --- |
| 本机 Codex 登录 | `pnpm local:up` |
| OpenAI API Key | `pnpm service:up` |

命令会先检查实例和端口，再为新卷准备密码、构建镜像并等待容器就绪。保留项目名、端口、数据库卷和配套的 `.local/pg-password`。这个流程会自动准备数据库，跳过上面的本机数据库初始化。

<a id="manual-workspace"></a>

## 不接入 AI

从仓库构建时仍需[安装依赖](#准备环境)，跳过 Codex CLI 和终端一的连接服务。以下两种方式任选一种。

- **Docker**。按[容器配置](#终端二用-docker-构建)导出环境变量，执行 `pnpm workspace:up`。默认配置会准备 PostgreSQL，并启用手动体验。
- **本机 PostgreSQL**。[准备数据库](#本机-postgresql)并执行 `pnpm build`，再运行 `GENERATION_MODE=disabled ATOMS_TRIALS=1 pnpm start`。单独使用 `GENERATION_MODE=disabled` 且未设置 `ATOMS_TRIALS` 时，仍可保存需求草稿，首页不展示示例。

执行 `node scripts/doctor.ts --basic` 检查基础服务。另用实际端口查看[健康状态](http://127.0.0.1:5173/api/health)。手动体验开启时应包含 `provider: "disabled"`、`generation: false` 和 `trials: true`。首页「存为草稿」仅保存需求。打开任一体验卡，点「需求与方案」查看原需求。要保留体验结果，先在应用中保存记录，再点「保存为项目」→「创建并打开」。[跟练编辑、保存和复核](creator-walkthrough.md#manual-edit)

## 检查和重启

从源码构建后，打开[工作区](http://127.0.0.1:5173/)并查看[健康状态](http://127.0.0.1:5173/api/health)。连接服务就绪时应显示 `generation: true`、`availability: "ready"`，且 `provider` 为本机登录的 `local` 或密钥模式的 `service`。也可以按下表检查。新终端需要恢复原项目名、端口等环境变量。检查命令不读取 `.env`，也不调用模型。

| 部署方式 | 本机登录 | API Key |
| --- | --- | --- |
| 源码 | `node scripts/doctor.ts` | `node scripts/doctor.ts --service` |
| Docker | `node scripts/doctor.ts --compose` | `node scripts/doctor.ts --compose --service` |

服务离线或模式不兼容时，核对身份、套接字和端口。检查通过只说明连接正常，无法确认模型权限和额度。可先保存草稿，准备使用额度时再点「先看方案」。

- 密钥模式下，若 `availability` 为 `login`，请检查 `OPENAI_API_KEY_FILE` 路径、读取权限和密钥授权，无需运行 `codex login`。轮换前先暂停新请求、等在途任务结束，在终端一按 Ctrl+C 停止连接服务。更新私有文件，路径有变时重新导出该变量，再执行 `BRIDGE_AUTH=service pnpm agent`。仅重启 Web 不会让连接服务重新读取密钥。
- 若状态为 `limit`，请核对当前模式的用量和频率限制。鉴权或限流提示最多保留 60 秒。回到 `ready` 并不保证额度恢复，也不会自动重发任务。排除原因后再手动重试。

**源码部署**等任务结束后按 Ctrl+C 停止 Web，重新启动时使用原来的配置。只有按上面步骤新建了本机数据库的用户，才需要在同一目录用 [pg_ctl](https://www.postgresql.org/docs/17/app-pg-ctl.html) 暂停和重启该数据库。

```sh
pg_ctl -D .local/pgdata stop
# 下次使用时
pg_ctl -D .local/pgdata -l .local/pg.log -o "-h 127.0.0.1 -p 55432 -k '$PWD/.local'" start
```

**Docker 部署**恢复原来的环境变量，核对容器归属。等待保存和生成任务结束再暂停。使用 `pnpm workspace:up` 启动的实例去掉 `-f compose.local.yaml`。

```sh
docker compose -p "$COMPOSE_PROJECT_NAME" -f compose.yaml -f compose.local.yaml ps
docker compose -p "$COMPOSE_PROJECT_NAME" -f compose.yaml -f compose.local.yaml stop
# 下次使用时
docker compose -p "$COMPOSE_PROJECT_NAME" -f compose.yaml -f compose.local.yaml start
```

如果连接服务已停止，需要 AI 时按原方式重新启动。日常暂停时保留原容器。若数据库容器已删除而卷还在，启动脚本会拒绝接管。请保留原卷和密码文件，参阅[实例运维](operations.md)与[恢复步骤](recovery.md)。

[使用教程](creator-walkthrough.md) · [如何验收生成的应用](intent-acceptance.md)
