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

test("旧版经历也按同一来源检查量化结果，保留核对提醒并排除同事数字",async()=>{
  const [sql] = analyzeJobRequirements("熟悉 SQL",[]);
  for (const prefix of ["","同事","预计"]) {
    const text = "我用 SQL 编写聚合查询，"+prefix+"将日报耗时降到 27 分钟。";
    const library = retrieveLibrary(buildLibrary(history(text),[]),sql);
    const result = await runLocalAgent(sql,async decision=>{
      assert.doesNotMatch(JSON.stringify(decision),/课程平台|聚合查询|日报|27/);
      return 0;
    },new AbortController().signal,undefined,library);
    assert.match(result.question,/请先核对.*主简历/);
    assert.equal(result.question.includes("比较基准"),!prefix,text);
    assert.equal(result.steps.some(s=>s.observation.includes("结果缺少")),!!prefix,text);
  }
});

test("量化结果的任务词不能单独解除当前实践与岗位任务的不匹配",async()=>{
  const text = "我用 SQL 编写聚合查询，将日报处理时间缩短至 10 分钟。";
  const [sql] = analyzeJobRequirements("使用 SQL 开发日报处理",[{section:"项目经历 1",excerpt:text}]);
  const library = retrieveLibrary(buildLibrary(createVersionStore(draft(text)),[]),sql);
  assert(sql.evidence.metric);
  assert.equal(library.currentMismatch,true);
  assert.equal(library.taskMissing,true);
  assert.equal(library.facts.length,0);
  const [empty] = analyzeJobRequirements(sql.jdExcerpt,[]);
  assert.equal(retrieveLibrary(buildLibrary(history(text),[]),empty).taskMissing,true);
  const related = "我用 SQL 编写日报处理查询，将运行时间缩短至 10 分钟。";
  assert.equal(retrieveLibrary(buildLibrary(history(related),[]),empty).facts[0].text,related);
  const result = await runLocalAgent(sql,()=>assert.fail("不得直接推理"),new AbortController().signal,undefined,library);
  assert.equal(result.action,"skip");
});

test("运行统计按去重后的候选计算，保留展示截断前总数和真实耗时",()=>{
  const texts = [quote,quote,"用 TS 开发课程直播播放器。","用 TS 开发看板。",
    ...[1,2,3,4].map(i=>"用 TS 开发课程筛选表格第"+i+"版。")];
  const library = retrieveLibrary(buildLibrary(history(texts.join("")),notes),item);
  const s = library.stats;
  assert.equal(library.facts.length,3);
  assert.deepEqual([s.candidates,s.passed,s.pending,s.excluded],[7,5,1,1]);
  assert.equal(s.best,1);
  assert(s.scanned>s.candidates && s.rankMs>=0 && s.filterMs>=0);
  assert.doesNotMatch(JSON.stringify(s),/课程|TS|技术取舍/);
  const broad = analyzeJobRequirements("熟悉 TS",[])[0];
  assert.equal(retrieveLibrary(buildLibrary(history(),[]),broad).stats.best,null);
});

test("同技能不同任务不提供引用，复盘与被否定的细节不解除限制",async()=>{
  const [task] = analyzeJobRequirements("用 TypeScript 开发课程筛选表格",[]);
  const entries = buildLibrary(history("使用 TS 开发看板，但没有开发课程筛选表格。"),notes);
  const result = retrieveLibrary(entries,task);
  assert.equal(result.taskMissing,true);
  assert.equal(result.facts.length,0);
  assert.equal(result.uncertain.length,0);
  const agent = await runLocalAgent(task,()=>assert.fail("不该调用模型"),new AbortController().signal,undefined,result);
  assert.equal(agent.action,"skip");
  assert.doesNotMatch(agent.question,/主简历/);
});

test("仅局部重合的经历只能人工查看，证据充分时可直接引用",()=>{
  const result = retrieveLibrary(buildLibrary(history("用 TS 开发课程直播播放器。"+quote),[]),item);
  assert.deepEqual(result.facts.map(hit=>hit.text),[quote]);
  assert.deepEqual(result.uncertain.map(hit=>hit.text),["用 TS 开发课程直播播放器。"]);
  assert.equal(result.taskMissing,false);
});

test("当前版同技能不同任务不代替旧版，技能清单与相邻分句不引入任务限制",async()=>{
  const current = "使用 TS 开发看板。";
  const [task] = analyzeJobRequirements(item.jdExcerpt,[{section:"项目经历",excerpt:current}]);
  const entries = buildLibrary(updateActiveDraft(history(),draft(current)),[]);
  const library = retrieveLibrary(entries,task);
  assert.equal(library.currentMismatch,true);
  const result = await runLocalAgent(task,async()=>0,new AbortController().signal,undefined,library);
  assert.match(result.question,/主简历/);
  const [general] = analyzeJobRequirements("熟悉 TypeScript、React，使用 Python 清洗日志",[]);
  assert.equal(retrieveLibrary(entries,general).facts.length,2);
});

test("按技能别名和 JD 上下文找回原句，保留实习出处，删除版本后不残留",()=>{
  const store = history("用 TS 开发注册页面。"+quote);
  store.versions[0].draft.experiences.push({company:"实习单位",description:"用 TS 维护后台。"});
  const result = retrieveLibrary(buildLibrary(store,[]),item);
  assert.equal(result.facts[0].text,quote);
  assert.equal(result.facts[0].source,"主简历 · 项目 1 · 课程平台");
  assert.equal(result.facts.length,1);
  assert.equal(result.uncertain.length,0);
  const [broad] = analyzeJobRequirements("熟悉 TypeScript",[]);
  assert.ok(retrieveLibrary(buildLibrary(store,[]),broad).facts.some(f=>f.source.includes("实习单位")));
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
