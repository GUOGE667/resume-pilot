import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { createReadStream, readFileSync, statSync, writeFileSync } from "node:fs";
import { cpus } from "node:os";
import assert from "node:assert/strict";
import { models } from "./agent-models.mjs";
import { scenarios } from "../lib/decision-cases.ts";
import { evaluateScenario, replayDecisions, summarizeDecisions } from "../lib/decision-evaluation.ts";

const write = process.argv.includes("--write");
const files = {qwen:"evals/agent-results.json",smol:"evals/smol-results.json"};
const profiles = {}, snapshots = {};
const order = ["qwen","smol","smol","qwen"];
const read = path=>JSON.parse(readFileSync(path,"utf8"));
for (const [key,spec] of Object.entries(models)) {
  const path = "outputs/"+key+"/onnx/model_quantized.onnx";
  const hash = createHash("sha256");
  for await (const chunk of createReadStream(path)) hash.update(chunk);
  assert.equal(hash.digest("hex"),spec.weights,key+" 权重校验失败");
  profiles[key] = {...spec,bytes:statSync(path).size,runs:[]};
}

for (const key of order) {
  console.log("Measuring",key,profiles[key].runs.length+1);
  const child = spawnSync(process.execPath,["--experimental-strip-types","evals/measure-agent.mjs",key],{
    stdio:["ignore","pipe","inherit"],encoding:"utf8",maxBuffer:2**20,
  });
  if (child.error) throw child.error;
  assert.equal(child.status,0,key+" 推理进程异常");
  const {rows,run} = JSON.parse(child.stdout);
  await replayDecisions(rows);
  const current = {...models[key],dtype:"q8",rows};
  // Keep the editor's reference trace fixed, even when refreshing performance data.
  const reference = snapshots[key] ?? (key==="qwen" || !write ? read(files[key]) : null);
  if (reference) assert.deepEqual(current,reference,key+" 选择轨迹发生变化，请检查案例或运行环境");
  snapshots[key] = current;
  profiles[key].runs.push(run);
  const summary = summarizeDecisions(rows);
  console.log({initial:summary.proposed,final:summary.final,loadMs:run.loadMs,peakKiB:run.peakKiB});
}

const baseline = [];
for (const scenario of scenarios) {
  const row = await evaluateScenario(scenario,async()=>0);
  baseline.push({id:scenario.id,proposal:row.proposal,action:row.action});
}
const comparison = {
  runtime:{node:process.version,platform:process.platform,arch:process.arch,cpu:cpus()[0].model.trim(),
    transformers:read("node_modules/@huggingface/transformers/package.json").version,
    threads:4,dtype:"q8",warmupCalls:1},
  order,models:profiles,baseline,
};
const {summarizeProfile} = await import("../lib/model-comparison.ts");
for (const [key,profile] of Object.entries(profiles))
  console.log(key,summarizeProfile(profile,snapshots[key].rows));
const save = (path,data)=>writeFileSync(path,JSON.stringify(data,null,2)+"\n");
if (write) {
  save(files.smol,snapshots.smol);
  save("evals/model-comparison.json",comparison);
} else {
  assert.deepEqual(read("evals/model-comparison.json").baseline,baseline);
  console.log("两组轨迹和固定首项均已复现。耗时和内存仅展示，不要求与历史值相同。");
}
