import test from "node:test";
import assert from "node:assert/strict";
import { analyzeJobRequirements } from "../lib/job-match.ts";
import { createVersionStore, duplicateActiveVersion, updateActiveDraft, deleteInactiveVersion } from "../lib/resume-versions.ts";
import { addReview, parseReviews, buildLibrary, retrieveLibrary } from "../lib/experience-library.ts";
import { runLocalAgent } from "../lib/local-agent.ts";

const saved = "2026-12-01T00:00:00Z";
const quote = "用 TS 开发课程筛选表格，编写用例验证空结果。";
const draft = (description) => ({
  name:"private", email:"secret", title:"前端实习", skills:"React", summary:"开发了 React 应用。",
  projects:[{name:"课程平台", description}], experiences:[], educations:[],
});
const [item] = analyzeJobRequirements("用 TypeScript 开发课程筛选表格",[]);
const history = (text=quote) => updateActiveDraft(
  duplicateActiveVersion(createVersionStore(draft(text)),"copy"),draft("整理文档。"));
const feedback = { role:"前端实习",summary:"补充结果",improvements:["TypeScript 请说明技术取舍。"],strengths:[],actionPlan:[] };
const notes = addReview([],feedback,"a",saved);

test("按技能别名和 JD 上下文找回原句，保留实习出处，删除版本后不残留",()=>{
  const store = history("用 TS 开发注册页面。"+quote);
  store.versions[0].draft.experiences.push({company:"实习单位",description:"用 TS 维护后台。"});
  const result = retrieveLibrary(buildLibrary(store,[]),item);
  assert.equal(result.facts[0].text,quote);
  assert.equal(result.facts[0].source,"主简历 · 项目 1 · 课程平台");
  assert.ok(result.facts.some(f=>f.source.includes("实习单位")));
  assert.deepEqual(retrieveLibrary(buildLibrary(deleteInactiveVersion(store,"base"),[]),item).facts,[]);
});

test("排除示例原句、个人资料和技能清单，重复原句保留当前版本",()=>{
  const store = duplicateActiveVersion(createVersionStore(draft(quote)),"copy");
  assert.deepEqual(buildLibrary(store,[],draft(quote)),[]);
  const entries = buildLibrary(store,[]);
  assert.doesNotMatch(JSON.stringify(entries),/private|secret|React/);
  const result = retrieveLibrary(entries,item);
  assert.deepEqual(result.facts.map(h=>h.current),[true]);
});

test("历史版本中否定、冲突和学习计划不提供引用",()=>{
  for(const text of ["正在学习 TS。","从未使用 TS。","从未使用 TS。"+quote,"TS 由同事负责开发。"]){
    const result = retrieveLibrary(buildLibrary(history(text),[]),item);
    assert.equal(result.facts.length,0,text);
    assert.ok(result.cautions.length);
  }
});

test("复盘按岗位或技能检索，不作为实践，限制数量并拒绝重复和损坏数据",()=>{
  assert.deepEqual(parseReviews(JSON.stringify(notes)),notes);
  assert.throws(()=>parseReviews(JSON.stringify([...notes,...notes])));
  assert.throws(()=>parseReviews('[{"id":"x"}]'));
  assert.throws(()=>addReview(notes,feedback,"b",saved),/已在/);
  assert.throws(()=>addReview(Array(20).fill(notes[0]),{...feedback,role:"新岗位"},"b",saved),/20/);
  const store = createVersionStore(draft(""));
  const result = retrieveLibrary(buildLibrary(store,notes),item);
  assert.deepEqual(result.facts,[]);
  assert.deepEqual(result.advice.map(h=>h.text),[feedback.improvements[0],feedback.summary]);
  const different = updateActiveDraft(store,{...draft(""),title:"后端实习"});
  assert.equal(retrieveLibrary(buildLibrary(different,notes),item).advice.length,1);
});

test("当前缺失证据时可以核对旧版来源，模型只接收派生标签",async()=>{
  const library = retrieveLibrary(buildLibrary(history(quote),notes),item);
  const decisions=[];
  const result = await runLocalAgent(item,async decision=>{
    decisions.push(decision);
    return Math.max(0,decision.choices.indexOf("核对经历来源"));
  },new AbortController().signal,undefined,library);
  assert.match(result.question,/主简历 · 项目 1 · 课程平台/);
  assert.match(JSON.stringify(decisions),/历史项目/);
  assert.match(JSON.stringify(decisions),/可关注技术方法/);
  assert.doesNotMatch(JSON.stringify(decisions),/课程平台|空结果|请说明技术取舍/);
  assert.ok(decisions.length<=3);
});

test("当前已有实践优先追问原文，否定和冲突不会被历史覆盖",async()=>{
  const library = retrieveLibrary(buildLibrary(history(),notes),item);
  for (const text of [quote,"没有使用 TS。",quote+"从未使用 TS。"]){
    const [current] = analyzeJobRequirements("TypeScript",[{section:"项目",excerpt:text}]);
    const result = await runLocalAgent(current,async()=>0,new AbortController().signal,undefined,library);
    assert.doesNotMatch(result.question,/主简历/);
    if (text!==quote) assert.equal(result.action,text===quote+"从未使用 TS。"?"verify":"skip");
  }
});
