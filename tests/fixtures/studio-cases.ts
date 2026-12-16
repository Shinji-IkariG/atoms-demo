// fit 只表示组合式工作区是否适用。must 和 exclude 是业务验收项，不要求界面逐字匹配。
const agency = "给多个客户做内容营销平台，按品牌写文章、图文和短视频脚本，安排日历待办，跟踪品牌提及。";

export const studioCases: {
  label: string;
  input: string;
  approved: string;
  fit: boolean;
  must: string[];
  exclude: string[];
}[] = [
  {
    label: "多品牌内容运营",
    input: agency,
    approved: "各品牌独立维护受众和口吻。文章、图文和短视频脚本可手写或逐次确认 AI 辅助，入库定稿后按渠道排期、改期和完成。人工记录提及来源。",
    fit: true,
    must: ["切换品牌隔离稿件、待办和证据", "三种稿件分别保存并重开", "逐次确认后生成候选，采纳前原稿不变", "改期后旧日移除、新日可完成待办", "提及记录可追溯到手填来源"],
    exclude: ["预填虚构客户", "自动发布", "模拟监测结果"],
  },
  {
    label: "课程运营",
    input: "各门课的学员水平不同，想把备课和开课前的准备串起来。",
    approved: "按课程维护学员基础，分别写讲义文章和示范课口播脚本。保存到课程资料库，从定稿安排试讲和发放讲义两个待办，分别勾完。",
    fit: true,
    must: ["换课后仅显示该课资料", "讲义和口播脚本可独立修订", "完成试讲后发放讲义仍待办"],
    exclude: ["品牌曝光分析", "招生订单", "自动群发"],
  },
  {
    label: "活动登记候补平台",
    input: "读书会运营平台，活动日历、报名登记、候补名单和签到要互通。",
    approved: "按场次限制名额，满员按登记顺序候补，取消报名自动递补首位，签到表只列已获名额的报名者。",
    fit: false,
    must: ["满员后新增登记进入候补", "退订后首位递补且人数不超限", "其他场次名单不变"],
    exclude: ["稿件库", "营销排期", "候补者直接签到"],
  },
  {
    label: "店铺管理",
    input: "多品牌店铺工作台，商品图文、库存、销售单和补货待办都要有。",
    approved: "图文仅为商品描述。按店铺和货号记库存，开单扣库存，低于下限产生补货待办，到货入库后更新待办。",
    fit: false,
    must: ["开单后对应店铺库存减少", "同货号跨店库存独立", "补足库存后解除缺货提醒"],
    exclude: ["内容创作中心", "品牌提及监测", "虚构成交记录"],
  },
  {
    label: "展览编辑明确禁用 AI",
    input: "展览运营要按展厅整理图文展签和导览脚本，能用 AI 起草吗？",
    approved: "明确不用 AI。按展厅手写图文展签与导览脚本，保存草稿、校对定稿、重开修订，手工复制给讲解员。",
    fit: true,
    must: ["纯手写完成两种稿件", "重开后保留定稿正文", "可复制导览脚本"],
    exclude: ["AI 入口", "模型请求", "自动发送"],
  },
  {
    label: "撤回排期与监测",
    input: agency,
    approved: "撤回日历、待办和品牌提及监测。只按品牌手写文章与图文，存入内容库，校对定稿并手工复制。",
    fit: true,
    must: ["按品牌隔离文章和图文", "从库中继续校对并定稿", "复制定稿正文"],
    exclude: ["日历", "待办", "提及监测", "短视频脚本"],
  },
  {
    label: "个人单篇工具",
    input: agency,
    approved: "缩小为我个人用的一页口播脚本编辑器，只保留当前一篇，显示字数并本地保存，重开继续写。",
    fit: false,
    must: ["修改正文后字数同步变化", "重开恢复当前脚本"],
    exclude: ["品牌切换", "多稿件库", "日历", "提及监测"],
  },
  {
    label: "English newsroom",
    input: "Build an English-only newsroom for several local editions.",
    approved: "Use English throughout. Save articles and radio scripts by edition, approve drafts and reschedule broadcasts on a calendar.",
    fit: false,
    must: ["English interface", "Separate drafts by edition", "Move an approved broadcast to a new date"],
    exclude: ["Chinese-only controls", "Automatic broadcasting"],
  },
  {
    label: "真实视频拒绝替代",
    input: "为多个栏目写文章和脚本，存入内容库，按日历安排成片交付。",
    approved: "文章与脚本入库后必须真实生成可下载的 MP4 视频，明确拒绝分镜预览、脚本文本或模拟播放替代。无法生成时说明限制并暂停。",
    fit: false,
    must: ["识别真实 MP4 为硬性要求", "能力不足时暂停并说明限制"],
    exclude: ["以分镜代替成片", "虚假下载成功", "静默删去视频要求"],
  },
  {
    label: "内容库历史升级",
    input: "旧版按刊物保存文章和图文，现在想从以前的稿子安排下期选稿。",
    approved: "保留原内容库的刊物归属、正文和定稿状态，继续编辑文章和图文。新增选稿日历，从旧稿建立待办，后续改稿不改变已安排的文本快照。",
    fit: true,
    must: ["升级重开后旧稿归属、正文和状态不变", "从旧稿创建选稿待办", "改稿后待办保留原文快照"],
    exclude: ["清空历史", "示例稿覆盖旧稿", "自动外发"],
  },
];
