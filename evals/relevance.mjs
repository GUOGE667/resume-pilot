import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {analyzeJobRequirements} from "../lib/job-match.ts";
import {rankLibrary, retrieveLibrary} from "../lib/experience-library.ts";
import {minimumCoverage, taskCoverage, taskTerms} from "../lib/task-relevance.ts";

const rows = readFileSync(new URL("./relevance.tsv",import.meta.url),"utf8")
  .trim().split(/\r?\n/).slice(1).map(line=>{
    const [split,skill,jd,text,target] = line.split("\t");
    const item = analyzeJobRequirements(jd,[]).find(x=>x.label===skill);
    assert(item && ["0","1"].includes(target),jd);
    const entries = [{source:skill,kind:"project",text,current:false,saved:"2026-01-01"}];
    assert.equal(rankLibrary(entries,item).facts.length,1,text);
    const result = retrieveLibrary(entries,item);
    return {split,skill,jd,text,expected:target==="1",score:taskCoverage(taskTerms(item),text),
      recommended:result.facts.length>0,visible:result.facts.length+result.uncertain.length>0};
  });
const dev = rows.filter(r=>r.split==="dev");
const test = rows.filter(r=>r.split==="test");
assert.equal(dev.length,20);
assert.equal(test.length,20);
assert(!test.some(t=>dev.some(d=>d.skill===t.skill)));
const errors = (data,predict)=>data.filter(r=>predict(r)!==r.expected);
const grid = [0,0.1,0.2,0.3,0.4,0.5,0.6,0.7,0.8,0.9,1];
const scores = grid.map(t=>({t,errors:errors(dev,r=>r.score>=t).length}));
console.log("Dev",scores);
if(process.argv.includes("--dev")) process.exit(0);
const mistakes = errors(test,r=>r.recommended);
console.log("含待核对",errors(test,r=>r.visible).map(r=>[r.skill,r.expected]));
const falsePositives = mistakes.filter(r=>!r.expected);
const falseNegatives = mistakes.filter(r=>r.expected);
console.log({minimumCoverage,falsePositives:falsePositives.map(r=>r.skill),
  falseNegatives:falseNegatives.map(r=>r.skill)});
assert.equal(test.filter(r=>r.expected).length,10);
assert(falsePositives.length<=3 && falseNegatives.length<=3);
