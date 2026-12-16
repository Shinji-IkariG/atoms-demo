# PostgreSQL 升级与还原演练

在仓库根目录使用 Node.js 24.14 以上版本、已安装的 pnpm 依赖和专用空闲 PostgreSQL 17 测试实例。无需启动 Web、bridge 或模型服务。Git 本地对象库必须包含公开版的 `server/schema.sql`。脚本设置 `GIT_NO_LAZY_FETCH=1` 并禁用传输协议，通过 `git --no-replace-objects cat-file blob` 读取固定对象。对象缺失时在连接数据库前退出，须先离线补齐公开版历史，不可改用当前建表文件。

## 运行

确认实例专供本次测试，无在途任务和真实数据。独立数据库服务也可使用。通过测试环境预先导出 `PGHOST=127.0.0.1`、专用高端口 `PGPORT`、`PGDATABASE=atoms`、`PGUSER` 和测试密码文件路径 `PG_PASSWORD_FILE`，不设置 `PGPASSWORD` 和 `DATABASE_URL`。账号需能创建 schema。若本工作树已配置专用测试环境，可先执行 `. .local/qa/runtime.env`。核对端口归属后运行以下命令，环境检查本身无法识别共享实例。

端口须为 1024 至 65535 的十进制整数，无前导零。若设置了 `PG_LOCAL_PORT`，它也须与 `PGPORT` 一致。

```sh
node --test tests/ops-isolation.test.ts
pnpm typecheck
NODE_ENV=test UPGRADE_TEST_PORT="${PGPORT:?}" node scripts/check-upgrade.ts
```

成功时退出码为零，打印 `PASS upgrade x2, restore, upgrade`。可重复执行，每次由 `tests/support/db.ts` 分配新的随机测试 schema。脚本只重建该 schema，结束时清理。失败时停止升级，保留脱敏错误和版本信息，检查失败阶段。进程被强制终止时可能残留测试 schema，交由专用实例维护者核对，勿批量删除。

## 验收范围

1. 记录当前空库的列、默认值、可空性、索引和约束。重新创建旧结构，确认没有 `jobs.approval`。写入合成项目、两次构建及版本、应用记录和已完成的内容请求，将五张表的行保存在进程内存中。
2. 两次分别调用 `openStore`。每次对照空库结构，确认旧任务的新增字段为 NULL，逐表比较所有旧字段，并从工作区接口核对历史顺序、生效版本、数据修订号与保存值。
3. 重建旧结构，在事务内按依赖顺序导回快照，按样例最大序号恢复序列。比较旧结构和全量行，再升级一次并重复检查。

快照只覆盖上述合成记录，无法恢复升级后的新写入，也未验证完整备份、旧服务启动或协议兼容性。正式回退前按[恢复清单](../recovery.md)暂停写入，确认无在途任务，保留匹配的旧 Web、bridge 和升级前备份。在独立验收实例验证备份可还原、旧服务可读写及新增数据的处理方案。任一项失败都应停止切换并保留现场。
