import assert from "node:assert/strict";
import test from "node:test";
import { analyzeDraftJobRequirements } from "../lib/version-compare.ts";
import { planReview, previewAddition, reviewTools } from "../lib/evidence-coach.ts";

test("工具重试有上限，空 JD 提前退出，失败保留轨迹", () => {
  let calls = 0;
  const plan = planReview(base, [], undefined, {...reviewTools, retrieve(draft) {
    if (++calls === 1) throw new Error("temporary");
    return reviewTools.retrieve(draft);
  }});
  assert.deepEqual(plan.events.map(e => e.tool), ["parse","retrieve","retrieve","ask"]);
  assert.equal(plan.events[1].outcome,"retry");
  assert(plan.events.every(e=>Number.isFinite(e.ms)&&e.ms>=0));
  assert.equal(plan.failed,false);
  const failed = planReview(base, [], undefined, {...reviewTools, ask:()=>""});
  assert.equal(failed.failed,true);
  assert(failed.events.at(-1).ms>=0);
  assert.deepEqual(failed.events.slice(-2).map(e=>e.outcome),["retry","failed"]);
  assert.equal(planReview({...base,jobDescription:""},[]).events.length,1);
});
import { createVersionStore, duplicateActiveVersion, updateActiveDraft, selectVersion, activeVersion } from "../lib/resume-versions.ts";

const base = {title:"RAG 工程师", skills:"", summary:"", jobDescription:"需要 RAG 项目经验",
  educations:[], experiences:[], projects:[{name:"课程助手", role:"开发", description:"整理了课程文档。"}]};
const assess = (summary, extra={}) => analyzeDraftJobRequirements({...base, summary, ...extra})[0];

test("求职方向不能充当实践，职位、项目名和技能清单仅作上下文", () => {
  assert.equal(assess("").level,"missing");
  assert.equal(assess("",{skills:"开发 RAG"}).level,"mention");
  assert.equal(assess("",{projects:[{name:"开发 RAG",role:"开发",description:"实现登录功能"}]}).level,"mention");
});
test("不把计划、否定和其他子句当作经历，冲突展示两处原文", () => {
  assert.equal(assess("暂无 RAG 项目经验").level,"negative");
  assert.equal(assess("准备开发 RAG 系统").level,"learning");
  assert.equal(assess("搭建业务平台，了解 RAG").level,"learning");
  const item = assess("没有 RAG 经验。使用 RAG 开发了课程助手。");
  assert.equal(item.level,"conflict");
  assert.match(item.evidence.excerpt,/课程助手/);
  assert.match(item.contrary.excerpt,/没有/);
});
test("项目实践优先于简介，跳过后不再重复追问", () => {
  const draft = {...base,summary:"了解 RAG",projects:[...base.projects,{name:"检索",role:"学生",description:"构建 RAG 问答服务"}]};
  const plan = planReview(draft,[]);
  assert.equal(plan.focus.evidence.section,"项目经历 2");
  assert.equal(plan.destination,1);
  assert.equal(planReview(draft,["RAG"]).focus,undefined);
});
test("预览只使用所填文本，另存后可切回未变的原版本", () => {
  const target = {kind:"projects",index:0};
  const text = "我用 RAG 实现课程检索并验证出处。";
  const draft = structuredClone(base);
  const preview = previewAddition(draft,target,"RAG",text);
  assert.equal(preview.level,"practice");
  assert.equal(preview.durations.length,2);
  assert(preview.durations.every(ms=>Number.isFinite(ms)&&ms>=0));
  assert.equal(preview.next.projects[0].description,base.projects[0].description+"\n"+text);
  assert.deepEqual(draft,base);
  const store = updateActiveDraft(duplicateActiveVersion(createVersionStore(base),"changed"),preview.next);
  assert.deepEqual(activeVersion(selectVersion(store,"base")).draft,base);
  assert.throws(()=>previewAddition(preview.next,target,"RAG",text),/重复/);
  assert.throws(()=>previewAddition({...draft,summary:"暂无 RAG 经验"},target,"RAG",text),/冲突/);
  assert.throws(()=>previewAddition(draft,target,"RAG","短"),/至少/);
});
