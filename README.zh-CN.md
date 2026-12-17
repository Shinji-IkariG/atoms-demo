<h1 align="center"><img src="web/public/mark.svg" width="36" alt=""> Atoms Demo</h1>

<p align="center"><strong>把你的想法变成软件</strong> · <a href="README.md">English</a> · 简体中文</p>

<p align="center">
  <a href="#try-image">免模型体验</a> ·
  <a href="#本地启动">接入 AI</a> ·
  <a href="docs/creator-walkthrough.md">操作教程</a> ·
  <a href="#系统架构">系统架构</a>
</p>

Atoms Demo 是一个开源的网页应用创作平台。接入 AI 后，描述需求，审阅并批准方案。第一版做好后，在浏览器里试用，点选要改的地方并说出修改要求，再到「检查」查看新版验证了哪些操作。

*下图是接入个人 Codex 后，按已批准的方案生成的应用。体验镜像不含模型凭据。*

![按已批准的方案生成的应用，工作区内可查看对话和应用预览。](docs/images/approved-workspace.png)

<a id="try-image"></a>

## 不接入模型，先试一款成品

用 [Docker Hub 镜像](https://hub.docker.com/r/ikarishinji/atoms-demo) 即可试用应用、手动编辑和保存版本，无需安装 Node.js 或配置模型。要从需求生成新应用，请[接入自己的 AI 服务](#本地启动)。

在 macOS 或 Linux 上准备 Git、Bash 和本机 Docker，需使用支持 `up --wait` 的 Compose v2。请用能运行 Docker 的普通用户执行。

```bash
git clone https://github.com/Shinji-IkariG/atoms-demo.git &&
cd atoms-demo &&
./scripts/try-image.sh
```

打开[启动脚本](scripts/try-image.sh)显示的地址，默认为 [127.0.0.1:15173](http://127.0.0.1:15173/)。[Compose](compose.image.yaml) 启动 `ikarishinji/atoms-demo` 和 PostgreSQL 17，仅在本机环回地址开放 Web 端口。

![免模型首页。输入框可以保存需求草稿，下方有三款带数据的体验应用和「空白副本（6）」入口。](docs/images/manual-home.png)

1. **先试一款。** 在「体验应用」里，可以去「社区维修站」退回一张工单，在「陶杯验收簿」核对读数，或打开「品牌 GEO 工作台」查看两周的提及率。试用期间不会创建项目。
2. **保留记录，或从空白开始。** 在应用里保存一条记录，再点「保存为项目」→「创建并打开」，副本会带上示例数据和已保存的修改。想自己录入数据，回首页点「空白副本（6）」，再选一款应用。
3. **动手改一版。** 在刚保存的维修站项目里点「修改文本与主题」（手机上显示「修改」），改标题后点「暂存文字」，选「松石绿」，再点「保存版本」。刷新页面，核对 v2、新标题和原来的工单。[跟练一次编辑、保存和恢复](docs/creator-walkthrough.md#manual-edit)

只想借用需求时，点「需求与方案」。把需求填回首页会结束体验，只带回需求文字。你可以改写后点「存为草稿」。

执行 `./scripts/try-image.sh stop` 暂停。下次回到同一目录，用原来的参数运行 `./scripts/try-image.sh`。数据库卷关联原目录，请保留该卷和原始 `.local/pg-password`。首次启动想换端口，可用 `PORT=25173 ./scripts/try-image.sh`。[镜像说明](docs/dockerhub.md) · [启动与排错](docs/try-image.md) · [备份恢复](docs/image-recovery.md) · [升级与回退](docs/image-upgrade.md) · [从源码启动手动模式](docs/self-host.md#不接入-ai)

## 从一句话开始

[接入 AI](#本地启动) 后，先说说最想做的事，等用上第一版，再把新想法加进去。

| 你可以这样开始 | 试过之后，接着说 |
| --- | --- |
| 做一张生日贺卡。点开信封，让蛋糕和祝福语滑出来。 | 先把祝福藏起来，等我点灭最后一支蜡烛再显示。 |
| 我们四个人出去玩，轮流垫钱。帮我算算最后谁该转给谁。 | 有人没参加晚餐。这笔钱只让吃饭的人平摊。 |
| 做个记颜色的游戏。先看一种颜色，三秒后从四个色块里找出它。 | 连续答对三次，就让四个颜色更接近一点。 |

[看看这些想法怎么往下做](docs/ideas.md)

## 和 AI 一起做软件

1. **确认方案。** 输入需求，点「先看方案」。检查功能和验收方法，回答追问，直接修改方案，或写下意见点「按反馈重拟」。需求明确时可选「直接构建」，遇到关键选择时仍可能收到追问。
2. **试用第一版。** 方案符合预期后，点「批准并构建」。在预览里切换桌面和手机视图，亲自试一次最重要的操作。
3. **提出修改。** 在预览工具栏点「点选元素」，选中要改的部分，说出希望看到的变化。你也可以手动调整文字、颜色和圆角，或直接编辑 HTML、CSS 和 JavaScript。
4. **核对新版本。** 打开「检查」，查看实际执行的步骤。没有覆盖的业务规则要亲自核对。在「版本历史」里可对比改动、恢复旧版，或创建副本尝试另一种做法。

**等方案时也能核对方向。** 需要复核的方案会先显示目标。点「预计模块」查看范围，等完整方案出现后再决定是否批准。首页提示连接中断时，点「重新检查」可以保留输入并检查服务状态，不会替你发送需求。

用本机 Codex 登录时，若只需要表单、排序等功能，可在[确认方案](docs/creator-walkthrough.md#build)时勾选「只用本地逻辑，不启用应用内 AI」。构建仍用 Codex 额度。若应用需要根据新输入生成内容，每次发送前还要单独确认指令和原文。

[早期的 Codex 首页截图](docs/images/home.png)展示了「先看方案」和「直接构建」。当前示例入口请看[免模型体验](#try-image)。

## 本地启动

**用自己的模型账号生成应用。** 在 Linux 上单独克隆一份仓库，准备 Node.js 24.14 或更高版本、pnpm 10.34.10 和 [Codex CLI](https://developers.openai.com/codex/cli/)。下列两种方式都从源码构建，在本机运行 AI 连接服务。拟定方案、构建和追改会使用自己的模型额度。

| 部署方式 | 运行环境 |
| --- | --- |
| [从源码构建](#从源码构建) | 在本机构建并运行应用，连接自己的 PostgreSQL 17，无需 Docker |
| [Docker Compose](#docker-compose) | 用 Docker 和 Compose v2 构建 Web 镜像，分别在容器里运行 Web 和 PostgreSQL 17 |

### 先选择 AI 接入方式

下载或克隆仓库，在仓库根目录打开两个终端。在**终端一**安装依赖，然后从下面选一种方式启动 AI 连接服务。保持终端运行。

```sh
pnpm install --frozen-lockfile
```

**Codex 登录**支持拟定方案、构建、修改、试用内置作品和应用内 AI。已登录可跳过第一行。

```sh
codex login
codex login status
BRIDGE_AUTH=local pnpm agent
```

**OpenAI API Key** 通过 Codex SDK 支持拟定方案、构建和修改，无需登录 ChatGPT。这种模式不提供内置示例和应用内 AI。若旧方案依赖应用内 AI，请改用手动输入并重拟。把[自己的密钥](https://platform.openai.com/api-keys)存放在仓库外、仅当前用户可读的文件中，替换下面的路径。API 用量[单独计费](https://developers.openai.com/api/docs/quickstart)。

```sh
export OPENAI_API_KEY_FILE=/run/secrets/openai_api_key
BRIDGE_AUTH=service pnpm agent
```

两种方式都需要 Codex CLI。需求、方案和相关代码可能会发送给模型服务，请勿输入密钥或私人资料。[没有模型账号也可以先试用工作区](docs/self-host.md#不接入-ai)。

### 从源码构建

在**终端二**连接[独立的 PostgreSQL 17 数据库](docs/self-host.md#本机-postgresql)。默认连接 `127.0.0.1:55432`，数据库名和用户名均为 `atoms`，密码从 `.local/pg-password` 读取。可用 `PGPORT` 和 `PG_PASSWORD_FILE` 指定其他端口和密码文件。

按终端一选择的身份执行下面一组命令。

**Codex 登录**

```sh
pnpm build
GENERATION_MODE=local pnpm start
```

**OpenAI API Key**

```sh
pnpm build
GENERATION_MODE=service pnpm start
```

保持服务运行，直接[打开工作区](#打开工作区)。

### Docker Compose

在**终端二**使用能运行 Docker 的普通用户，选择独立的项目名和空闲端口。

```sh
export COMPOSE_PROJECT_NAME=atoms-home
export ATOMS_UID="$(id -u)"
export ATOMS_GID="$(id -g)"
export PORT=5173 PG_LOCAL_PORT=55432
```

| AI 身份 | 构建并启动 |
| --- | --- |
| Codex 登录 | `pnpm local:up` |
| OpenAI API Key | `pnpm service:up` |

Compose 会构建 Web 镜像并启动两个容器。请将首次生成的 `.local/pg-password` 与数据库卷一起保留。

### 打开工作区

访问 [127.0.0.1:5173](http://127.0.0.1:5173/)，说出你的想法，点「先看方案」。如果想把灵感先记下来，点「存为草稿」即可，不会调用模型。

[健康状态](http://127.0.0.1:5173/api/health)应显示 `generation: true`，且 `provider` 与所选方式一致，为 `local` 或 `service`。这个检查只验证连接，实际权限和额度要通过首次模型请求确认。[排错与重启](docs/self-host.md#检查和重启)

> 工作区没有公网登录保护，请勿直接对外开放。项目保存在服务器上，浏览器通过 Cookie 找回项目。清除 Cookie 或更换浏览器后可能无法再访问原项目。

## 带走你的作品

恢复旧版只会切换代码，应用数据保持最新。旧代码可能读不懂新增的字段，建议在恢复前先导出数据。

| 在工作区选择 | 拿到的文件 | 适合做什么 |
| --- | --- | --- |
| 下载应用 | 独立 HTML | 不含项目数据、在线会话或 AI 服务。记录保存在当前浏览器，建议[只用一个标签页编辑](docs/data-and-versions.md#offline-save) |
| 代码 → 下载源码 ZIP | HTML、CSS 和 JavaScript 片段 | 阅读和继续开发，不含应用数据，运行时依赖预览接口 |
| 数据 → 导出 JSON | 服务器上最新保存的应用数据 | 单独留存记录，不含未保存的修改，当前没有一键导入功能 |

## 系统架构

接入 AI 后才会用到图中的本机 Bridge 和模型服务。手动体验只需工作区、API 和数据库。

```mermaid
flowchart LR
    P["隔离预览"] <-->|MessageChannel| W["React 工作区"]
    W <-->|HTTP / SSE| A["Node.js API"]
    A <--> D[("PostgreSQL 17")]
    A <-->|Unix socket| B["本机 Bridge"]
    B -->|Codex SDK| M["模型服务"]
```

- **任务进度**由服务端写入 PostgreSQL，通过 SSE 推送到浏览器。刷新后可继续查看任务。
- **版本和数据**分别保存。构建成功后，服务端在同一事务中记录新版本并更新当前版本。每个项目独立保存应用数据，JSON 编码后最多 100,000 字节。
- **隔离预览**在受限 iframe 里运行生成的 HTML、CSS 和 JavaScript，通过工作区读写数据。
- **模型凭据**留在本机，Web 容器通过 Unix 套接字连接生成服务。

## 更多文档

- [创作示例](docs/ideas.md) · [内置作品与操作教程](docs/creator-walkthrough.md) · [项目数据与版本](docs/data-and-versions.md) · [如何验收生成的应用](docs/intent-acceptance.md)
- [模型生成与复核](docs/agent-loop.md) · [架构设计](docs/architecture.md) · [应用内 AI 协议](docs/runtime-ai.md)
- [部署与配置](docs/self-host.md) · [升级与运维](docs/operations.md) · [备份与恢复](docs/recovery.md) · [安全说明](SECURITY.md)
- 维护者参考 · [许可声明（英文）](docs/licenses.md) · [发布 Docker 镜像](docs/publish-image.md)

本项目参考 [Atoms.dev](https://atoms.dev/) 的核心交互独立实现，属非官方项目，采用 [MIT 许可证](LICENSE)。
