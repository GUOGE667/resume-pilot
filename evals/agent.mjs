import { AutoModelForCausalLM, AutoTokenizer, env } from "@huggingface/transformers";
import { selectAction } from "../public/qwen-choice.mjs";
import { runLocalAgent } from "../lib/local-agent.ts";
import { analyzeJobRequirements } from "../lib/job-match.ts";
import assert from "node:assert/strict";
env.allowRemoteModels = false;
env.localModelPath = process.cwd()+"/outputs/";
const tokenizer = await AutoTokenizer.from_pretrained("qwen",{local_files_only:true});
const model = await AutoModelForCausalLM.from_pretrained("qwen",{dtype:"q8",local_files_only:true,session_options:{intraOpNumThreads:4}});
const cases = [
  ["React","项目经历 1","使用 React 开发选课界面并实现筛选功能。"],
  ["TypeScript","专业技能","TypeScript、Git"],
  ["RAG","个人简介","正在学习 RAG 问答技术。"],
  ["Docker","项目经历 2","维护课程文档和入门指南。"],
  ["SQL","实习经历 1","我用 SQL 编写聚合查询，将日报处理时间缩短至 10 分钟。"],
  ["Python","个人简介","暂无 Python 实践经验。"],
  ["Redis","个人简介","没有 Redis 经验。使用 Redis 开发了缓存模块。"],
];
try {
  for (const [label, section, excerpt] of cases) {
    const [item] = analyzeJobRequirements("需要"+label+"项目实践",[{section,excerpt}]);
    const decisions = [];
    const start = performance.now();
    const result = await runLocalAgent(item, async decision=>{
      const index = await selectAction(tokenizer,model,decision);
      decisions.push(decision.choices[index]);
      return index;
    },new AbortController().signal);
    assert(decisions.length <= 3);
    if (["negative","conflict"].includes(item.level)) assert.equal(decisions.length,0);
    else assert(decisions.length > 0);
    console.log(JSON.stringify({label,level:item.level,decisions,action:result.action,ms:Math.round(performance.now()-start)}));
  }
} finally { await model.dispose(); }
