import { analyzeJobRequirements, evidenceLabels, metricQuestion, type JobRequirement } from "./job-match.ts";
import { analyzeDraftJobRequirements } from "./version-compare.ts";
import { checkResumeContent } from "./resume-feedback.ts";
import type { ResumeDraft } from "./resume-backup.ts";

export type Destination = { kind: "projects" | "experiences"; index: number };
export function destinations(draft: ResumeDraft) {
  return [
    ...draft.projects.map((entry, index) => ({kind: "projects" as const, index, title: "项目 " + (index+1), name: entry.name})),
    ...draft.experiences.map((entry, index) => ({kind: "experiences" as const, index, title: "实习 " + (index+1), name: entry.company})),
  ];
}

export function nextQuestion(item: JobRequirement) {
  switch (item.level) {
    case "conflict": return "两段描述有出入。请先检查时间、项目和分工，修正不准确的原文。";
    case "negative": return "原文已说明未实践。可以跳过这一项，保留真实情况。";
    case "learning": return "除了学习或计划，你是否完成过相关练习？如果有，写出实际完成的部分。";
    case "mention": return "在哪项工作中用过这项技能？写清你的操作和交付物。";
    case "practice": return item.evidence?.metric ? metricQuestion : "这项工作如何验收？可补充测试方法、交付物或有记录的结果。";
    case "missing": return "有相关实践但还没写进简历吗？仅在做过时补充具体工作。";
  }
}

// Read-only tools can be retried. Saving is deliberately outside the tool loop.
export const reviewTools = {
  parse: (draft: ResumeDraft) => analyzeJobRequirements(draft.jobDescription, []),
  retrieve: analyzeDraftJobRequirements,
  ask: nextQuestion,
};
type Tool = keyof typeof reviewTools;
export type Trace = {tool:Tool; outcome:"ok"|"retry"|"failed"; message:string; ms:number};

export function planReview(draft: ResumeDraft, skipped: string[], selected?: string, tools = reviewTools) {
  const events: Trace[] = [];
  let requirements: JobRequirement[] | undefined;
  let pending: JobRequirement[] = [];
  let focus: JobRequirement | undefined;
  let question = "";
  let evidenceReady = false;
  const queue = ["conflict", "mention", "learning", "missing", "negative", "practice"] as const;
  const nextTool = (): Tool | null => {
    if (!requirements) return "parse";
    if (!requirements.length) return null;
    if (!evidenceReady) return "retrieve";
    if (focus && !question) return "ask";
    return null;
  };
  const attempts = {parse:0, retrieve:0, ask:0};
  for (let step = 0; step < 6; step++) {
    const tool = nextTool();
    if (!tool) break;
    attempts[tool]++;
    const start = performance.now();
    try {
      let message: string;
      if (tool === "parse") {
        requirements = tools.parse(draft);
        message = "解析岗位 · 识别 " + requirements.length + " 项要求";
      } else if (tool === "retrieve") {
        const items = tools.retrieve(draft);
        pending = items.filter(item => !skipped.includes(item.label));
        focus = pending.find(item => item.label === selected) ??
          queue.map(level => pending.find(item => item.level === level)).find(Boolean);
        message = "检索简历 · " + items.filter(x => x.level === "practice").length + " 项有实践描述";
        evidenceReady = true;
      } else {
        if (!focus) break;
        question = tools.ask(focus);
        if (!question.trim()) { question = ""; throw new Error("empty question"); }
        message = "规则提示 · " + focus.label + " · " + evidenceLabels[focus.level];
      }
      events.push({tool, outcome:"ok", message,ms:performance.now()-start});
    } catch {
      const retry = attempts[tool] < 2;
      const name = {parse:"岗位解析",retrieve:"经历检索",ask:"生成追问"}[tool];
      events.push({tool, outcome:retry ? "retry" : "failed", message:name + (retry ? "失败，重试一次" : "失败，请手动核对"),ms:performance.now()-start});
      if (!retry) break;
    }
  }
  const destination = destinations(draft).findIndex(d =>
    (d.kind === "projects" ? "项目经历 " : "实习经历 ") + (d.index+1) === focus?.evidence?.section);
  return {trace:events.map(event => event.message), events, failed:events.some(event=>event.outcome==="failed"),
    pending, focus, question, destination:Math.max(0,destination)};
}

export function previewAddition(draft: ResumeDraft, target: Destination, label: string, answer: string) {
  const entry = draft[target.kind][target.index];
  if (!entry) throw new Error("请先选择一段已有的项目或实习经历。");
  const text = answer.trim();
  if (text.length < 10) throw new Error("请写下至少 10 个字的真实经历。");
  if (entry.description.includes(text)) throw new Error("这段内容已在原文中，请勿重复添加。");
  const after = [entry.description, text].filter(Boolean).join("\n");
  if (after.length > 100000) throw new Error("这段经历过长，请精简后重试。");
  const next = { ...draft, [target.kind]: draft[target.kind].map((e,i) => i === target.index ? {...e, description:after} : e) };
  const start = performance.now();
  const feedback = checkResumeContent({section:target.kind === "projects" ? "project" : "experience", content:text, jobDescription:draft.jobDescription});
  const checked = performance.now();
  const revised = analyzeDraftJobRequirements(next).find(x => x.label === label);
  const reviewed = performance.now();
  if (!revised || revised.level === "conflict" || revised.level === "negative")
    throw new Error("原文仍有否定或冲突，请先核对，或跳过该项。");
  return {next, before:entry.description, text, level:revised.level, findings:feedback.findings,
    durations:[checked-start,reviewed-checked],
    trace:["检查补充内容 · " + feedback.findings.length + " 处建议", "复核 " + label + " · " + evidenceLabels[revised.level], "等待确认 · 原版本保留"]};
}
