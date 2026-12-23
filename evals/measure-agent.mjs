// Run once per model and pass so the OS process high-water mark is independent.
import { AutoModelForCausalLM, AutoTokenizer, env } from "@huggingface/transformers";
import assert from "node:assert/strict";
import { selectAction } from "../public/qwen-choice.mjs";
import { scenarios } from "../lib/decision-cases.ts";
import { evaluateScenario } from "../lib/decision-evaluation.ts";
import { models } from "./agent-models.mjs";

const key = process.argv[2];
assert(Object.hasOwn(models,key));
env.allowRemoteModels = false;
env.localModelPath = process.cwd()+"/outputs/";
const elapsed = start=>Number((performance.now()-start).toFixed(3));
const start = performance.now();
const tokenizer = await AutoTokenizer.from_pretrained(key,{local_files_only:true});
const model = await AutoModelForCausalLM.from_pretrained(key,{
  local_files_only:true,dtype:"q8",device:"cpu",session_options:{intraOpNumThreads:4},
});
const loadMs = elapsed(start);
const rows = [], timings = {};
try {
  const ids = Array.from("ABCDE",letter=>{
    const t = tokenizer.encode(letter,{add_special_tokens:false});
    assert.equal(t.length,1);
    assert.equal(tokenizer.decode(t),letter);
    return t[0];
  });
  assert.equal(new Set(ids).size,5);
  const template = tokenizer.apply_chat_template([
    {role:"system",content:"系统标记"},{role:"user",content:"问题标记"},
  ],{tokenize:false,add_generation_prompt:true});
  assert(template.includes("系统标记") && template.includes("问题标记"));
  await selectAction(tokenizer,model,{task:"预热，选择下一步。",choices:["检查岗位要求","核对经历来源"]});
  for (const scenario of scenarios) {
    const calls = [];
    const startCase = performance.now();
    const row = await evaluateScenario(scenario,async decision=>{
      const t = performance.now();
      const index = await selectAction(tokenizer,model,decision);
      if (decision.choices.length>1) calls.push(elapsed(t));
      return index;
    });
    const ms = elapsed(startCase);
    if (row.proposal!==null) timings[scenario.id] = {ms,calls};
    else assert.equal(calls.length,0);
    rows.push(row);
  }
  const run = {loadMs,peakKiB:process.resourceUsage().maxRSS,timings};
  process.stdout.write(JSON.stringify({rows,run}));
} finally {
  await model.dispose();
}
