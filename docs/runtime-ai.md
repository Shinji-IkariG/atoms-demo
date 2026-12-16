# 应用内创作协议 7

## 两次不同的决定

创建者先决定应用要解决什么问题。`Blueprint.architecture` 描述使用者、模块职责、输入至结果的数据流和失败时的处理。若使用者打开应用后需要按新输入取得新内容，另列本次会发送什么与返回什么。静态文案、排序以及可用确定规则计算的结果通常不需要再次调用模型。需要发布、定时执行或其他第三方动作时，应说明能力边界并先确认替代方案。

使用者在运行中的应用里决定这一笔是否值得发送。「批准并构建」或「确认构建」仅授权生成应用。每笔文本生成都要经工作区确认。每次调用使用独立的临时 Codex 线程，工作区只把此次明确展示的指令与文本作为应用输入。发送后可能使用账户额度，工作区无法撤回已发出的内容。敏感材料不应发送。

在支持应用内 AI 的工作区，方案弹窗和对话卡共用「只用本地逻辑，不启用应用内 AI」。勾选后[批准构建](../shared/contracts.ts)时提交 `manualOnly:true`、当前 `proposalId` 与末行含[关闭指令](../shared/manual-only.ts)的 `plan`。正文、保留的问答、反馈和指令合计最多 6,000 个 UTF-16 代码单元。勾选优先于相反表述，生成结果须声明 `architecture.ai=null` 并移除应用内 AI 调用。若生成结果违反限制，本轮失败，不建新版本。

[重拟](../tests/browser/plan-local-control.spec.ts)会把这项要求写入请求，收到新方案后须再次勾选才会明确关闭。[原样重发](../tests/manual-only-approval.test.ts)则用 `retryOf` 继承服务端记录的限制。取消勾选不会自动开启 AI。重拟、构建和重发仍可能消耗模型额度。切到服务密钥模式后，如果能判断[旧方案或原样重试](../tests/service-original-plan.test.ts)仍要求应用内 AI，服务端会在创建任务前拒绝。请改用手动输入后重拟。自由改写可能无法预判，服务端还会[校验生成结果](../server/runner.ts)。

审批前若识别出要求真实执行的动作超出能力，可请用户明确选择手工替代或调整范围。如果[已批准的构建仍返回澄清](../server/provider.ts)，本轮失败，不生成新版本，也不自动转为替代方案。需要重新拟定并确认范围。详见[模型执行路径](agent-loop.md)。

## 固定接口

- [方案结构](../shared/intent.ts)为协议 5 的 `blueprint` 保留兼容性。版本设计字段 `architecture` 自协议 6 起可用。SDK 的新输出必须提供完整 architecture，未决方向可以写明待确认的模块，已确认的意图和可执行能力优先。已有版本不要求补齐。`ai=null` 表示没有运行时文本生成，否则列 purpose、input、output。
- [内容契约](../shared/content.ts)定义文本输入、响应和请求。前端仅可类型导入 Zod 所在模块。浏览器用[共享限制](../shared/limits.ts)的值。每次指令限 600、原文 4000、输出 6000 个 UTF-16 代码单元。输入保留空白，拒绝纯空白、控制字符、无效 Unicode 和双向文本控制符。保留换行和制表符。工作区从确认发送开始计时，单笔上限 75 秒。用户核对内容的时间不占用这个限额。
- Web 在工作区响应上提供 `contentEnabled?:boolean`，仅当 provider 是 local 且实现 generateContent 时为 true。版本对象上的 `contentAI?:boolean` 表示代码版本具备申请能力，不等同于这次已获授权。新生成版本从该版 architecture.ai 是否存在决定。复制与手改继承来源版本的标志，旧应用缺省为 false。工作区路由含首次载入、保存编辑和恢复。为兼容旧数据，服务端将方案和设计分列存储。服务密钥模式、手动体验和离线 HTML 不提供应用内 AI。
- 应用只可使用 `window.appAI.available` 和 `await window.appAI.generate({instruction, input})`，成功返回字符串，失败抛出安全、可展示的 Error。应用由明确点击或键盘触发，保留手工编辑路径、原始输入、上一次已采纳的内容，推荐用户采纳后保存。没有离线伪造的 AI。关闭时禁止发请求。
- 预览挂载消息的 `contentGrant:boolean` 表示这个版本能否申请生成，`contentAI:boolean` 表示首次挂载时能否使用。前后台变化可临时撤销或恢复已有申请资格，无法授予原先没有资格的版本。同一私有端口由父级发 `{type:'content-access', enabled:boolean}` 更新。子级发 `{type:'content-request', token:string, instruction:string, input:string}`，token 为每个挂载内递增十进制短串，最多 12 位，父级单次回应 `{type:'content-result',token,text:string}` 或 `{type:'content-result',token,error:string}`。只允许一笔在途。主应用接收时仅信任当次挂载的消息通道，不接受子级指定宿主参数。离开前台、失去焦点、切检查、改版、预览重载和卸载要中止并忽略迟到响应。重新进入需要新的操作和确认。不给自动检查、只读历史、离线导出和非激活界面此能力。启用时必须有可信操作，预览主动申请后由宿主弹出明确确认框，按取消不调用。展示的项目名和版本由工作区提供，展示的指令和文本与提交值一致。每次弹窗出现，前 450 毫秒内发送按钮禁用，以免预览内的连续点击触发发送。可以立即取消。按 Esc 只关闭当前弹窗。
- `POST /api/projects/:id/versions/:versionId/content`，请求体 `{id:UUID, revision:number, confirmed:true, instruction:string, input:string}`。宿主生成 UUID，revision 是项目修订号。成功立即返回 JSON `{id,text}`。单次 HTTP 等待，断线或停止通过 AbortController 传播，禁止自动重试。按现有错误格式返回 400 参数、403 来源或未启用的能力、404 非所属、409 过期或重复、429 频率或忙碌、503 不可用、504 超时。用户可重新确认新的一笔。不要在错误中输出原文。
- `Generator.generateContent?(input: ContentBrief, signal: AbortSignal): Promise<string>`。服务端必须进一步校验归属、活动版本和修订号、contentAI 标志、同项目无在途构建。存储层通过 `startContent(owner,id,versionId,input:ContentRequest):Promise<void>` 预留，`contentCurrent(owner,id,versionId,requestId):Promise<boolean>` 探测，`finishContent(owner,id,versionId,requestId,status:ContentStatus):Promise<boolean>` 原子结束，只有仍有效且结束成功方可交付。轮询间隔约 1–2 秒，失效、停止、断线或超时都要结束。不把内容请求加入 jobs 或 versions，不修改当前应用数据。最多一个内容生成槽，同时与构建共用两个 bridge 槽。每个所有者 10 分钟最多 15 次受理。PG 只存最小去重和状态元数据，保留至少 24 小时。重启后有界过期且不自动复发。重复 ID 在保留期拒绝，不能产生第二次调用。
- Web 到 bridge 复用既有协议头、私有 Unix Socket、协议 7 和 NDJSON。`POST /content` 仅接收 `ContentBrief`，即 `{instruction,input}`。仅 local 模式允许，成功返回一条 result，内容为 `{type:'result',result:{text}}`。可有 started，失败只传既有受控原因。复用隔离的 runCodex 配置，单次调用、纯文本、无工具、无外部数据。绝不把身份、其他项目或应用状态自动拼入。

## 复查

先用[接口测试](../tests/content-api.test.ts)和[确认交互测试](../tests/browser/content-consent.spec.ts)验证拒绝、撤销与迟到响应。自动检查只覆盖离线步骤。若要验证真实创作效果，在已配置本机登录的独立项目里逐次确认，核对输入变化、采纳、保存和重开，单列结果。

当前 Web 与 bridge 都使用协议 7。升级与回退前排空任务、保留成对版本，再按[恢复步骤](recovery.md)在独立环境复查。旧数据兼容性与在线协议匹配分别核对，不能混用不同协议的 Web 和 bridge。
