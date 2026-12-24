import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { models } from "../evals/agent-models.mjs";
import { compareStrategies } from "../lib/adaptive-comparison.ts";
import { replayVotes } from "../lib/vote-evaluation.ts";

const read = name=>JSON.parse(readFileSync(new URL("../evals/"+name+".json",import.meta.url),"utf8"));
const saved = read("adaptive-results");
const full = read("vote-results");

test("自适应实测记录按排列匹配完整投票，逐题复核提前停止和回退",async()=>{
  assert.equal(saved.rule,"fixed-threshold-early-stop");
  assert.equal(saved.dtype,full.dtype);
  assert.equal(saved.threads,full.threads);
  for (const key of Object.keys(models)) {
    const rows = read(key==="qwen"?"agent-results":"smol-results").rows;
    const current = saved.models[key], prior = full.models[key];
    for (const [field,value] of Object.entries(models[key])) {
      assert.equal(current[field],value);
      assert.equal(prior[field],value);
    }
    assert.equal(await replayVotes(rows,current.cases,"adaptive"),rows.length);
    const stats = compareStrategies(rows,prior.cases,current.cases);
    assert.equal(stats.aligned,12);
    assert.equal(stats.changed,0);
    assert.equal(stats.released,0);
    assert.equal(stats.after.reviews,stats.before.reviews);
    assert.equal(stats.after.direct,4);
    assert.equal(stats.before.calls,76);
    assert.equal(stats.saved,prior.cases.reduce((n,c)=>n+c.ballots.length,0)-
      current.cases.reduce((n,c)=>n+c.ballots.length,0));
    assert.equal(stats.majority+stats.impossible+stats.complete,12);
    assert.deepEqual([stats.after.calls,stats.majority,stats.impossible],key==="qwen"?[74,1,1]:[68,0,8]);
  }
});

test("只校验最终动作会漏掉的逐票差异、停止标记和额外空票均被拒绝",async()=>{
  const rows = read("agent-results").rows;
  const copy = structuredClone(full.models.qwen.cases);
  const row = copy.find(c=>c.id==="history-task");
  // Swap two differently chosen actions while preserving the vote totals.
  for (const i of [1,2]) {
    const other = full.models.qwen.cases.find(c=>c.id===row.id).ballots[3-i];
    row.ballots[i].index=row.ballots[i].order.indexOf(other.order[other.index]);
  }
  assert.throws(()=>compareStrategies(rows,copy,saved.models.qwen.cases),/同一排列/);
  for (const change of [c=>{c.stop="complete";},c=>c.ballots.pop(),c=>c.calls++,c=>{c.action="skip";}]) {
    const cases = structuredClone(saved.models.qwen.cases);
    change(cases.find(c=>c.id==="history-task"));
    await assert.rejects(replayVotes(rows,cases,"adaptive"));
  }
  const direct = structuredClone(saved.models.qwen.cases);
  direct.find(c=>c.id==="negative").stop="complete";
  await assert.rejects(replayVotes(rows,direct,"adaptive"),/规则直达/);
});
