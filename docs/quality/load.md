# 工作区并发与隔离检查

在已安装依赖的仓库根目录运行。先准备独占的临时 PostgreSQL 实例，导出其本机映射端口 `PGPORT` 和密码文件路径 `PG_PASSWORD_FILE`，设置测试账号 `PGUSER` 和 `PGDATABASE=atoms`。可使用独立服务。若本树已配置专用环境，先执行 `. .local/qa/runtime.env`。清除继承的 `PGPASSWORD` 和 `DATABASE_URL`，将 `PGHOST` 设为 `127.0.0.1`。脚本无法判断本机端口是否转发到共享数据库，运行前须确认端口属于临时实例。

端口须为 1024 至 65535 的十进制整数，无前导零。若设置了 `PG_LOCAL_PORT`，它也须与 `PGPORT` 一致。

```sh
node --test tests/ops-isolation.test.ts
pnpm exec vite build
NODE_ENV=test LOAD_TEST_PORT="${PGPORT:?}" node scripts/check-workspace-load.ts
```

脚本通过 `isolated()` 创建随机测试 schema，通过 `serve` 在回环地址的系统分配端口启动 Web 服务。它只访问本次启动的进程，拒绝命令行参数和重定向。生成器使用 fixture，测试不提交生成任务，无需启动模型服务。正常完成、检查失败或收到 SIGINT、SIGTERM 时会尝试关闭服务和连接并删除测试 schema。

12 个会话各自获取 Cookie、创建一个未构建项目并核对项目列表。每个会话尝试读取和修改相邻会话的项目，随后由所有者回读草稿。每个项目再进行两轮竞争写入，每轮用相同 revision 并发提交两个不同的 prompt，要求恰好一次成功、一次冲突，回读内容与成功写入一致且 revision 只递增一次。

通过时共 144 个请求，峰值为 24 个同时发起的请求。末行 JSON 应有 `conflicts=24`、`denied=24` 和 `errors=0`。预期的 409 和 404 单独计数。errors 按失败的会话检查计数，一对竞争写入算一次检查。任一阶段失败会等待该阶段请求结束并以非零状态退出。单请求超时 10 秒。

p50Ms 和 p95Ms 按所有请求耗时升序取向上取整的百分位排名，从发起请求计至读取并解析 JSON，包含初次连接和预期拒绝，排除服务启动与清理。比较多次运行时应保持构建和数据库环境一致。这组数据仅反映本地 API 工作负载。
