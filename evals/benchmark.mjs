import { readFileSync } from "node:fs";
import { performance } from "node:perf_hooks";
import assert from "node:assert/strict";
import { analyzeJobRequirements } from "../lib/job-match.ts";

const rows = readFileSync(new URL("./cases.tsv", import.meta.url), "utf8").trim().split(/\r?\n/).slice(1);
const cases = rows.flatMap((row) => {
  const [split, skill, jd, ...texts] = row.split("\t");
  assert.equal(texts.length, 5);
  return texts.map((content, i) => ({
    split, skill, jd, content, id: skill + "-" + (i + 1), positive: i < 2,
  }));
});
assert.equal(new Set(cases.map(c => c.id)).size, 100);
const dev = cases.filter(c => c.split === "dev");
const test = cases.filter(c => c.split === "test");
assert.equal(dev.length, 50);
assert.equal(test.length, 50);
assert(!test.some(c => dev.some(d => d.skill === c.skill || d.content === c.content)));

function metrics(items, predict) {
  let tp = 0, fp = 0, fn = 0;
  const errors = [];
  for (const c of items) {
    const pred = predict(c);
    if (pred && c.positive) tp++;
    if (pred && !c.positive) fp++;
    if (!pred && c.positive) fn++;
    if (pred !== c.positive) errors.push(c.id);
  }
  const ratio = (a, b) => b ? +(a / b).toFixed(4) : 0;
  return {tp, fp, fn, precision: ratio(tp, tp+fp), recall: ratio(tp, tp+fn), f1: ratio(2*tp,2*tp+fp+fn), errors};
}
const match = c => analyzeJobRequirements(c.jd, [{section:"项目经历", excerpt:c.content}]).find(x => x.label === c.skill);
const report = (name, predict) => {
  const start = performance.now();
  const scores = metrics(test, predict);
  console.log(name, JSON.stringify({...scores, meanMs: +((performance.now()-start)/test.length).toFixed(3)}));
  return scores;
};
report("关键词提及", c => Boolean(match(c)?.evidence));
if (process.argv.includes("--baseline")) process.exit(0);
const practice = c => match(c)?.level === "practice";
const rules = report("实践分级", practice);
if (process.argv.includes("--check")) {
  assert(rules.fp <= 2 && rules.tp >= 14, "实践判别回归，请分析错例");
}
if (!process.argv.includes("--vectors")) process.exit(0);

// Dependencies and weights live outside the application and deployment.
const { pipeline, env } = await import("../outputs/vector-js/node_modules/@huggingface/transformers/dist/transformers.node.mjs");
env.allowRemoteModels = false;
env.localModelPath = process.cwd() + "/outputs/";
const embed = await pipeline("feature-extraction", "bge", { dtype:"q8", local_files_only:true });
const vector = async text => (await embed(text, {pooling:"cls", normalize:true})).data;
const start = performance.now();
for (const c of cases) {
  const q = await vector(c.jd);
  const v = await vector(c.content);
  c.sim = q.reduce((s, x, i) => s + x * v[i], 0);
}
console.log("向量推理均耗时（每对两次编码，毫秒）", ((performance.now()-start)/cases.length).toFixed(2));
// Search on dev only. Higher thresholds break ties in favor of fewer false positives.
for (const hybrid of [false, true]) {
  const predict = t => c => hybrid
    ? practice(c) || (!match(c)?.evidence && c.sim >= t)
    : c.sim >= t;
  let threshold = 1, best = -1;
  for (let i = 100; i >= 0; i--) {
    const f1 = metrics(dev, predict(i/100)).f1;
    if (f1 > best) { best = f1; threshold = i/100; }
  }
  report((hybrid ? "规则 + 向量补召回" : "纯向量") + " t=" + threshold, predict(threshold));
}
