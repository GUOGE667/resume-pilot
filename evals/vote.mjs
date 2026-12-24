import { createHash } from "node:crypto";
import { createReadStream, readFileSync, writeFileSync } from "node:fs";
import assert from "node:assert/strict";
import { AutoModelForCausalLM, AutoTokenizer, env } from "@huggingface/transformers";
import { selectAction } from "../public/qwen-choice.mjs";
import { models } from "./agent-models.mjs";
import { replayDecisions } from "../lib/decision-evaluation.ts";
import { runVoteCase, replayVotes, summarizeVotes } from "../lib/vote-evaluation.ts";
import { compareStrategies } from "../lib/adaptive-comparison.ts";

env.allowRemoteModels = false;
env.localModelPath = process.cwd()+"/outputs/";
const file = name=>new URL("./"+name+".json",import.meta.url);
const read = name=>JSON.parse(readFileSync(file(name),"utf8"));
const adaptive = process.argv.includes("--adaptive");
const mode = adaptive ? "adaptive" : "vote";
const target = adaptive ? "adaptive-results" : "vote-results";
const order = read("order-probe");
const full = adaptive ? read("vote-results") : null;
const result = {rule:adaptive ? "fixed-threshold-early-stop" : "strict-majority",dtype:"q8",threads:4,models:{}};
for (const [key,spec] of Object.entries(models)) {
  const reference = read(key==="qwen"?"agent-results":"smol-results");
  for (const field of Object.keys(spec)) assert.equal(reference[field],spec[field]);
  await replayDecisions(reference.rows);
  const hash = createHash("sha256");
  for await (const chunk of createReadStream("outputs/"+key+"/onnx/model_quantized.onnx")) hash.update(chunk);
  assert.equal(hash.digest("hex"),spec.weights,key+" 权重校验失败");
  const tokenizer = await AutoTokenizer.from_pretrained(key,{local_files_only:true});
  const model = await AutoModelForCausalLM.from_pretrained(key,{
    local_files_only:true,dtype:result.dtype,device:"cpu",session_options:{intraOpNumThreads:result.threads},
  });
  const cases = [];
  try {
    for (const row of reference.rows) {
      const entry = await runVoteCase(row,d=>selectAction(tokenizer,model,d),mode);
      const reversed = order[key].find(s=>s.id===entry.id);
      if (!adaptive || entry.stop==="complete")
        assert.equal(entry.ballots.at(-1)?.index,reversed?.reversedIndex,entry.id+" 倒序记录不一致");
      console.log(key,entry.id,entry.winner ?? (entry.ballots.length?"no majority":"direct"),"->",entry.action);
      cases.push(entry);
    }
  } finally {await model.dispose();}
  await replayVotes(reference.rows,cases,mode);
  if (adaptive) {
    const prior = full.models[key];
    for (const field of Object.keys(spec)) assert.equal(prior[field],spec[field]);
    await replayVotes(reference.rows,prior.cases);
    const stats = compareStrategies(reference.rows,prior.cases,cases);
    console.log(key,stats);
    assert.equal(stats.changed,0,"提前停止改变了决策");
  } else console.log(key,summarizeVotes(reference.rows,cases));
  result.models[key] = {...spec,cases};
}
if (process.argv.includes("--write")) writeFileSync(file(target),JSON.stringify(result,null,2)+"\n");
else assert.deepEqual(result,read(target),"投票结果与快照不同，请逐票核对");
