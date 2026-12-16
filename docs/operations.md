# Ubuntu 私有实例启动与升级

使用本机 Docker 和 Compose v2，在源码根目录安装锁定依赖，按[中文 README](../README.zh-CN.md#docker-compose) 导出 ATOMS_UID 和 ATOMS_GID。首次启动从下表选择入口。四个入口都在预检通过后才为新实例准备密码文件。

| 命令 | 服务 | 默认环回端口 |
| --- | --- | --- |
| `pnpm workspace:up` | 仅加载 compose.yaml，Web 禁用生成，数据库不发布 | Web 5173 |
| `pnpm db:up` | 加载本地覆盖配置，仅启动数据库 | PostgreSQL 55432 |
| `pnpm local:up` | 宿主机上的 bridge 使用本机 Codex 登录 | Web 5173、PostgreSQL 55432 |
| `pnpm service:up` | 宿主机上的 bridge 使用独立的 OpenAI API Key | Web 5173、PostgreSQL 55432 |

**使用 Compose 时不要提前执行 `pnpm setup:local`**，它和直接调用 Compose 都会绕过保护。

普通源码包和主仓库默认使用 atoms-demo。项目名以 shell 导出值或默认值为准，只加载本目录普通 .env 文件。不要沿用其他树的 shell 环境或指定 COMPOSE_ENV_FILES、COMPOSE_FILE。四个入口都要求 Web 的有效 UID:GID 与当前普通用户一致。关联工作树（.git 是文件）须在 shell 导出独立的 COMPOSE_PROJECT_NAME。并行实例还要分别设置空闲的 PORT、PG_LOCAL_PORT，所有终端保持一致。优先使用前台 `pnpm agent`。本机登录模式的单实例可用 `sh scripts/start-agent.sh`，它检查固定用户单元的工作目录、bridge/codex-exec.sh 执行位和 Codex 登录，只准备套接字目录。其他目录占用单元时请保留原进程。

## 只读就绪检查

在源码根目录使用 Node 24。按本树实际端口导出 PORT（默认 5173），如使用自定义前台套接字，设置 BRIDGE_SOCKET（默认 .local/bridge/agent.sock）。doctor 不加载 .env，也不调用模型。

| 命令 | 通过条件 |
| --- | --- |
| `node scripts/doctor.ts --bridge-only` | 建栈前仅查本机 Unix 套接字 GET /ready。要求 HTTP 200、正文严格为 local、x-atoms-protocol 与 shared/limits.ts 一致、x-atoms-availability 为 ready。 |
| `node scripts/doctor.ts` | 同时要求上述 bridge 检查和 127.0.0.1 上 GET /api/health 返回 HTTP 200、status 为 ok、provider 为 local、availability 为 ready、generation 为 true。 |
| `node scripts/doctor.ts --compose` | 私有 Ubuntu Compose 验收。先核对项目、目录、运行中的 Web 标签、唯一的 127.0.0.1:PORT 到 5173/tcp 映射和本树 .local/bridge 到 /run/atoms 的只读绑定，再检查 Web 和本树 agent.sock，忽略 BRIDGE_SOCKET。 |
| `node scripts/doctor.ts --basic` | 仅查基础 Web，要求 HTTP 200、status 为 ok、provider 和 availability 均为 disabled、generation 为 false。 |

密钥模式下，在前三种检查命令末尾加 `--service`。此时检查要求 bridge 正文和 Web 的 provider 为 `service`，不与 `--basic` 合用。

验收时使用本机 Docker 和启动时导出的 COMPOSE_PROJECT_NAME、PORT。关联工作树缺少独立项目名会被拒绝。每次 Docker 查询限时 2.5 秒。前台非 Docker 服务可用无参数命令，它不检查实例归属，误填 E2E 端口也可能通过。

每项 HTTP 检查最多等待 2.5 秒，响应体上限 4096 字节，不跟随重定向。退出码 0 表示所选检查通过，1 表示未就绪，2 表示参数或端口错误。Web 不可达时核对本树端口和容器启动状态。HTTP 200 仍可能表示忙碌、登录失效、额度受限或协议不兼容。检查只反映当前服务声明，不验证实际模型调用或未来可用额度。

固定单元始终使用本目录默认套接字。同目录单元已运行时只执行 bridge 就绪检查。启动后探测失败不会停止单元，它可能仍在运行，请先用 `systemctl --user status atoms-demo-codex.service` 在本机核实。协议不匹配时先确认无在途任务，再按升级流程配套更新。单元未运行但套接字路径已存在时拒绝启动，请核实前台进程或残留文件，不要自动删除。串行启动，避免与前台进程同时抢占套接字。

## 原地升级

1. 暂停新请求，核实计划、构建和应用内请求都已结束，备份数据库并妥善保留原目录、项目名、卷和配套的 .local/pg-password。保留可回退的成对 Web 和 bridge。私有模式按[中文 README](../README.zh-CN.md#docker-compose) 升级 Ubuntu 宿主 bridge 至协议 6，再运行对应的受保护入口，检查 Web 健康和 bridge 就绪状态。
2. 同项目的容器（包括已停止的容器）必须属于当前目录。卷标签异常、密码文件缺失或为空、无法核实原数据库、任务数非零或查询失败时停止。请回原目录核实备份和原服务，恢复原密码文件。若原数据库容器已停止，确认归属后由管理员恢复原容器再重试。不要删除卷或生成替代密码。
3. 端口冲突时核对实际发布端口和所属进程。不要停止其他实例。仅同目录同服务已发布的相同环回端口可直接复用。

预检要求 .local 和已有的 bridge 子目录归当前用户所有、可读写和进入，且组及其他用户不可写。密码文件必须为当前用户所有、可读、非空、单硬链接的 0600 普通文件。只查元数据和访问权限，不读取或验证密码值。数据库容器必须在 /var/lib/postgresql/data 挂载本项目的 db_data 命名卷。其他容器挂载该卷时，即便已停止也拒绝启动。原容器已删除时，仅凭卷标签和密码文件无法证明归属，四个入口都会拒绝接管。保留现场，由管理员核实原部署记录并按已验证的备份恢复流程处理。

## 遗留 running 任务

保持入口暂停，先核对原 Web、任务心跳与 bridge 活动，等待真实请求结束。原 Web 仍在运行时，本版本每 8 秒检查一次，心跳或无心跳时的创建时间超过 20 秒的 jobs 表 running 任务会由应用标为失败。原 Web 已停止时，由管理员核实原目录、卷、密码、版本和备份，确认没有活跃执行器后，仅恢复已有的原 Web 容器，由原应用执行恢复。核实任务终态及 running 数量归零后再重试受保护入口。

若无法恢复原 Web、旧版本缺少恢复能力或计数仍异常，保持升级阻塞，记录任务 ID、时间和脱敏诊断，交由原应用维护者与数据库管理员在隔离备份副本上验证恢复方案。禁止跳过计数、手改任务表、删卷或启动新 Web 强行清理。

协议 6 的 Web 定期将创建满 75 秒的 running 内容请求标为 timeout，不重新派发。按 PostgreSQL 的 UTC 纪元毫秒计算，保留创建后至少 24 小时的去重记录，再清理过期终态。不要用构建心跳阈值判断内容请求，也不要因记录超时就假定 bridge 已停止。

首次迁移前两表都不存在时按零任务处理。旧库仅有 public.jobs 时统计所有 running 构建。存在 public.content_requests 时，在同一条只读 SQL 中加上创建不足 75 秒的 running 内容请求，即使已退回协议 5 也要检查。仅有内容表、探测失败或计数异常时停止。详见[回退检查](recovery.md)。这项预检只覆盖原数据库中上述两类记录，无法发现独立 bridge 请求。使用协议 6 的预检脚本核对，旧脚本可能漏计内容请求。端口试绑定与任务计数都是瞬时检查，不能防止并发启动、检查后新请求或配置变动。请串行操作，勿使用远程 Docker 上下文。

## 验证范围

协议 6 须在专用实例另验[逐次确认与真实输出](intent-acceptance.md)、备份还原和 6 → 5 → 6 配套切换。即使 doctor 报 ready，单个内容槽也可能已占用。以下历史记录不代表协议 6 已验收。

- 初次验证中，Compose 保护逻辑用纯函数和模拟 Docker 做单测，11 项通过。类型检查通过，当时全套测试 64 项通过。
- 随后在专用隔离环境实际备份并还原数据库，验证了新版 Web 和 bridge 配套退回旧版，再配套升级到新版。
- 稳定入口只做了升级和健康检查，未在该入口演练还原或回退。
