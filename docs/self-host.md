# 在自己的 Linux 主机部署

[中文 README](../README.zh-CN.md#本地启动) · [English](self-host.en.md)

选一种部署方式，再选一种 AI 身份。用普通用户在同一仓库根目录打开两个终端。只监听本机，远程访问可用 SSH 本地端口转发。工作区没有公网登录保护。

## 准备环境

准备 Node.js 24.14 或更高版本、pnpm 10.34.10。使用 AI 时还需要安装支持 `codex exec --ephemeral --ignore-user-config` 的 [Codex CLI](https://developers.openai.com/codex/cli/)。安装完整依赖，宿主机的连接服务也会用到其中的 SDK。

```sh
pnpm install --frozen-lockfile
```

源码部署准备 PostgreSQL 17，容器部署准备 Docker 和 Compose v2。不同实例使用独立的数据库、卷、密码文件和套接字。

## 终端一选择 AI 身份

以下命令二选一。启动后保持终端运行。两种方式都通过宿主机上的 Codex SDK 和 CLI 工作。连接服务监听 `.local/bridge/agent.sock`，密钥留在宿主机。

**本机 Codex 登录**支持拟定方案、构建、修改、内置作品和应用内 AI。已登录可跳过第一行。

```sh
codex login
codex login status
BRIDGE_AUTH=local pnpm agent
```

**OpenAI API Key** 支持拟定方案、构建和修改。用密钥管理工具或仓库外的私有文件保存[自己的密钥](https://platform.openai.com/api-keys)，替换下面的文件路径。仅允许运行连接服务的用户读取。不要把密钥值写进命令行、Git、`.env` 或镜像。

```sh
export OPENAI_API_KEY_FILE=/run/secrets/openai_api_key
BRIDGE_AUTH=service pnpm agent
```

API 用量[单独计费](https://developers.openai.com/api/docs/quickstart)，需要具备对应模型的访问权限。可以在连接服务进程设置 `CODEX_MODEL`。需求、方案和相关代码可能发送给模型服务。切换身份时，等在途任务结束，停止原连接服务，启动另一种服务，再用匹配的命令启动 Web。系统不会自动切换计费方式。

## 本机 PostgreSQL

仅用于源码部署。已有独立 PostgreSQL 17 数据库时，应用角色需要能在 public 模式下建表。请在**终端二**按实际情况填写连接信息。下面以已有实例为例。环境变量 `PGPASSWORD` 优先于密码文件，请先取消设置。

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

此时应用可以直接使用默认连接参数。妥善保管 `.local/pgdata` 和配套的 `.local/pg-password`。不要替换现有数据库的密码文件。

## 终端二从源码构建

[准备好数据库](#本机-postgresql)后执行 `pnpm build`，再按下表选一条命令启动 Web，保持终端运行。应用启动时会自动建表。

| AI 身份 | 启动 Web |
| --- | --- |
| 本机 Codex 登录 | `GENERATION_MODE=local pnpm start` |
| OpenAI API Key | `GENERATION_MODE=service pnpm start` |

## 终端二用 Docker 构建

Web 容器通过只读挂载的套接字目录连接宿主机上的 AI 服务。两个发布端口都只绑定到 127.0.0.1。请用有权运行 Docker 的普通用户，选择独立的项目名和空闲端口。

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

## 不接入 AI

跳过 Codex CLI 和连接服务，仍需安装项目依赖。使用 Docker 时，导出上一节的环境变量，执行 `pnpm workspace:up` 和 `node scripts/doctor.ts --basic`。源码部署时，准备数据库并构建后执行 `GENERATION_MODE=disabled pnpm start`。两者都可以保存草稿、重新打开项目。

若想免登录试用[可编辑的内置作品](creator-walkthrough.md)，选择 **local** 对应的 Web 启动命令，暂不启动连接服务。首页提示「生成服务连接中断」时，仍可修改静态文字和保存版本。拟定方案、生成和应用内 AI 需要连接服务。

## 检查和重启

打开[工作区](http://127.0.0.1:5173/)并查看[健康状态](http://127.0.0.1:5173/api/health)。接好 AI 后应显示 `generation: true`，且 `provider` 与所选方式一致。也可以按下表检查。新终端需要恢复原项目名、端口等环境变量。检查命令不读取 `.env`，也不调用模型。

| 部署方式 | 本机登录 | API Key |
| --- | --- | --- |
| 源码 | `node scripts/doctor.ts` | `node scripts/doctor.ts --service` |
| Docker | `node scripts/doctor.ts --compose` | `node scripts/doctor.ts --compose --service` |

服务离线或模式不兼容时，核对身份、套接字和端口。检查通过只说明连接正常。可先保存草稿，准备使用额度时再点「先看方案」。

**源码部署**等任务结束后按 Ctrl+C 停止 Web，重新启动时使用原来的配置。只有按上面步骤新建了本机数据库的用户，才需要在同一目录用 [pg_ctl](https://www.postgresql.org/docs/17/app-pg-ctl.html) 暂停和重启该数据库。

```sh
pg_ctl -D .local/pgdata stop
# 下次使用时
pg_ctl -D .local/pgdata -l .local/pg.log -o "-h 127.0.0.1 -p 55432 -k '$PWD/.local'" start
```

**Docker 部署**恢复原来的环境变量，核对容器归属。等待保存和生成任务结束再暂停。基础模式去掉 `-f compose.local.yaml`。

```sh
docker compose -p "$COMPOSE_PROJECT_NAME" -f compose.yaml -f compose.local.yaml ps
docker compose -p "$COMPOSE_PROJECT_NAME" -f compose.yaml -f compose.local.yaml stop
# 下次使用时
docker compose -p "$COMPOSE_PROJECT_NAME" -f compose.yaml -f compose.local.yaml start
```

如果连接服务已停止，需要 AI 时按原方式重新启动。日常暂停时保留原容器。若数据库容器已删除而卷还在，启动脚本会拒绝接管。请保留原卷和密码文件，参阅[实例运维](operations.md)与[恢复步骤](recovery.md)。

[使用教程](creator-walkthrough.md) · [如何验收生成的应用](intent-acceptance.md)
