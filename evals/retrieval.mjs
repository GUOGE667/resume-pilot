import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import {readFileSync, writeFileSync} from "node:fs";
import {resolve} from "node:path";
import {analyzeJobRequirements} from "../lib/job-match.ts";
import {rankLibrary, retrieveLibrary} from "../lib/experience-library.ts";
import {summarize} from "./retrieval-metrics.mjs";
import {tokens} from "../lib/replay-evaluation.ts";

const hash = data => createHash("sha256").update(data).digest("hex");
function table(file,header) {
  const lines = readFileSync(new URL(file,import.meta.url),"utf8").trim().split(/\r?\n/);
  const columns = lines.shift().split("\t");
  assert.equal(columns.join(" "),header);
  const parsed = lines.map(line=>{
    const fields = line.split("\t");
    assert.equal(fields.length,columns.length);
    assert(fields.every(field=>field.trim()===field && field));
    return Object.fromEntries(columns.map((key,i)=>[key,fields[i]]));
  });
  assert.equal(new Set(parsed.map(r=>r.id)).size,parsed.length);
  return parsed;
}

const corpus = table("retrieval-docs.tsv","skill id kind text");
const queries = table("retrieval-queries.tsv","id skill group relevant jd");
const docs = new Map(corpus.map(d=>[d.id,d]));
assert.equal(corpus.length,80);
assert.equal(queries.length,50);
assert.equal(new Set(corpus.map(d=>d.text)).size,corpus.length);
assert.equal(new Set(queries.map(q=>q.jd)).size,queries.length);
const groups = ["direct","paraphrase","multiple","variant","absent"];
const skills = new Set(queries.map(q=>q.skill));
assert.equal(skills.size,10);
for (const skill of skills) {
  assert.equal(corpus.filter(d=>d.skill===skill).length,8);
  assert.deepEqual(new Set(queries.filter(q=>q.skill===skill).map(q=>q.group)),new Set(groups));
}
// Distinct historical sources avoid constructing a contradiction by merging unrelated drafts.
// Hashing text before sorting avoids using the annotation order as a tie-break.
const sources = corpus.map(({kind,id,text})=>{
  assert(["experience","project","review"].includes(kind));
  return {source:id,kind,text,versionId:kind==="review"?undefined:id,
    current:false,saved:"2026-01-01T00:00:00Z",tie:hash(text)};
}).sort((a,b)=>a.tie<b.tie?-1:a.tie>b.tie?1:0);

async function encode(texts) {
  const path = resolve("outputs/bge/onnx/model_quantized.onnx");
  const digest = hash(readFileSync(path));
  assert.equal(digest,"15b717c382bcb518ba457b93ea6850ede7f4f1cd8937454aa06972366cd19bcc");
  const {pipeline,env} = await import("@huggingface/transformers");
  env.allowRemoteModels = false;
  env.localModelPath = resolve("outputs")+"/";
  const model = await pipeline("feature-extraction","bge",{dtype:"q8",local_files_only:true,device:"cpu"});
  const vectors = new Map();
  try {
    for(const text of new Set(texts)) {
      const {data} = await model(text,{pooling:"cls",normalize:true});
      assert(data.length>0 && data.every(Number.isFinite));
      vectors.set(text,data);
    }
  } finally {await model.dispose();}
  return vectors;
}

const withVectors = process.argv.includes("--vectors");
const writeDashboard = process.argv.includes("--dashboard-write");
assert(!writeDashboard || process.argv.includes("--check"),"Use --check --dashboard-write to validate rankings before exporting");
const vectors = withVectors ? await encode([...sources.map(s=>s.text),...queries.map(q=>q.jd)]) : null;
const methods = ["keyword","bm25",...(withVectors?["bge"]:[])];
function evaluate(sources) {
  return queries.map(({id,skill,group,jd,relevant})=>{
    const item = analyzeJobRequirements(jd,[]).find(it=>it.label===skill);
    assert.equal(item?.jdExcerpt,jd,id);
    const gold = relevant==="-"?[]:relevant.split(",");
    assert.equal(gold.length,group==="absent"?0:group==="multiple"?2:1);
    for(const key of gold) {
      assert.equal(docs.get(key)?.skill,skill);
      assert.notEqual(docs.get(key).kind,"review");
    }
    // The corpus has no duplicates, current drafts or shared version IDs. Single-source
    // eligibility therefore matches the production filter before its top-three limit.
    const pool = sources.filter(s=>rankLibrary([s],item).facts.length);
    assert.equal(pool.length,5,"Unexpected eligible candidate count for "+id);
    for (const candidate of pool) {
      // Fixtures 6, 7, 8 in each skill are a plan, denial and interview advice.
      assert(!/[678]$/.test(candidate.source),"Ineligible citation "+candidate.source);
    }
    const ranked = score=>pool.map(s=>({id:s.source,value:score(s.text)}))
      .sort((a,b)=>b.value-a.value).slice(0,3).map(s=>s.id);
    const query = tokens(jd);
    const keyword = ranked(text=>[...tokens(text)].filter(t=>query.has(t)).length);
    const bm25 = rankLibrary(sources,item).facts.slice(0,3).map(hit=>hit.source);
    assert(bm25.every(key=>pool.some(s=>s.source===key)));
    assert.equal(bm25.length,Math.min(pool.length,3));
    const row = {id,group,relevant:gold,keyword,bm25};
    if(vectors) {
      const q = vectors.get(jd);
      row.bge = ranked(text=>vectors.get(text).reduce((sum,x,i)=>sum+x*q[i],0));
    }
    return row;
  });
}
const results = evaluate(sources);
const filtered = results.map((row,i)=>{
  const {skill,jd} = queries[i];
  const item = analyzeJobRequirements(jd,[]).find(it=>it.label===skill);
  const {facts,uncertain} = retrieveLibrary(sources,item);
  return {...row,ranked:facts.map(hit=>hit.source),review:uncertain.map(hit=>hit.source)};
});
const metrics = summarize(filtered);
const visible = summarize(filtered.map(r=>({...r,ranked:[...r.ranked,...r.review].slice(0,3)})));
console.log("Including manual review (first three)",visible);
const missed = filtered.filter(r=>r.relevant.length && !r.ranked.length).map(r=>r.id);
console.log("任务过滤后",metrics,"有答案但拒绝",missed,"无答案仍返回",
  filtered.filter(r=>!r.relevant.length && r.ranked.length).map(r=>r.id));
const reverse = evaluate([...sources].reverse());
const summary = {};
for(const method of methods) {
  const rows = results.map(row=>({...row,ranked:row[method]}));
  const reversed = summarize(reverse.map(row=>({...row,ranked:row[method]})));
  summary[method] = {...summarize(rows),reverseFirst:reversed.first,
    orderSensitive:results.filter((r,i)=>r.relevant.length && r[method][0]!==reverse[i][method][0]).map(r=>r.id)};
  console.log(method,summary[method]);
  for(const group of groups.slice(0,-1)) {
    const subset = summarize(rows.filter(row=>row.group===group));
    console.log(group,subset.first+"/"+subset.n);
  }
}
const report = {dataset:hash(JSON.stringify({corpus,queries})),summary,results};
const file = new URL("./retrieval-results.json",import.meta.url);
if(process.argv.includes("--write")) {
  assert(withVectors,"Only a complete run can update the snapshot");
  const metadata = JSON.stringify({dataset:report.dataset,summary},null,2).slice(0,-2);
  writeFileSync(file,metadata+',\n  "results": [\n    '+results.map(r=>JSON.stringify(r)).join(",\n    ")+'\n  ]\n}\n');
}
if(process.argv.includes("--check")) {
  const expected = JSON.parse(readFileSync(file,"utf8"));
  assert.equal(report.dataset,expected.dataset,"Review dataset changes before refreshing results");
  for(const method of methods) assert.deepEqual(summary[method],expected.summary[method]);
  assert.equal(results.length,expected.results.length);
  results.forEach((row,i)=>{
    const {bge,...base} = expected.results[i];
    assert.deepEqual(row,withVectors?{...base,bge}:base,row.id);
  });
  console.log("Matched saved rankings:",methods.join(", "));
  assert(visible.first>=28 && visible.falseReturns<=2,"检查含手动核对的前三条材料");
  assert(metrics.first>=24 && metrics.falseReturns===0,"检查可直接引用的漏检与误推荐");

  // Export only the synthetic fixtures and ranked IDs. A normal CI run has no
  // model weights, so check the saved vector rankings against the same candidate
  // pool and summary. --vectors --check also reproduces all embeddings above.
  const dashboard = {
    dataset:report.dataset,
    docs:Object.fromEntries(corpus.map(d=>[d.id,d.text])),
    sources:sources.map(({source,kind,text,versionId,current,saved})=>({
      source,kind,text,...(versionId ? {versionId} : {}),current,saved,
    })),
    queries:filtered.map(({id,group,relevant,keyword,bm25,ranked:direct,review},i)=>{
      const {skill,jd} = queries[i];
      const item = analyzeJobRequirements(jd,[]).find(it=>it.label===skill);
      const eligible = new Set(rankLibrary(sources,item).facts.map(hit=>hit.source));
      const bge = expected.results[i].bge;
      assert(Array.isArray(bge) && bge.length===3 && bge.every(key=>eligible.has(key)),id);
      assert.equal(new Set([...direct,...review]).size,direct.length+review.length,id);
      assert([...direct,...review].every(key=>eligible.has(key)),id);
      return {id,skill,group,jd,relevant,keyword,bm25,bge,direct,review};
    }),
  };
  const savedBge = summarize(dashboard.queries.map(q=>({relevant:q.relevant,ranked:q.bge})));
  for(const [metric,value] of Object.entries(savedBge)) assert.equal(value,expected.summary.bge[metric],metric);
  const dashboardFile = new URL("./dashboard.json",import.meta.url);
  if(writeDashboard) writeFileSync(dashboardFile,JSON.stringify(dashboard)+"\n");
  assert.deepEqual(JSON.parse(readFileSync(dashboardFile,"utf8")),dashboard,
    "Dashboard drift. Review the changes, then run node --experimental-strip-types evals/retrieval.mjs --check --dashboard-write");
  console.log("Dashboard verified:",dashboard.queries.length,"queries,",dashboard.sources.length,"sources");
}
