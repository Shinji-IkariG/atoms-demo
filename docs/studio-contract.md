# 组合式内容运营能力

实际生成时，模型根据已确认需求选取合适的业务能力，并生成不同的工作区配置与业务内容。非匹配类使用自由构建。仅适用简体中文、多种内容的创作、保存和运营。单一编辑、纯排期和有不支持硬性要求的产品走其他路径。禁止把用户输入插到代码或 HTML 字符串内。每次应用内生成独立授权。

## 接口

各文件 bridge/studio/NAME.js 为一个完整的普通 JS 函数声明 function NAME(s) { ... }。无 import、export、立即执行、外部依赖、弹窗、网络、下载、inline 事件、eval、innerHTML 拼入内容或 CSS 动态注入。由构建器拼在严格 IIFE 内。界面函数接受对象 s，基础组件函数见下。只往 s.main 追加 DOM，重绘时由宿主清空整块。不能捕获其他模块名或访问宿主。若模块有专用样式，可同时提交 NAME.css，样式只限自己的 .st-NAME 内。页面主块的类 .st-NAME 由宿主提供。共享样式包括 .panel .grid (自适应列) .row (可换行) .stack .muted .eyebrow .stat .empty .pill .primary .secondary .danger .toolbar .list .split (窄屏单列) .card .notice。窄屏 320px 起，不能有横向滚动，按钮用具体中文。输入应有 label，不要 placeholder 充当 label。

s.cfg 为只读模型配置 {title,subtitle,entity,focus,topics:string[],channels:string[],formats:Format[],ai:boolean,calendar:boolean,insights:boolean,accent:string}。entity 是客户的称谓如品牌。focus 是业务目标一句话，topics 是建议选题方向不是事实，渠道为字符串。Format 为 {id:'article'|'graphic'|'script'|'video'|'campaign'|'social',label:string,hint:string,instruction:string}。只显示已选格式，不承诺真实媒体或发布。agenda 聚合任务按本地时间，只有 calendar 时可见。insights 开启人工证据。

s.db 只读快照 {brands:Brand[],docs:Doc[],tasks:Task[],signals:Signal[],active:string}，所有字段在首次打开有空值。s.brand 为当前 Brand 或 null；s.docs / s.tasks / s.signals 三个数组已按当前 brandId 过滤。不要展示或修改其他品牌数据。Brand={id,name,audience,facts,voice,updated:number}。Doc={id,brandId,format,title,brief,text,status:'draft'|'approved',updated:number}。format 为格式 id。Task={id,brandId,docId,title,text,channel,at,status:'planned'|'done',updated:number}，at 为本地 YYYY-MM-DDTHH:mm 字符串，title,text 是安排时的快照。Signal={id,brandId,question,source,note,date,mentioned:boolean}，date 本地 YYYY-MM-DD。其余字段均字符串。id 用 s.uid()，时间戳 Date.now()。持久化总计约 95 KB，保存只可通过 s.commit(nextDb,successText) 返回 boolean，true 更新 s.db 不自动重绘，false 不改状态且显示错误，调用时深浅复制保留其他字段，不可原地修改。成功后主动 s.go 或 s.refresh()。储存出错不丢表单。

导航 s.go(page,params={}) 返回 boolean，处理未提交修改提醒。可用页面 'overview' 概览、'brands' 资料、'compose' 创作、'library' 内容库、'calendar' 营销日历、'insights' 证据。s.page 与只读 s.params，支持 brands {brandId} 编辑或 {create:true} 新建，compose {docId} 打开记录 / {format,brief,title,text} 新建预填稿，library {docId} 定位，calendar {date,docId,taskId} 分别定位某天、新建排期、改期。compose 与 calendar/insights 页面要求有已选客户，宿主负责空引导。s.refresh() 重新绘制同页，s.markDirty(boolean) 当前表单脏标记，成功提交后先清除。s.live() 返回当前渲染有效性，s.onLeave(fn) 离开页面清理资源。s.notify(text,kind='info') kind='error' 为错误。s.today() 设备本地 YYYY-MM-DD；s.fmt(id) 返回 Format（未知回退第一项）。s.share(text) 提供手工复制文本框。s.confirm(message,action) 显示页面内确认，用户同意后执行 action。

s.el(tag,attrs={},...children) -> HTMLElement，attrs 是属性键值对，class、type、id、aria-* 等标准属性，布尔属性 true 存在 false 略过，value 在孩子插入后赋值，onClick/onInput/onChange/onSubmit 等函数用 addEventListener。children 可为 string / number / Node / null / false / 嵌套数组，文本只用 textContent。s.btn(label,handler,className='secondary',attrs={}) 返回 button type=button，handler 接受事件；s.field(label,element,help='') 返回包住控件的 label。s.empty(title,description,actionNode?) 返回 DOM。通用文件由集成负责人实现。模块函数不要再次挂全局监听器。

正文编辑器统一为可编辑的纯文本。s.media(formatId,title,text) 返回独立预览 DOM（图文排版 / 分镜播放 / 文章预览），离开时停止。s.assist({format:Format,source:()=>string,accept:(text:string)=>void,revision:()=>number,busy:(yes:boolean)=>void}) 返回 DOM 节点。source 动态构造本次可见素材，用户操作后同步调用 s.assist 下发的 AI；revision 任意输入包括人工编辑变化自增，busy 只锁请求相关按钮。AI 返回值必须进入独立候选草稿，经用户主动接纳后交给 accept 填入正文，永不自动保存。模块未启用 AI 时 s.assist 返回空片段，离线支持纯手写。实体隔离、无事实占位、无自动外发。所有 JavaScript 源码 UTF-16 合计不超过 124000，css 目标 21000。
