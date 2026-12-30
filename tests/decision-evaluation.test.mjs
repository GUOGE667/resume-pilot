import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { modelId, revision } from "../public/qwen-choice.mjs";
import { scenarios } from "../lib/decision-cases.ts";
import { counts, evaluateScenario, replayDecisions, summarizeDecisions } from "../lib/decision-evaluation.ts";

const snapshot = JSON.parse(readFileSync(new URL("../evals/agent-results.json",import.meta.url),"utf8"));
const { rows } = snapshot;
const byId = id=>rows.find(row=>row.scenario.id===id);

test("SQL 量化结果在本地参与检查，模型和运行摘要不含原句或指标值",async()=>{
  const original = byId("sql-verify");
  assert.equal(original.evidence,"我用 SQL 编写聚合查询");
  assert.equal(original.metricClause,"将日报处理时间缩短至 10 分钟");
  const scenario = {...original.scenario,excerpt:"我用 SQL 编写聚合查询，将日报处理时间缩短至 73.5 秒。"};
  const row = await evaluateScenario(scenario,async ({choices})=>{
    // Force a contrary proposal after reading the tool summary.
    return Math.max(0,choices.indexOf("追问本人做过的具体工作"));
  });
  assert.equal(row.metricClause,"将日报处理时间缩短至 73.5 秒");
  assert.match(row.steps.find(s=>s.tool==="检查行动和结果").observation,/已有量化结果/);
  assert.match(row.decisions.at(-1).task,/比较基准/);
  assert.doesNotMatch(JSON.stringify([row.decisions,row.steps]),/聚合查询|日报|73\.5|结果缺少/);
  assert.equal(row.proposal,"action");
  assert.equal(row.action,"result");
  assert.match(row.question,/比较基准和测量条件/);
});

test("即使动作不变，遗漏指标分句也会导致回放校验失败",async()=>{
  const copy = structuredClone(rows);
  delete copy.find(r=>r.scenario.id==="sql-verify").metricClause;
  await assert.rejects(replayDecisions(copy),/sql-verify 轨迹不一致/);
});

test("模型配置与快照版本一致，全部案例可离线回放，忽略对象字段顺序",async()=>{
  assert.equal(snapshot.modelId,modelId);
  assert.equal(snapshot.revision,revision);
  assert.equal(snapshot.dtype,"q8");
  assert.equal(await replayDecisions(rows),scenarios.length);
  const reordered = rows.map(row=>Object.fromEntries(Object.entries(row).reverse()));
  assert.equal(await replayDecisions(reordered),scenarios.length);
});

test("规则直达零推理，唯一选项和提前结束分别按实际执行次数计数",async()=>{
  const direct = scenarios.filter(s=>s.direct);
  assert(direct.length>0);
  for (const scenario of direct) {
    const row = await evaluateScenario(scenario,async()=>assert.fail("规则直达不应请求选择"));
    assert.equal(row.proposal,null);
    assert.equal(row.action,scenario.expected);
    assert.deepEqual(counts(row),{tools:0,inferences:0});
  }
  const missing = byId("missing");
  assert.equal(missing.decisions[0].choices.length,1);
  assert.equal(missing.steps.filter(s=>s.kind==="auto").length,1);
  assert.deepEqual(counts(missing),{tools:1,inferences:1});
  const early = await evaluateScenario(byId("react-result").scenario,async ({choices})=>
    Math.max(0,choices.indexOf("结束检查，选择追问")));
  assert.deepEqual(counts(early),{tools:1,inferences:3});
  for (const row of rows) {
    const {tools,inferences} = counts(row);
    assert(tools<=2 && inferences<=3);
    assert.equal(inferences,row.steps.filter(s=>s.kind==="choice").length);
    assert.equal(row.steps.at(-1).tool,"结束");
  }
});

test("模型只接收分类摘要，当前原文、旧版和复盘内容不进入提示或候选项",async()=>{
  const scenario = {
    ...byId("history-task").scenario,
    excerpt:"使用 React 开发课程列表 CANARY_CURRENT。",
    history:"使用 React 接入视频通话并实现静音控制 CANARY_HISTORY。",
    review:"React 需要补充视频通话验收方式 CANARY_REVIEW。",
  };
  const row = await evaluateScenario(scenario,async decision=>{
    assert.doesNotMatch(JSON.stringify(decision),/CANARY|课程列表|静音控制|视频通话|旧版 · 课程平台/);
    return 0;
  });
  assert(row.decisions.length>0);
  assert(row.steps.some(s=>s.tool==="检索经历库"));
  assert(row.steps.some(s=>s.tool==="复盘建议"));
});

test("规则与模型分开统计，区分纠正、退化和改后仍未命中",()=>{
  const base = byId("react-result");
  const changed = (proposal,action)=>({...base,proposal,action});
  const summary = summarizeDecisions([
    changed("method","result"),
    changed("result","action"),
    changed("method","action"),
    changed("result","result"),
    byId("negative"),
  ]);
  const {tools,inferences} = counts(base);
  assert.deepEqual(summary,{
    total:5, modeled:4, proposed:2, final:2, direct:1, directMatches:1,
    changes:3, fixed:1, regressed:1, misses:2, tools:4*tools, inferences:4*inferences,
  });
});

test("回放拒绝变化的任务、候选顺序、无效索引和不一致的轨迹",async()=>{
  for (const [change,error] of [
    [row=>{row.decisions[0].task+="修改";},/选择条件变化/],
    [row=>row.decisions[0].choices.reverse(),/选择条件变化/],
    [row=>{row.decisions[0].index=row.decisions[0].choices.length;},/模型选择无效/],
    [row=>row.decisions.pop(),/选择条件变化/],
    [row=>row.decisions.push(row.decisions.at(-1)),/轨迹不一致/],
    [row=>row.steps.pop(),/轨迹不一致/],
    [row=>{row.scenario.expected="skip";},/轨迹不一致/],
    [row=>{row.question+="修改";},/轨迹不一致/],
  ]) {
    const copy = structuredClone(rows);
    change(copy.find(r=>r.scenario.id==="react-result"));
    await assert.rejects(replayDecisions(copy),error);
  }
  await assert.rejects(replayDecisions(rows.slice(1)),/案例数量或编号不一致/);
  await assert.rejects(replayDecisions([...rows.slice(1),rows[1]]),/案例数量或编号不一致/);
});
