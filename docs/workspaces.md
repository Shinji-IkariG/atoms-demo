# Ubuntu 关联工作树

在新建的 Git 关联工作树根目录使用 Node 24.14+、pnpm、flock 和 Docker Compose v2。Orca 的 setup 只初始化本地文件，不安装依赖、启动服务或配置归档清理。已有 QA 环境继续沿用原流程，脚本拒绝接管。

```sh
node scripts/workspace.ts setup        # 手动初始化或复查，服务启动前可重复执行
node scripts/workspace.ts status       # 检查归属、容器状态和端口
node scripts/workspace.ts db-up        # 仅启动本树 PostgreSQL
node scripts/workspace.ts run check    # release.py 调用此入口，持锁执行 pnpm check
node scripts/workspace.ts run test     # 也支持 run test:e2e 和 run dev
```

规范绝对路径的 SHA-256 决定项目名及三个回环端口。冲突时停止，换用新路径创建工作树。端口检查不预留端口。每棵树独立使用 Compose 卷、网络、临时目录和桥接 Socket。密码由本树的 `scripts/prepare.ts` 生成。

`run` 逐字核对 `.local/qa/runtime.env`，确认本树 db 容器正在运行、配置和实际发布端口均匹配本树回环地址后，直接传入本树配置。子进程仅继承 PATH、HOME 和 BROWSER_CHANNEL，生成模式固定为 disabled。工作树锁覆盖校验和整个 pnpm 命令。发布脚本应直接使用上述 run check 的退出状态，失败时停止，不要退回裸跑 pnpm 或默认 PostgreSQL。不要跨树复制 .local、共用终端环境或绕过包装命令并发运行任务。

## 回收试验数据库

先结束任务，核实 status 的项目名和端口，再手动停止对应的 `<项目名>-db-1` 容器。执行 `node scripts/workspace.ts clean` 仅列出计划。确认无需保留数据后，`node scripts/workspace.ts clean --apply` 会永久删除已停用的本树数据库容器、专属网络和卷，保留本地文件。db-up、status 和清理均核对已有资源的项目、初始化标记和 Compose 角色标签，并检查卷和网络的容器引用。其他容器占用、数据库资源不完整或端口配置不匹配都会阻止启动和清理。不要同时用其他 Docker 客户端修改这些资源。若标记丢失、目录移动或检查失败，保留现场人工核对。

## Chrome 长路径验收

Linux 的 Unix Socket 路径最多可用 107 字节。Chrome 会在临时目录下追加随机目录和 `SingletonSocket`，这里保守预留 48 字节。Playwright 启动测试 Web 服务后，global setup 检查 Node 实际临时路径的字节数。路径不超过 59 字节时沿用原配置。超过时，每次运行用 mkdtemp 在本机 /tmp 创建独立的 `atoms-pw-XXXXXX` 目录，权限为 0700，仅供当前用户访问。测试进程及其后续子进程共享本次目录，已启动的服务、调用 shell 和工作树配置保持原样。此方案依赖可写的系统 /tmp，不调整 Chrome 沙箱。

正常结束或用例失败时，Playwright 调用 setup 返回的清理函数，先恢复 TMPDIR，再用 lstat 核对目录类型、当前用户、权限、设备号和 inode，只递归清理本次创建的目录。检查异常时报告错误并保留现场。强制杀进程或断电可能跳过清理。确认运行已结束并核实目录归属后再人工处理，禁止按前缀批量删除。
