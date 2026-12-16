# Ubuntu 本地验收与源码封包

在仓库根目录使用 Ubuntu 26.04、Python 3.11+、Git、GNU gzip 和 tar。全量检查还需要项目指定的 Node、pnpm、已安装的依赖、Playwright 浏览器和隔离测试数据库。在新的关联工作树中，先用 `setup` 初始化或复核本树配置，再用 `db-up` 启动本树 PostgreSQL。若已有环境无法接管或身份核对失败，立即停止，禁止手动加载环境文件或绕过工作树入口。请从交付记录核对预期的完整提交 ID，再运行以下命令。此处以核对过的当前提交为例。

```bash
node scripts/workspace.ts setup &&
node scripts/workspace.ts db-up &&
base=$(git rev-parse HEAD) &&
python3 scripts/release.py preflight "$base" &&
python3 scripts/release.py all "$base" &&
(cd .local/release && sha256sum -c "atoms-demo-$base.tar.gz.sha256")
```

- `preflight` 核对 HEAD、暂存和未暂存改动、未跟踪文件及提交文件路径，并逐个扫描提交中的文件内容。忽略的本地文件不会打包。强制跟踪的忽略文件会阻止交付。
- `check` 通过同样的预检后调用 `node scripts/workspace.ts run check`，由工作树入口核验身份并选择隔离数据库。入口未提交、缺失或身份校验失败时停止，不回落到默认 PostgreSQL。`preflight` 和 `archive` 不依赖该入口。工作树入口按项目顺序执行类型检查、单元测试和端到端测试。保留各工具输出，汇总整体状态和退出码，前序失败时后续阶段跳过。只在可信源码和隔离测试环境使用。
- `archive` 单独封包，明确跳过测试。`all` 在检查前后均核对预期 HEAD 和工作树清洁状态，全部通过后封包，并对归档实际内容再独立扫描。任一步失败均返回非零。失败时目录中可能仍有先前成功的同名产物。
- 用 `node --test tests/release.test.ts` 离线验证封包行为。测试在本树 .local 下创建临时仓库。

归档仅含指定提交的普通文件，使用 git archive 和 gzip -n。相同 Ubuntu 工具链下可重复生成。发布到本树 .local/release 前校验 gzip 完整性、tar 成员、Git 对象内容及权限。用 `tar -xzf` 在空目录解压，包内可执行文件必须为 0755，普通用户在 umask 077 下解包后只要求所有者可执行。校验文件含完整提交标识及 SHA256，不提供签名。

仅允许 scripts/release.py 中 SOURCE_SUFFIXES 列出的源码和文档后缀，以及 PROJECT_FILES 中的项目文件。YAML 仅允许根目录的 compose.yaml、compose.local.yaml、compose.image.yaml、orca.yaml 和 pnpm-lock.yaml。SQL 仅允许 server/schema.sql，JSON 仅允许根目录 package.json 和 tsconfig.json。PNG 和 GIF 仅允许 `docs/images/home.png`、`docs/images/workspace.png`、`docs/images/manual-home.png`、`docs/images/approved-workspace.png`、`docs/images/manual-version.png` 和 `docs/images/walkthrough.gif`。替换截图、动图或离线 HTML 示例时使用空白工作区和虚构数据，人工检查画面、元数据和文件内容。浏览器会话导出、.tgz 等数据文件不得入包。新增格式需复核并更新允许范围。拒绝链接、子模块、常见运行数据和私有路径。.env 系列仅允许根目录 .env.example 模板。内容检查覆盖常见密钥前缀、私钥头和部分凭据赋值格式，无法识别任意私人材料或编码后的密钥。交付前仍需人工复核提交清单。命令不会上传或推送。
