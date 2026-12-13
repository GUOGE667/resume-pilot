import { evidenceLabels, type JobRequirement } from "./job-match.ts";
import { checkResumeContent } from "./resume-feedback.ts";

type Action = "action" | "method" | "result" | "verify" | "skip";
export type AgentStep = { tool: string; observation: string };
export type Decision = { task: string; choices: string[] };
export type Choose = (decision: Decision) => Promise<number>;
export type AgentResult = { question: string; steps: AgentStep[]; action: Action };

const prompts = {
  action: "你亲自做了哪一步？请描述一项具体操作和对应的交付物。",
  method: "你选了什么方法？哪一个限制让你做出这个选择？",
  result: "你怎样验证结果？可以写下验收方式、测试用例或真实数据。",
  verify: "两处原文有出入。请核对时间和分工，再回到相应经历修正原文。",
  skip: "如果没有实际做过，可以跳过，不必把学习计划写成已完成的项目。",
};
const actions = {
  action:"追问本人做过的具体工作", method:"追问技术选型与方法",
  result:"追问结果与验证方式", verify:"核对冲突原文", skip:"停止追问，保留现状",
};

// The model receives only the current skill, grade and bounded observations.
// Tool arguments come from this closure, never from model-generated text.
export async function runLocalAgent(item: JobRequirement, choose: Choose, signal: AbortSignal,
  report: (steps: AgentStep[]) => void = () => {}): Promise<AgentResult> {
  const steps: AgentStep[] = [];
  const record = (tool: string, observation: string) => {
    steps.push({tool,observation});
    report([...steps]);
  };
  const ask = async (task: string, choices: string[]) => {
    signal.throwIfAborted();
    const index = await choose({task,choices});
    signal.throwIfAborted();
    if (!Number.isInteger(index) || index < 0 || index >= choices.length) throw new Error("模型选择无效");
    return index;
  };
  const finish = (action: Action): AgentResult => {
    record("结束", actions[action]);
    return {action, question:item.label + " · " + prompts[action], steps};
  };
  record("检索依据", item.label + " · " + evidenceLabels[item.level]);
  if (item.level === "negative") return finish("skip");
  if (item.level === "conflict") return finish("verify");

  const quote = item.evidence?.excerpt ?? "";
  const tools = new Map<string, () => string>();
  const gaps = new Set<Action>();
  if (quote.length >= 10 && item.level === "practice") {
    tools.set("检查行动和结果", () => {
      const check = checkResumeContent({section:"project",content:quote});
      for (const {issue} of check.findings) {
        if (issue.includes("结果")) gaps.add("result");
        else if (issue.includes("方法")) gaps.add("method");
        else gaps.add("action");
      }
      return check.findings.map(f=>f.issue).join("、") || "原句有行动、方法与结果线索";
    });
  }
  if (quote) tools.set("核对经历来源", () => item.evidence!.section + " · " + evidenceLabels[item.level]);
  tools.set("检查岗位要求", () => item.label + " · " + (item.level === "practice" ? "核实实践细节" : "先确认是否实际做过"));
  const prefix = "技能：" + item.label + "。简历：" + evidenceLabels[item.level] + "。";
  // Each inspection is consumed once. Up to two inspections + one question.
  for (let round = 0; round < 2 && tools.size; round++) {
    const available = [...tools.keys()];
    if (round > 0) available.push("结束检查，选择追问");
    const index = await ask(prefix + steps.slice(1).map(s=>s.observation).join("。") + " 选择最有用的检查。",available);
    const tool = available[index];
    const inspect = tools.get(tool);
    if (!inspect) { record("模型选择",tool); break; }
    record(tool,inspect());
    tools.delete(tool);
  }
  const allowed: Action[] = item.level === "practice" ? ["result","method","action"] : ["action","skip"];
  const decision = await ask(prefix + steps.slice(1).map(s=>s.observation).join("。") + " 选择下一步。优先追问缺少的信息，不能假设有实践。",
    allowed.map(a=>actions[a]));
  const proposal = allowed[decision];
  if (gaps.size && !gaps.has(proposal)) {
    record("核对模型选择", actions[proposal] + "与已发现的缺口不符，优先补缺");
    return finish([...gaps][0]);
  }
  return finish(proposal);
}
