import './idea-starters.css'

const ideas = [
  {
    label: '品牌内容日历',
    prompt: '我给多个品牌客户做内容营销，想按客户分别写图文稿和短视频脚本。把稿件排进日历后，给负责人生成发布待办。改期时同步更新待办，标记已发布后能在日历里看到进度。',
  },
  {
    label: '设备派工与验收',
    prompt: '帮我管理设备报修。登记设备和故障后派给维修师傅，师傅填完维修记录就转到待验收。验收通过才关单，没通过要带着原因退回原师傅的待办，修好后能再次提交。',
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
