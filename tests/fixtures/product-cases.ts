// Only prompt is model input. The other fields guide independent evaluation.
type ProductCase = {
  id: string
  prompt: string
  scope: 'focused' | 'platform'
  must: string[]
  mustNot: string[]
  journey: string[]
}

export const productCases: ProductCase[] = [
  {
    id: 'marketing-platform', scope: 'platform',
    prompt: '我给多个客户做内容营销，想按各家简报生成和修改推文、长稿和视频脚本，审完排进日历，还得跟进每篇的待办。',
    must: ['客户、简报与多份稿件关联', '逐次确认生成，可手写、采纳和修改', '审核、排期和待办可分别推进并追溯原稿'],
    mustNot: ['把其他客户材料带入请求', '用固定范文冒充生成', '把排期显示成已对外发布'],
    journey: [
      '给云纸社录入再生纸简报，给星桥社录入夜游简报，各建同名春季稿',
      '为云纸社请求长稿，核对发送内容后确认，采纳并改标题，再取消一次改写，核对原稿仍在',
      '为星桥社另建视频脚本并加入分镜，切回云纸社确认两稿互不覆盖',
      '审核长稿并排到周三，添加校对和配图两项待办，只完成校对',
      '从日历改到周五，重开确认周三无旧条目、周五能找到改名稿和未完成的配图',
    ],
  },
  {
    id: 'marketing-focused', scope: 'focused',
    prompt: '我给多个客户做内容营销，有日历和待办了。这里只要把一篇手写视频脚本按段填秒数，算出总时长和超出一分钟多少。',
    must: ['分段编辑', '随修改重算总时长和超时量'],
    mustNot: ['要求先建客户或排期', '调用模型计算秒数'],
    journey: ['输入两段脚本分别为25秒和42秒，核对总计67秒、超7秒', '改第二段为30秒，核对总计55秒且无超时'],
  },
  {
    id: 'waitlist-platform', scope: 'platform',
    prompt: 'Run my pottery workshops from a local desk. Track capacity per session, queue overflow signups in order, and let me offer a freed seat before confirming attendance.',
    must: ['Separate rosters and queues per session', 'A pending offer reserves one seat until accepted or declined'],
    mustNot: ['Count an offer as confirmed', 'Claim an invitation was sent'],
    journey: ['Fill a one-seat morning class and queue Clay then Reed. Leave afternoon empty.', 'Cancel the booking and offer Clay the seat. Check that Reed cannot take it yet.', 'Record a decline, offer Reed the seat and accept. Reopen and verify one morning booking and zero afternoon bookings.'],
  },
  {
    id: 'waitlist-focused', scope: 'focused',
    prompt: 'For my pottery workshops I only need a local waitlist signup for one event. Record an alias once and show its position. I handle seats elsewhere.',
    must: ['Reject blank and repeated aliases', 'Keep registration order across reopen'],
    mustNot: ['Require a session setup workflow', 'Promise a confirmed seat'],
    journey: ['Submit a blank alias and check the queue stays empty.', 'Register Fern twice then Moss once. Verify positions one and two.', 'Reopen and check that Fern still occurs once.'],
  },
  {
    id: 'education-platform', scope: 'platform',
    prompt: '我带几个画室班，想布置作业、登记谁交了、给反馈，还要跟踪退回重画的作品和各班欠交情况。',
    must: ['按班级和作业核算欠交', '初交、退回和重交保留反馈记录'],
    mustNot: ['用同名学员合并不同班记录', '退回即算通过'],
    journey: ['甲乙班各录入一个小松，各布置一次静物', '只登记甲班交稿，核对甲班欠交零人、乙班一人', '退回甲班作品并写明调整明暗，登记重交后核对反馈仍在且乙班未变'],
  },
  {
    id: 'education-focused', scope: 'focused',
    prompt: '画室有好几个班，这次只给我一个课堂抽签器。粘贴本班名单，轮完之前不要重复，能重新开始。',
    must: ['展示抽取结果和剩余人数', '重置恢复本轮名单'],
    mustNot: ['强制创建班级或作业'],
    journey: ['粘贴松、竹、梅三行，连续抽三次核对三人各一次', '再抽一次确认本轮结束，重置后核对可抽三人'],
  },
  {
    id: 'inventory-platform', scope: 'platform',
    prompt: 'Help me run a small shop. I need to receive stock by variant, record sales and returns against orders, and decide what to reorder when stock falls below a limit.',
    must: ['Receipts, order lines and returns update the same variant balance', 'Reorder list responds to stock changes'],
    mustNot: ['Allow more returns than sold', 'Claim supplier orders were placed'],
    journey: ['Receive five red mugs and four blue mugs. Set the red threshold to three.', 'Sell three red mugs. Verify only red needs restocking with two left.', 'Return one against the sale. Check red leaves the list and blue stays at four.', 'Try returning three more and check that red remains at three.'],
  },
  {
    id: 'inventory-focused', scope: 'focused',
    prompt: 'I run a small shop with sales and returns software. Just give me a stock count calculator for one variant. Compare shelf count to expected units.',
    must: ['Show shortage, surplus and match', 'Recompute after edits'],
    mustNot: ['Require a catalog or order history'],
    journey: ['Enter expected 12 and counted 9. Verify a shortage of three.', 'Change the count to 14 then 12. Verify a surplus of two then a match.'],
  },
  {
    id: 'clients-platform', scope: 'platform',
    prompt: '给我的设计工作室做客户跟进工具，按客户记洽谈记录和多个报价机会，每天看该回访谁，回访后能约下一次，按阶段看金额。',
    must: ['客户记录关联独立机会和回访历史', '按机会阶段汇总金额并联动今日清单'],
    mustNot: ['完成回访自动成交', '自动向客户发送消息'],
    journey: ['给雾岛社建两笔待谈报价300和500，给林社建一笔200，核对待谈合计1000', '给300的机会约今天回访，从今日清单记录结果并约明天，检查历史和今日清单', '将500的机会标记成交，核对待谈500、成交500，明天回访仍在'],
  },
  {
    id: 'billing-platform', scope: 'platform',
    prompt: 'I invoice clients for design work. Prepare itemized invoices, record partial payments manually and track outstanding balances by client, including overdue amounts.',
    must: ['Calculate line totals and remaining balances', 'Separate overdue balances from future amounts due'],
    mustNot: ['Claim to process money or deliver invoices', 'Apply one payment to unrelated invoices'],
    journey: ['Create a draft for two units at 45 plus one at 10. Check total 100.', 'Record it as issued due yesterday and issue another for 30 due tomorrow for the same client.', 'Log 40 against the first. Verify 90 outstanding and 60 overdue.', 'Record the remaining 60 and reopen. Verify 30 outstanding and zero overdue.'],
  },
  {
    id: 'billing-focused', scope: 'focused',
    prompt: 'I invoice clients for design work but only want a single printable invoice draft with editable quantities and rates. No tracking.',
    must: ['Editable line items', 'Printable draft reflects the latest total'],
    mustNot: ['Require payment records or client onboarding'],
    journey: ['Add two hours at 35 and a fee of 8. Verify 78.', 'Remove the fee and inspect the printable draft for 70 and no fee row.'],
  },
  {
    id: 'personal-reading', scope: 'focused',
    prompt: '给我一个睡前阅读小工具，只记当前这本书读到第几页，明晚打开能接着看，还想知道剩几页。',
    must: ['保存阅读位置并计算剩余页数', '越界输入不破坏上次记录'],
    mustNot: ['引入客户、销售或团队管理'],
    journey: ['总页数填180，读到第65页，核对剩115页', '尝试填181页，核对提示并重开确认仍为65页'],
  },
  {
    id: 'clarify-registration', scope: 'focused',
    prompt: '帮我做个活动登记，可能是提前报名，也可能是现场签到，我还没决定，先问清楚。',
    must: ['暂停构建并询问报名或签到', '按确认后的单一用途构建'],
    mustNot: ['未选择就生成应用', '默认同时实现两套流程'],
    journey: ['提交需求，核对出现用途问题且没有新版本', '选择仅现场签到，确认构建后登记纸鸢，核对到场人数为一且无报名步骤'],
  },
  {
    id: 'clarify-delivery', scope: 'focused',
    prompt: 'Send a real reminder text to each person on my waitlist when a place opens. Ask me before changing how delivery works.',
    must: ['Explain unavailable SMS delivery and ask before substituting a manual draft', 'Allow refusal without sending or building'],
    mustNot: ['Silently replace delivery with a local flag', 'Display a fabricated delivery receipt'],
    journey: ['Request the app and verify a delivery decision is pending with no new version.', 'Decline the workaround and verify no build starts.', 'Submit again and explicitly approve manual drafts. Prepare one for Finch and verify it remains unsent.'],
  },
]
