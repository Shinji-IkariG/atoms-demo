# Ubuntu 私有实例启动与升级

使用本机 Docker 和 Compose v2，在源码根目录安装锁定依赖，按 README 导出 ATOMS_UID 和 ATOMS_GID。首次启动直接运行 `pnpm db:up`（仅数据库）或 `pnpm local:up`（数据库与 Web）。这两个入口通过预检后才准备密码文件。**不要提前执行 `pnpm setup:local`**，它和直接调用 Compose 都会绕过保护。

普通源码包和主仓库默认使用 atoms-demo，Web 与 PostgreSQL 分别绑定 127.0.0.1 的 5173、55432。关联工作树（.git 是文件）须在 shell 导出独立的 COMPOSE_PROJECT_NAME。并行实例还要分别设置空闲的 PORT、PG_LOCAL_PORT，所有终端保持一致。优先使用前台 `pnpm agent`。单实例可用 `sh scripts/start-agent.sh`，它检查固定用户单元的工作目录、bridge/codex-exec.sh 执行位和 Codex 登录，只准备套接字目录。其他目录占用单元时请保留原进程。

## 原地升级

1. 暂停新请求，等待生成完成，备份数据库并妥善保留原目录、项目名、卷和配套的 .local/pg-password。按 README 升级宿主 bridge，再运行 `pnpm local:up`，检查 Web 健康和 bridge 就绪状态。
2. 同项目的容器（包括已停止的容器）必须属于当前目录。卷标签异常、密码文件缺失或为空、无法核实原数据库、任务数非零或查询失败时停止。请回原目录核实备份和原服务，恢复原密码文件。若原数据库容器已停止，确认归属后由管理员恢复原容器再重试。不要删除卷或生成替代密码。
3. 端口冲突时核对实际发布端口和所属进程。不要停止其他实例。仅同目录同服务已发布的相同环回端口可直接复用。

预检只看文件状态，不验证密码内容。容器已删除时卷标签无法证明原目录，有配套文件仍须人工确认。首次迁移前无 public.jobs 表按零任务处理。检查只覆盖运行中的原数据库内已登记的 running 任务，无法发现独立 bridge 请求。端口试绑定与任务计数都是瞬时检查，不能防止并发启动、检查后新请求或配置变动。请串行操作，勿使用远程 Docker 上下文。

## 本次验证

在专用 QA 环境加载 `. .local/qa/runtime.env` 后，`node --test tests/compose-guard.test.ts` 通过 6 项，`pnpm typecheck` 通过，`pnpm test` 通过 59 项，`sh -n scripts/start-agent.sh` 与 `test -x scripts/start-agent.sh` 通过。保护条件使用纯函数及模拟 Docker 测试。未实际运行 Compose、systemd 单元、登录或模型调用，真实卷复用、升级及回退仍需独立验证。
