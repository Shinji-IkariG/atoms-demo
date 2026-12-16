import "./build-milestones.css";

const labels = new Map([
  ["discovery", "理解需求"],
  ["design", "设计方案"],
  ["compose", "编写应用"],
  ["review", "检查应用"],
  ["repair", "修正问题"],
]);

// Only mount for a running job. Stage events contain no terminal status.
export function BuildMilestones({ stages, active = true }: { stages: string[], active?: boolean }) {
  let previousStage: string | undefined;
  const entries = stages.map((stage, index) => {
    if (index > 0 && stage !== stages[index - 1]) previousStage = stages[index - 1];
    const label = labels.get(stage);
    if (!label || stage === stages[index + 1]) return null;
    const current = active && index === stages.length - 1;
    return (
      <li key={index} aria-current={current ? "step" : undefined}>
        {current && "正在"}{label}{stage === "review" && previousStage === "repair" && "（修正后）"}
      </li>
    );
  });

  return entries.some(Boolean) ? (
    <ol className="build-milestones" aria-label="构建阶段" aria-live="polite">
      {entries}
    </ol>
  ) : null;
}
