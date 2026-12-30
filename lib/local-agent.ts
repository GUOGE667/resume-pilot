import { evidenceLabels, matchSkill, metricQuestion, type JobRequirement } from "./job-match.ts";
import { checkResumeContent } from "./resume-feedback.ts";
import type { LibraryResult } from "./experience-library.ts";
import { collectAdaptiveVotes, collectVotes, type Vote } from "./order-vote.ts";

export type Action = "action" | "method" | "result" | "verify" | "skip";
export type AgentStep = { tool: string; observation: string; ms?:number; kind?: "choice"|"tool"|"auto" };
export type ModelTrace = { state:"运行中"|"已完成"|"已取消"|"超时"|"失败"; steps:AgentStep[]; ms:number };
export type Decision = { task: string; choices: string[] };
export type Choose = (decision: Decision) => Promise<number>;
export type AgentResult = { question: string; steps: AgentStep[]; vote?:Vote } & (
  {action:Action} | {action:"review"; options:{action:Action;question:string}[]}
);

const prompts = {
  action: "你亲自做了哪一步？请描述一项具体操作和对应的交付物。",
  method: "你选了什么方法？哪一个限制让你做出这个选择？",
  result: "你怎样验证结果？可以写下验收方式、测试用例或真实数据。",
  verify: "两处原文有出入。请核对时间和分工，再回到相应经历修正原文。",
  skip: "如果没有实际做过，可以跳过，不必把学习计划写成已完成的项目。",
};
export const actions = {
  action:"追问本人做过的具体工作", method:"追问技术选型与方法",
  result:"追问结果与验证方式", verify:"核对冲突原文", skip:"停止追问，保留现状",
};

// The model receives only the current skill, grade and bounded observations.
// Tool arguments come from this closure, never from model-generated text.
export async function runLocalAgent(item: JobRequirement, choose: Choose, signal: AbortSignal,
  report: (steps: AgentStep[]) => void = () => {}, library?: LibraryResult | null,
  mode:"single"|"vote"|"adaptive"="single"): Promise<AgentResult> {
  const steps: AgentStep[] = [];
  const record = (tool: string, observation: string, timing?:Pick<AgentStep,"ms"|"kind">) => {
    steps.push({tool,observation,...timing});
    report([...steps]);
  };
  // Diagnostics never become part of model input.
  const observations = () => steps.slice(1).filter(s=>s.kind!=="choice" && s.kind!=="auto").map(s=>s.observation).join("。");
  const ask = async (tool:string,task: string, choices: string[]) => {
    signal.throwIfAborted();
    const start = performance.now();
    const index = await choose({task,choices});
    signal.throwIfAborted();
    if (!Number.isInteger(index) || index < 0 || index >= choices.length) throw new Error("模型选择无效");
    const single = choices.length===1;
    record(single ? "唯一选项" : tool,choices[index],{kind:single ? "auto" : "choice",ms:performance.now()-start});
    return index;
  };
  const current = item.level === "practice" && !library?.currentMismatch;
  const previous = current ? undefined :
    library?.facts.find(hit=>!hit.current && hit.kind !== "review" && hit.level==="practice");
  const advice = library?.advice[0];
  const source = current ? item.evidence : previous ?
    matchSkill(item.label,{section:"项目经历",excerpt:previous.text}).evidence : null;
  const questionFor = (action:Action)=>{
    const cite = previous && !["skip","verify"].includes(action)
      ? "请先核对「" + previous.source + "」中的经历是否适用于当前岗位。" : "";
    const prompt = action === "result" && source?.metric ? metricQuestion : prompts[action];
    return item.label + " · " + cite + prompt;
  };
  let vote: Vote | undefined;
  const finish = (action: Action): AgentResult => {
    record("结束", actions[action]);
    return {action, question:questionFor(action), steps,...(vote ? {vote} : {})};
  };
  record("检索依据", item.label + " · " + evidenceLabels[item.level]);
  if (item.level === "negative") return finish("skip");
  if (item.level === "conflict") return finish("verify");
  if (library?.taskMissing) {
    record("核对岗位任务","任务证据不足，停止引用和追问");
    return finish("skip");
  }

  // Pass only derived categories to Qwen. User-controlled source names, quotes and
  // interview notes stay outside the prompt, even if they contain instructions.
  if (previous) record("检索经历库","历史版本有相关实践原句，需本人核实");
  if (advice) {
    const theme = /验收|指标|结果|量化|数据|效果/.test(advice.text) ? "验证结果"
      : /方案|取舍|方法|技术/.test(advice.text) ? "技术方法" : "个人行动";
    record("复盘建议","可关注" + theme + "，仅供参考");
  }
  const quote = source?.metric?.quote ?? source?.excerpt ?? "";
  const tools = new Map<string, () => string>();
  const gaps = new Set<Action>();
  if (quote.length >= 10 && (item.level === "practice" || previous)) {
    tools.set("检查行动和结果", () => {
      const check = checkResumeContent({section:"project",content:quote});
      for (const {issue} of check.findings) {
        if (issue.includes("结果")) gaps.add("result");
        else if (issue.includes("方法")) gaps.add("method");
        else gaps.add("action");
      }
      if (!gaps.size && source?.metric) {
        gaps.add("result");
        return "已有量化结果，需核对测量方式和比较基准";
      }
      return check.findings.map(f=>f.issue).join("、") || "原句有行动、方法与结果线索";
    });
  }
  if (previous) tools.set("核对经历来源", () => previous.kind === "project" ? "历史项目 · 待本人核实" : "历史实习 · 待本人核实");
  else if (item.evidence) tools.set("核对经历来源", () => item.evidence!.section + " · " + evidenceLabels[item.level]);
  tools.set("检查岗位要求", () => item.label + " · " + (current ? "核实实践细节" : "先确认是否实际做过"));
  const prefix = "技能：" + item.label + "。简历：" + evidenceLabels[item.level] + "。";
  // Each inspection is consumed once. Up to two inspections + one question.
  for (let round = 0; round < 2 && tools.size; round++) {
    const available = [...tools.keys()];
    if (round > 0) available.push("结束检查，选择追问");
    const index = await ask("选择工具",prefix + observations() + " 选择最有用的检查。",available);
    const tool = available[index];
    const inspect = tools.get(tool);
    if (!inspect) { record("模型选择",tool); break; }
    const start = performance.now();
    record(tool,inspect(),{kind:"tool",ms:performance.now()-start});
    tools.delete(tool);
  }
  const allowed: Action[] = item.level === "practice" || previous ? ["result","method","action"] : ["action","skip"];
  // Freeze the prompt before collecting ballots. Earlier votes must never become observations.
  const task = prefix + observations() + " 选择下一步。优先追问缺少的信息，不能假设有实践。";
  let proposal:Action;
  if (mode!=="single") {
    const collect = mode==="adaptive" ? collectAdaptiveVotes : collectVotes;
    vote = await collect(allowed,(order,n,total)=>ask("追问投票 "+n+"/"+total,task,order.map(a=>actions[a])),signal);
    signal.throwIfAborted();
    if (vote.stop && vote.stop!=="complete") {
      record("提前停止",vote.stop==="majority" ? "已达到完整投票的过半门槛" : "余票不足以使任一动作过半");
    }
    if (!vote.winner) {
      record("结束","没有动作获得过半票，等待本人选择");
      return {action:"review",question:"",steps,vote,options:allowed.map(action=>({action,question:questionFor(action)}))};
    }
    proposal = vote.winner;
    record("过半票",actions[proposal]);
  } else {
    proposal = allowed[await ask("选择追问",task,allowed.map(a=>actions[a]))];
  }
  if (gaps.size && !gaps.has(proposal)) {
    record("核对模型选择", source?.metric && gaps.has("result")
      ? "已有量化结果，优先核实测量方式" : actions[proposal] + "与已发现的缺口不符，优先补缺");
    return finish([...gaps][0]);
  }
  return finish(proposal);
}
