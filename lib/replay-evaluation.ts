import { analyzeJobRequirements } from "./job-match.ts";
import { rankLibrary, retrieveLibrary, type Source } from "./experience-library.ts";
import type { Query } from "./dashboard.ts";

export function tokens(text:string) {
  const terms = new Set<string>();
  for (const [word] of text.normalize("NFKC").toLowerCase().matchAll(/[a-z][a-z0-9.+#-]*|\p{Script=Han}+/gu)) {
    if (/^[a-z]/.test(word)) terms.add(word.replace(/\.$/,""));
    else for(let i=1;i<word.length;i++) terms.add(word.slice(i-1,i+1));
  }
  return terms;
}

// Preserve input order for ties. The fixture is sorted by the hash of each sentence.
export function replayQuery(q:Query, sources:Source[]): Query {
  const item = analyzeJobRequirements(q.jd,[]).find(it=>it.label===q.skill);
  if (!item) throw new Error("无法识别评测要求 "+q.id);
  const pool = rankLibrary(sources,item).facts;
  const eligible = new Set(pool.map(s=>s.source));
  const query = tokens(q.jd);
  const keyword = sources.filter(s=>eligible.has(s.source))
    .map(s=>({id:s.source,score:[...tokens(s.text)].filter(t=>query.has(t)).length}))
    .sort((a,b)=>b.score-a.score).slice(0,3).map(s=>s.id);
  const {facts,uncertain} = retrieveLibrary(sources,item);
  return {...q,keyword,bm25:pool.slice(0,3).map(s=>s.source),
    direct:facts.map(s=>s.source),review:uncertain.map(s=>s.source)};
}

export function differs(row:Query, reference:Query) {
  return (["keyword","bm25","direct","review"] as const)
    .some(key=>row[key].join(",")!==reference[key].join(","));
}
