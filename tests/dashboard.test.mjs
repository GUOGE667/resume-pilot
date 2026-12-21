import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { replayQuery, differs } from "../lib/replay-evaluation.ts";
import test from "node:test";
import { summarize as offline } from "../evals/retrieval-metrics.mjs";
import { outcome, ranking, summarize } from "../lib/dashboard.ts";

test("浏览器按原始材料重跑，脱离预存的关键词、BM25 和筛选结果",()=>{
  const {queries,sources} = JSON.parse(readFileSync(new URL("../evals/dashboard.json",import.meta.url),"utf8"));
  for(const q of queries) {
    const blank = {...q,keyword:[],bm25:[],direct:[],review:[]};
    const row = replayQuery(blank,sources);
    assert.deepEqual(row,q);
    assert(!differs(row,q));
    assert(differs(row,blank));
  }
  const extra = queries.find(q=>q.id==="e0");
  assert(extra.review.includes("E4") && !extra.bm25.includes("E4"));
});

const sample = {
  id: "x", skill: "React", jd: "筛选表格", group: "multiple", relevant: ["a", "b"],
  keyword: ["c", "a"], bm25: ["a", "b"], bge: ["c", "d", "b"],
  direct: ["c"], review: ["d", "b", "a"],
};

test("看板先列直接引用再补待核对，合并后仅取前三条，保留原始排名", () => {
  const before = structuredClone(sample);
  assert.deepEqual(ranking(sample, "visible"), ["c", "d", "b"]);
  assert.deepEqual(ranking(sample, "direct"), ["c"]);
  assert.equal(outcome(sample, "direct"), "miss");
  assert.equal(outcome(sample, "visible"), "later");
  assert.equal(outcome(sample, "bm25"), "first");
  assert.equal(outcome({...sample, direct: []}, "direct"), "miss");
  assert.deepEqual(sample, before);
});

test("无答案查询单独统计误返回，空筛选的指标保留为 null", () => {
  const absent = {...sample, relevant: [], direct: []};
  assert.equal(outcome(absent, "direct"), "withheld");
  assert.equal(outcome(absent, "visible"), "falseReturn");
  const empty = {n:0, first:0, hit1:null, recall3:null, mrr3:null, absent:0, falseReturns:0, falseRate:null};
  assert.deepEqual(summarize([], "bm25"), empty);
  assert.deepEqual(summarize([absent], "direct"), {...empty, absent:1, falseRate:0});
  assert.equal(summarize([sample], "direct").falseRate, null);
});

test("五种检索口径与离线脚本一致，双答案部分召回按查询等权平均", () => {
  const rows = [
    sample,
    {...sample, relevant:["c"]},
    {...sample, relevant:[]},
    {...sample, relevant:[], direct:[], review:[]},
  ];
  for (const method of ["keyword", "bm25", "bge", "direct", "visible"]) {
    const expected = offline(rows.map(q => ({
      relevant:q.relevant,
      ranked:method === "visible" ? q.direct.concat(q.review).slice(0,3) : q[method],
    })));
    assert.deepEqual(summarize(rows, method), {...expected, falseRate:expected.falseReturns / expected.absent});
  }
  assert.deepEqual(summarize(rows, "visible"), {
    n:2, first:1, hit1:0.5, recall3:0.75, mrr3:(1/3+1)/2, absent:2, falseReturns:1, falseRate:0.5,
  });
});

test("重复答案、重复返回和过长排名不能计分", () => {
  for (const malformed of [{relevant:["a","a"]}, {review:["c"]}, {keyword:["a","b","c","d"]}]) {
    assert.throws(() => summarize([{...sample,...malformed}], malformed.review ? "visible" : "keyword"));
  }
});

test("看板全部样本及技能筛选结果与离线算法一致", () => {
  const {queries} = JSON.parse(readFileSync(new URL("../evals/dashboard.json", import.meta.url), "utf8"));
  const skills = new Set(queries.map(q=>q.skill));
  assert.equal(queries.length, 50);
  for (const rows of [queries, ...[...skills].map(skill=>queries.filter(q=>q.skill===skill))]) {
    for (const method of ["keyword", "bm25", "bge", "direct", "visible"]) {
      const expected = offline(rows.map(q=>({
        relevant:q.relevant,
        ranked:method==="visible" ? q.direct.concat(q.review).slice(0,3) : q[method],
      })));
      assert.deepEqual(summarize(rows,method), {...expected,falseRate:expected.falseReturns/expected.absent});
    }
  }
});
