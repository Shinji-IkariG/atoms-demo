// Only prompt goes to the generator. Keep the examples and failure criteria blind.
type TransferScenario = {
  prompt: string
  scope: 'platform' | 'focused'
  journey: string[]
  counterexample: string
}

export const transferScenarios = {
  theatre: {
    prompt: '剧场巡演要按场次把布景交付和拆台任务关联起来。交付后才能接手拆台，换组时保留交接记录，各组能查自己的待办。',
    scope: 'platform',
    journey: [
      '午场和晚场各建一套雪景，尝试接手晚场拆台，应提示尚未交付。',
      '仅交付午场，甲组接手再转乙组，核对两组待办分别为零和一。',
      '乙组完成后重开午场，核对甲转乙记录和完成状态，晚场仍未交付。',
    ],
    counterexample: '换组复制出第二条任务，乙组完成后甲组仍有待办。',
  },
  observatory: {
    prompt: '天文台开放夜需要把望远镜预约和时段名额联动，每台每时段限两人，确认时占位，取消可再约。',
    scope: 'platform',
    journey: [
      '为一号镜八点确认两人，再确认第三人应被拒绝，九点和二号镜八点仍各余两位。',
      '取消第一笔后再尝试取消同一笔，余位仍为一。补入第三人，重开核对余位为零。',
    ],
    counterexample: '重复取消释放两个名额，最终同台同时段可确认三人。',
  },
  museum: {
    prompt: '馆藏外借工作台要按藏品关联出借审批和归还报表。归还后可归档，当前在外数量和历年借出次数都要能查。',
    scope: 'platform',
    journey: [
      '为同名的两件陶片分别申请，批准并借出其中一件，核对在外一件、当年借出一次。',
      '归还并归档该笔，重开报表，在外为零、当年仍为一次，另一件仍待审批。',
    ],
    counterexample: '报表只统计未归档记录，归档后当年借出次数也清零。',
  },
  ecology: {
    prompt: '湿地调查工作台支持粘贴 CSV 或 JSON 数组录入样方编号和株数，按批审核，关联到样方汇总报表。株数必填，零株有效。',
    scope: 'platform',
    journey: [
      '粘贴 CSV「plot,count\nA,0\nB,3」并审核，核对 A 显示零、B 显示三。',
      '粘贴 [{"plot":"B","count":2},{"plot":"A"}]，缺值应阻止审核，B 仍为三。',
      '补 A 为一后审核，重开核对 A 为一、B 为五，两批均可查。',
    ],
    counterexample: '缺失株数被当成零，导致未完成的调查进入汇总。',
  },
  lyrics: {
    prompt: '做个民歌采录工作台，把每段唱词关联到 AI 生成的白话释义草稿，人工审核保存后可按曲目回看，也能手写释义。',
    scope: 'platform',
    journey: [
      '录入两首同名曲，分别填入“月照溪”和“风过桥”，为前者手写“溪上月色”并保存。',
      '在第二首查看生成确认框，核对只含第二段唱词后取消，手写“桥上有风”并审核保存。',
      '重开两曲，核对释义各自保留。若有模拟返回值，检查未采纳的草稿不覆盖已存释义。',
    ],
    counterexample: '取消生成后无法继续手写，或自动用返回文本替换已审释义。',
  },
  rhythm: {
    prompt: '做一个民歌节奏小游戏。按屏幕给出的四拍顺序点鼓和铃，错一拍就清空本轮，全对加一分，可重新开始。',
    scope: 'focused',
    journey: [
      '照提示点对前三拍，第四拍故意点另一种乐器，核对进度归零且得分不变。',
      '按新提示完整点对四拍，核对只加一分，重新开始后得分和进度均为零。',
    ],
    counterexample: '必须先建曲目或请求 AI 生成才能开始第一轮。',
  },
} satisfies Record<string, TransferScenario>
