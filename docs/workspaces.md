# Ubuntu 关联工作树

在新建的 Git 关联工作树根目录使用 Node 24.14+、pnpm、flock 和 Docker Compose v2。Orca 的 setup 只初始化本地文件，不安装依赖、启动服务或配置归档清理。已有 QA 环境继续沿用原流程，脚本拒绝接管。

```sh
node scripts/workspace.ts setup        # 手动初始化或复查，服务启动前可重复执行
node scripts/workspace.ts status       # 检查归属、容器状态和端口
node scripts/workspace.ts db-up        # 仅启动本树 PostgreSQL
node scripts/workspace.ts run test     # 也支持 run test:e2e 和 run dev
```

规范绝对路径的 SHA-256 决定项目名及三个回环端口。冲突时停止，换用新路径创建工作树。端口检查不预留端口。每棵树独立使用 Compose 卷、网络、临时目录和桥接 Socket。密码由本树的 `scripts/prepare.ts` 生成。`run` 校验数据库后加载 `.local/qa/runtime.env`，持有工作树锁直到命令退出。不要跨树复制 .local、共用终端环境或绕过包装命令并发运行任务。

## 回收试验数据库

先结束任务，核实 status 的项目名和端口，再手动停止对应的 `<项目名>-db-1` 容器。执行 `node scripts/workspace.ts clean` 仅列出计划。确认无需保留数据后，`node scripts/workspace.ts clean --apply` 会永久删除已停用的本树数据库容器、专属网络和卷，保留本地文件。脚本检查项目和初始化标记，拒绝活动服务或共享引用。不要同时用其他 Docker 客户端修改这些资源。若标记丢失、目录移动或检查失败，保留现场人工核对。
