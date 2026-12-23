import { AutoModelForCausalLM, AutoTokenizer, env } from "@huggingface/transformers";
import { createHash } from "node:crypto";
import { createReadStream, readFileSync, writeFileSync } from "node:fs";
import assert from "node:assert/strict";
import { selectAction } from "../public/qwen-choice.mjs";
import { models } from "./agent-models.mjs";
import { scenarios } from "../lib/decision-cases.ts";
import { evaluateScenario, replayDecisions, summarizeDecisions } from "../lib/decision-evaluation.ts";

const {modelId,revision} = models.qwen;
const snapshot = new URL("./agent-results.json",import.meta.url);
const hash = createHash("sha256");
for await (const chunk of createReadStream("outputs/qwen/onnx/model_quantized.onnx")) hash.update(chunk);
const weights = hash.digest("hex");
assert.equal(weights,models.qwen.weights,"模型权重校验失败");

env.allowRemoteModels = false;
env.localModelPath = process.cwd()+"/outputs/";
const tokenizer = await AutoTokenizer.from_pretrained("qwen",{local_files_only:true});
const model = await AutoModelForCausalLM.from_pretrained("qwen",{dtype:"q8",local_files_only:true,session_options:{intraOpNumThreads:4}});
const rows = [];
try {
  for (const scenario of scenarios) {
    const row = await evaluateScenario(scenario,d=>selectAction(tokenizer,model,d));
    rows.push(row);
    console.log(scenario.id, row.proposal ?? "rule","->",row.action,"expected",scenario.expected);
  }
} finally { await model.dispose(); }
await replayDecisions(rows);
const result = {modelId,revision,weights,dtype:"q8",rows};
console.log(summarizeDecisions(rows));
if (process.argv.includes("--write")) {
  writeFileSync(snapshot,JSON.stringify(result,null,2)+"\n");
} else {
  assert.deepEqual(result,JSON.parse(readFileSync(snapshot,"utf8")),"本次推理与已保存的轨迹存在差异，请逐题核对");
  console.log("本机推理与快照一致");
}
