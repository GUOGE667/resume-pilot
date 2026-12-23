// Hold the original history fixed and reverse only the final menu for each modeled case.
import { AutoModelForCausalLM, AutoTokenizer, env } from "@huggingface/transformers";
import { createReadStream,readFileSync,writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import assert from "node:assert/strict";
import { selectAction } from "../public/qwen-choice.mjs";
import { models } from "./agent-models.mjs";
import { evaluateScenario, replayDecisions } from "../lib/decision-evaluation.ts";

env.allowRemoteModels = false;
env.localModelPath = process.cwd()+"/outputs/";
const read = path=>JSON.parse(readFileSync("evals/"+path+".json","utf8"));
const probe = {};
for (const [key,spec] of Object.entries(models)) {
  const snapshot = read(key==="qwen"?"agent-results":"smol-results");
  for (const field of ["revision","weights","modelId"]) assert.equal(snapshot[field],spec[field]);
  const hash = createHash("sha256");
  for await (const chunk of createReadStream("outputs/"+key+"/onnx/model_quantized.onnx")) hash.update(chunk);
  assert.equal(hash.digest("hex"),spec.weights);
  await replayDecisions(snapshot.rows);
  const tokenizer = await AutoTokenizer.from_pretrained(key,{local_files_only:true});
  const model = await AutoModelForCausalLM.from_pretrained(key,{
    local_files_only:true,dtype:"q8",device:"cpu",session_options:{intraOpNumThreads:4},
  });
  probe[key] = [];
  try {
    for (const row of snapshot.rows.filter(r=>r.proposal!==null)) {
      let round = 0;
      let reversedIndex;
      const result = await evaluateScenario(row.scenario,async decision=>{
        const original = row.decisions[round++];
        assert.equal(decision.task,original.task);
        assert.deepEqual(decision.choices,original.choices);
        if (round<row.decisions.length) return original.index;
        const choices = [...decision.choices].reverse();
        reversedIndex = await selectAction(tokenizer,model,{...decision,choices});
        return choices.length-1-reversedIndex;
      });
      assert.equal(round,row.decisions.length);
      probe[key].push({id:row.scenario.id,reversedIndex,proposal:result.proposal,action:result.action});
      console.log(key,row.scenario.id,row.proposal,"=>",result.proposal);
    }
  } finally { await model.dispose(); }
}
if (process.argv.includes("--write")) writeFileSync("evals/order-probe.json",JSON.stringify(probe,null,2)+"\n");
else assert.deepEqual(probe,read("order-probe"));
