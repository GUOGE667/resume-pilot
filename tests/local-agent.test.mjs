import test from "node:test";
import assert from "node:assert/strict";
import { runLocalAgent } from "../lib/local-agent.ts";
import { analyzeJobRequirements } from "../lib/job-match.ts";

const item = text => analyzeJobRequirements("使用 React 开发页面",[{section:"项目经历 1",excerpt:text}])[0];
const run = (text,choose) => runLocalAgent(item(text),choose,new AbortController().signal);
const sample = "使用 React 开发了课程列表组件，邮箱 secret@example.invalid";

test("每轮根据观测选择工具，允许提前结束且不把简历原文交给模型",async()=>{
  const decisions=[];
  const result=await run(sample,async decision=>{
    decisions.push(decision);
    assert(!JSON.stringify(decision).includes("课程列表"));
    return decisions.length===2 ? decision.choices.indexOf("结束检查，选择追问") : 0;
  });
  assert.equal(result.action,"result");
  assert.match(decisions[1].task,/结果缺少/);
  assert(!decisions[1].choices.includes(decisions[0].choices[0]));
  assert.equal(result.steps.at(-1).tool,"结束");
  assert.equal(result.steps.filter(s=>s.kind==="choice").length,decisions.length);
  assert.equal(result.steps.filter(s=>s.kind==="tool").length,1);
  assert(result.steps.filter(s=>s.kind).every(s=>Number.isFinite(s.ms)&&s.ms>=0));
  assert.doesNotMatch(JSON.stringify(result.steps),/secret|课程列表/);
  assert.doesNotMatch(decisions[1].task,/检查行动和结果/);
});
test("明确否定与冲突不启动推理",async()=>{
  const forbidden=()=>assert.fail("不应请求模型");
  assert.equal((await run("未使用 React",forbidden)).action,"skip");
  assert.equal((await run("未使用 React。用 React 搭建表单。",forbidden)).action,"verify");
});
test("模型选错追问时以已核实的唯一缺口为准，并展示修正",async()=>{
  const result=await run(sample,async ({choices})=>choices.includes("检查行动和结果") ? 0 : choices.length-1);
  assert.equal(result.action,"result");
  assert.equal(result.steps.at(-2).tool,"核对模型选择");
});
test("拒绝越界选择，取消后不继续调用工具",async()=>{
  await assert.rejects(run(sample,async()=>99),/无效/);
  const controller=new AbortController();
  let calls=0;
  await assert.rejects(runLocalAgent(item(sample),async()=>{calls++; controller.abort();return 0;},controller.signal),{name:"AbortError"});
  assert.equal(calls,1);
});
test("缺少实践时只允许确认经历或跳过，工具执行有上限",async()=>{
  let calls=0;
  const result=await run("正在学习 React",async decision=>{
    calls++;
    return decision.choices.length-1;
  });
  assert.equal(result.action,"skip");
  assert(calls<=3);
});
