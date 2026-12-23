import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { models } from "../evals/agent-models.mjs";
import { scenarios } from "../lib/decision-cases.ts";
import { evaluateScenario, replayDecisions, summarizeDecisions } from "../lib/decision-evaluation.ts";
import { summarizeProfile, summarizeOrder } from "../lib/model-comparison.ts";

const read = name=>JSON.parse(readFileSync(new URL("../evals/"+name+".json",import.meta.url),"utf8"));
const qwen = read("agent-results");

test("倒序实验只改变最终菜单，映射回原动作后重放规则，拒绝缺失和非法位置",async()=>{
  const order = read("order-probe");
  for (const [key,snapshot] of Object.entries({qwen,smol:read("smol-results")})) {
    const entries = order[key];
    const stats = summarizeOrder(entries,snapshot.rows);
    const modeled = snapshot.rows.filter(r=>r.proposal!==null);
    assert.equal(stats.total,modeled.length);
    for (const row of modeled) {
      const item = entries.find(s=>s.id===row.scenario.id);
      let i = 0;
      const result = await evaluateScenario(row.scenario,async ({choices})=>{
        const saved = row.decisions[i++];
        return i===row.decisions.length ? choices.length-1-item.reversedIndex : saved.index;
      });
      assert.equal(result.proposal,item.proposal);
      assert.equal(result.action,item.action);
    }
    assert.throws(()=>summarizeOrder(entries.slice(1),snapshot.rows));
    assert.throws(()=>summarizeOrder([{...entries[0],reversedIndex:-1},...entries.slice(1)],snapshot.rows));
  }
});

test("两个模型的版本、轨迹与各轮计时一一对应，规则直达不计入耗时",async()=>{
  const report = read("model-comparison");
  const snapshots = {qwen,smol:read("smol-results")};
  assert.deepEqual(report.order,["qwen","smol","smol","qwen"]);
  assert.deepEqual(Object.keys(report.models).sort(),Object.keys(models).sort());
  for (const [key,snapshot] of Object.entries(snapshots)) {
    const profile = report.models[key];
    for (const field of ["modelId","revision","weights"]) {
      assert.equal(snapshot[field],models[key][field]);
      assert.equal(profile[field],models[key][field]);
    }
    assert.equal(snapshot.dtype,"q8");
    assert.equal(await replayDecisions(snapshot.rows),scenarios.length);
    assert.equal(profile.runs.length,report.order.filter(id=>id===key).length);
    const stats = summarizeProfile(profile,snapshot.rows);
    assert.equal(stats.modeled,12);
    assert.equal(stats.direct,4);
    assert.equal(stats.directMatches,4);
    for (const field of ["medianMs","callMedianMs","loadMs","peakMiB","weightMiB"])
      assert(Number.isFinite(stats[field]) && stats[field]>0);
  }
});

test("固定首选项对照可在无模型时逐题重算，保留规则直达的空提议",async()=>{
  const {baseline} = read("model-comparison");
  const expected = [];
  for (const scenario of scenarios) {
    const {proposal,action} = await evaluateScenario(scenario,async()=>0);
    expected.push({id:scenario.id,proposal,action});
  }
  assert.equal(expected.length,16);
  assert.deepEqual(baseline,expected);
});

const rows = ["react-result","missing","negative"].map(id=>qwen.rows.find(r=>r.scenario.id===id));
const profile = {
  ...models.qwen, bytes:1572864,
  runs:[
    {loadMs:30,peakKiB:2048,timings:{
      "react-result":{ms:9,calls:[1,2,7]},missing:{ms:2,calls:[1]},
    }},
    {loadMs:10,peakKiB:1024,timings:{
      missing:{ms:40,calls:[25]},"react-result":{ms:17,calls:[3,4,5]},
    }},
  ],
};

test("跨轮汇总全部样本的中位数和进程峰值，动作只计一次",()=>{
  assert.deepEqual(summarizeProfile(profile,rows),{
    ...summarizeDecisions(rows),medianMs:13,callMedianMs:3.5,loadMs:20,peakMiB:2,weightMiB:1.5,
  });
  const one = {...profile,runs:[{...profile.runs[0],timings:{"react-result":profile.runs[0].timings["react-result"]}}]};
  const stats = summarizeProfile(one,rows.slice(0,1));
  assert.equal(stats.medianMs,9);
  assert.equal(stats.callMedianMs,2);
  assert.equal(stats.loadMs,30);
});

test("拒绝漏题、混入规则题、重复案例、无效耗时、错误推理轮数和无效资源数据",()=>{
  for (const change of [
    p=>{p.bytes=0;},
    p=>{p.bytes=1.25;},
    p=>{p.runs=[];},
    p=>{p.runs[1].loadMs=Infinity;},
    p=>{p.runs[1].peakKiB=-1;},
    p=>{delete p.runs[1].timings.missing;},
    p=>{p.runs[1].timings.negative=p.runs[1].timings.missing; delete p.runs[1].timings.missing;},
    p=>{p.runs[1].timings.negative={ms:1,calls:[]};},
    p=>{p.runs[1].timings.missing.ms=NaN;},
    p=>{p.runs[1].timings.missing.calls=[0];},
    p=>{p.runs[1].timings.missing.calls=[Infinity];},
    p=>{p.runs[1].timings.missing.calls=[1,2];},
    p=>{p.runs[1].timings.missing.calls=[];},
    p=>{p.runs[1].timings.missing.calls=[41.1];},
  ]) {
    const copy = structuredClone(profile);
    change(copy);
    assert.throws(()=>summarizeProfile(copy,rows),Error,String(change));
  }
  assert.throws(()=>summarizeProfile(profile,[...rows,rows[0]]),/编号重复/);
  assert.throws(()=>summarizeProfile(profile,[rows[2]]),/没有模型案例/);
});
