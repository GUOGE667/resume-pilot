import test from "node:test";
import assert from "node:assert/strict";
import { summarize } from "../evals/retrieval-metrics.mjs";

test("排名评测按查询平均，多答案部分召回，缺失任务不混入分母",()=>{
  const metrics = summarize([
    {relevant:["a","b"],ranked:["c","a","d"]},
    {relevant:["a"],ranked:["a"]},
    {relevant:[],ranked:["c"]},
    {relevant:[],ranked:[]},
  ]);
  assert.deepEqual(metrics,{n:2,first:1,hit1:0.5,recall3:0.75,mrr3:0.75,absent:2,falseReturns:1});
});

test("第三名命中、未命中和空列表分别处理，拒绝重复或超长结果",()=>{
  const row = ranked=>({relevant:["a"],ranked});
  const result = summarize([row(["c","b","a"]),row(["c"]),row([])]);
  assert.equal(result.mrr3,1/9);
  assert.equal(result.recall3,1/3);
  assert.equal(summarize([]).hit1,null);
  assert.throws(()=>summarize([row(["a","a"])]));
  assert.throws(()=>summarize([row(["a","b","c","d"])]));
});
