import './idea-starters.css'

const ideas = [
  {
    label:'读书会报名',
    prompt:'给社区读书会做个报名工作台。我们每周有好几场读书会，名额可以分别设置。满员后按报名先后排候补，有人取消时自动让最早的候补转正。现场只能给正式参加的人签到，想随时知道各场到场人数。只给店员用，不发通知。',
  },
  {
    label:'器材借还',
    prompt:'给活动中心做一个器材借还台。按品类管理不同数量的器材，借出时不能超量。同一笔借用可以分批归还，损坏的送修，修复后再回到可借库存。能随时查到谁还欠哪些器材，刷新后继续操作。',
  },
  {
    label: '接星星小游戏',
    prompt: '做一个接星星小游戏，用手指拖动或按左右方向键移动小篮子。接住一颗加一分，漏掉三颗就结束，显示得分并能再玩一局。',
  },
]

export function IdeaStarters({ onPick, disabled }: { onPick: (prompt: string) => void, disabled: boolean }) {
  return (
    <div className="idea-starters" role="group" aria-label="点击填入示例需求">
      {ideas.map(({ label, prompt }) => (
        <button key={label} type="button" disabled={disabled} onClick={() => onPick(prompt)}>
          {label}
        </button>
      ))}
    </div>
  )
}
