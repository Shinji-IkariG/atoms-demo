# 本机镜像版

从可信的克隆目录启动。需要能访问本机 Docker Unix socket 的普通用户、Bash 3.2+、Docker Desktop 或 Docker Engine，以及支持 `docker compose up --wait` 的 Compose 插件。首次拉取公开镜像需要联网。无需安装项目依赖或配置模型。

```bash
./scripts/try-image.sh
```

两个服务健康后，打开脚本打印的地址，默认为 [127.0.0.1:15173](http://127.0.0.1:15173/)。在该地址下访问 `/api/health`，应看到 `provider: "disabled"`、`generation: false` 和 `trials: true`。此入口固定为手动模式。若需用自己的 API 密钥生成应用，请按[源码部署说明](self-host.md#ai-bridge)另建 Linux 实例，勿把密钥传给镜像。

首页「体验应用」有三款带示例数据的应用。先在应用中保存记录，再点「保存为项目」→「创建并打开」，副本会保留示例数据和已保存的修改。想从空白记录开始，点「空白副本（6）」再选一款。首版镜像中的同一入口叫「全部示例」。首页「存为草稿」只保存需求文字。[跟练一次修改和恢复](creator-walkthrough.md#manual-edit)

Web 进程采用当前 UID/GID，根文件系统只读，仅在本机环回地址开放端口。PostgreSQL 17 使用独立命名卷，不发布数据库端口。请保留原浏览器的站点 Cookie，重开时使用原主机名。数据库备份无法找回丢失的匿名会话。

## 常用操作

| 目的 | 命令 |
| --- | --- |
| 首次启动时指定空闲端口，例如 25173 | `PORT=25173 ./scripts/try-image.sh` |
| 停止并保留容器 | `./scripts/try-image.sh stop` |
| 再次启动 | 重新执行上次的启动命令，保留相同的端口和标签参数 |
| 显式移除容器和网络，保留密码、数据库卷 | `./scripts/try-image.sh down` |

默认使用 `ikarishinji/atoms-demo:latest`。也可在首次启动前设置 `ATOMS_IMAGE_TAG` 为已发布的 `sha-` 加 12 位小写十六进制提交号。重启不会替换已有容器。切换端口或升级前备份数据库及原密码，核对版本兼容性，执行上表的 `down`，然后用新参数重新启动。固定提交标签便于复现。切换旧镜像不会回滚数据库。

升级或迁移镜像版前，请[备份数据库并在独立新卷中演练恢复](image-recovery.md)。只更换 Web 镜像时，按[升级与回退操作卡](image-upgrade.md)核对版本和原卷。

## 启动受阻时

- **找不到 Docker**　用 `command -v docker` 检查当前终端能否找到 CLI。用 `docker compose version` 检查 Compose 插件。
- **无法连接本机 Docker**　用 `docker context ls` 核对上下文，并检查当前终端的 `DOCKER_CONTEXT` 和 `DOCKER_HOST`。脚本只接受本机 Unix 套接字。确认目标是本机后，启动 Docker Desktop 或 Docker Engine，用当前普通用户执行 `docker info` 检查访问权限。
- **端口占用**　保留原服务。首次启动时，脚本可通过 `lsof` 或 `ss` 检查 25173 和 35173，提示可尝试的端口，不会自动换端口。若两者都占用，另选 1024 至 65535 的空闲 `PORT`。检测工具不可用或端口被抢占时，以 Compose 的绑定结果为准。
- **已有 Web 容器**　重启时请等原端口空闲。若必须换端口，按上面的备份和 `down` 步骤操作。上次启动失败后已留下容器时也要先核对归属。
- 首次启动会创建权限为 `0600` 的 `.local/pg-password`。不可提交、外传或覆盖。已有数据缺失密码时，从备份恢复原文件并检查所有者。勿创建替代密码、放宽为全局可读或删除卷。
- 固定 Compose 项目名为 `atoms-demo-image`。脚本核对资源上的原目录标记。检测到其他容器使用卷或网络时，启动和移除会停止。即使原密码文件遗失，仍能用 `stop` 暂停已验证归属的容器。其他克隆、迁移后路径和旧版手工部署可能缺少匹配标记，请回到创建它的目录确认。不要混用手工 Compose 命令管理此实例。
- 同一份克隆请串行操作。强制中断可能留下 `.local/try-image.lock`，核实没有在途操作再处理。
