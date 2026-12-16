import { agentBuild, type AgentBrief } from '../../shared/contracts.ts'
import { compileStudio } from './compile.ts'
import { studioScenario } from './witness.ts'
import type { Selection } from './selection.ts'
import { validateFiles } from '../../server/validate.ts'

export function studioBuild(choice:Selection, previous=false) {
  const {studio:c,topicsDesk}=choice
  const types = c.formats.map(f=>f.label).join('、')
  const display = c.formats.some(f=>['graphic','video','script'].includes(f.id))
  const multiple = c.formats.length>1
  const timed = c.formats.some(f=>f.id==='video' || f.id==='script')
  const who = c.entity
  const ai = c.ai ? {
    purpose:'根据当前创作要求和选择的材料，按不同体裁起草候选内容。逐次确认后生成。',
    input:'当前显示的指令与逐字可核对的素材。'+who+'资料由用户主动勾选，未选的记录不会发送。',
    output:'单独展示可修改的候选稿。采纳只替换正在编辑的文字，保存或审定由用户决定。',
  } : null
  const files=compileStudio(c,topicsDesk)
  const architecture={
    audience:who+'内容策划、撰稿与审核人员',
    modules:[
      who+'档案 · 为不同对象维护受众、事实和表达风格，切换后只查看其关联资料。',
      ...(topicsDesk?['选题库 · 用问题、搜索意图、核心回答与来源组织多个衍生稿。']:[]),
      '创作中心 · 按'+(types.length<=118?types:'不同体裁')+'分别组织写作字段和预览。',
      '内容库 · 检索、继续编辑、审定、复制正文，保留不同体裁和上下游关联。',
      ...(c.calendar?['营销日历 · 从审定稿安排时间、渠道，按周查看文案快照，支持改期、手工完成、记录结果与恢复。']:[]),
      ...(c.insights?['提及观察 · 手工记录回答，按来源和日期筛选，比较本周及上周提及率，从记录继续写稿。']:[]),
    ],
    flow:who+'档案 → '+(topicsDesk?'选题与依据 → ':'')+(c.ai?'手写或确认生成 → 校对采纳 → ':'撰写 → ')+
      '保存草稿或审定入库'+(multiple?' → 衍生新稿':'')+(c.calendar?' → 按渠道排期 → 人工完成':''),
    ai,recovery:'保留可编辑内容。'+(c.ai?'生成取消或失败时仍可手写。':'')+'保存失败时先保留文字，再精简或重试。',
  }
  validateFiles(files,architecture)
  const blueprint={
    goal:c.focus, architecture, questions:[],
    steps:[
      '在概览新建'+who+'，填写受众和可核实的资料。',
      ...(topicsDesk?['记录用户问题和依据，选择一种体裁带入创作。']:[]),
      (c.ai?'核对材料，按需生成并采纳候选稿，或直接手写。':'手动撰写。')+'按体裁补充要求，在预览区对照正文。',
      '保存草稿，重新打开编辑。' + (multiple?'审定入库后可以复用到其他体裁。':'确认后审定入库。'),
      ...(c.calendar?['在详情中加入日历，核对时间、渠道和快照。到期手工执行，回到日历标记完成并记录结果。']:[]),
      ...(c.insights?['录入真实回答和提及情况，按日期与来源筛选，核对本周和上周的样本及提及率。']:[]),
    ],
    storage:who+'档案、已保存稿件'+(topicsDesk?'、选题':'')+(c.calendar?'、日历安排、稿件快照与执行结果':'')+(c.insights?'、提及观察':'')+
      '在在线项目各版本间共享。未保存的候选稿不会入库。离线副本从空记录开始，单独保存。',
    checks:[
      '新建两个'+who+'，分别保存同名稿件，切换和重开后只显示对应记录。',
      ...(topicsDesk?['从同一问题创建两份不同稿件，回到选题查看关联及来源。']:[]),
      ...(c.ai?['核对生成材料后取消一次，确认原文仍在。再次授权后修改候选稿、采纳并保存，检查库中的手改结果。']:[]),
      timed
        ? (multiple?'将一篇稿件转成':'新建一份') + (c.formats.some(f=>f.id==='script')?'脚本':'分镜') + '，两镜分别设置 3 秒、4 秒，再把第一镜改为 6 秒。核对总时长从 7 秒变成 10 秒。'+ (multiple?'重开后分别核对原稿与衍生稿。':'保存后重开，核对分镜时长。')
        : multiple ? '把一篇稿件转作另一种体裁并保存，原稿与衍生稿能分别访问。' : '修改一篇稿件并保存，重开后应看到最新的正文。',
      ...(c.calendar?['从已审稿创建排期并查看本周。改动原稿后改期，核对文案快照仍为原文，填写执行结果后重开，核对结果和待办数。']:[]),
      ...(c.insights?['手工记录上周 4 条回答中提及 1 次、本周 4 条中提及 3 次，核对相差 50 个百分点。缩小日期范围后按样本重算。']:[]),
    ],
    limits:[
      ...(display?['图文与分镜来自本地文字排版和预演，不会生成真实图片、音轨或视频文件。']:[]),
      ...(c.calendar?['日历按设备本地时间管理。没有自动执行或外部发布。']:[]),
      '不联网检索或监测实时排名。'+(c.ai?'离线版手写可用，生成需要在线工作区逐次授权。':''),
    ],
  }
  return agentBuild.parse({title:c.title,blueprint,files,scenario:studioScenario(),
    notes:(previous?'已更新':'已生成')+' '+c.formats.length+' 种创作流程。先在概览选择'+who+
      (topicsDesk?'，再从选题库进入创作。':'，再进入创作。')+(c.calendar?'审定稿件后可安排日期和渠道，需人工执行。':''),
    suggestions:[{label:'增加批量筛选',instruction:'在内容库为已保存稿件增加按更新时间范围筛选的控件，并显示过滤前后的条数。'},
      ...(c.calendar?[{label:'按渠道筛选排期',instruction:'在营销日历中增加按渠道筛选的控件，保留本周视图、改期、完成和执行记录。'}]:[])]})
}

// Existing files without a known component fingerprint always use the incremental code path.
export function isLargeEdit(brief:AgentBrief) {
  return !!brief.current && Object.values(brief.current).reduce((n,s)=>n+s.length,0)>28_000
}
