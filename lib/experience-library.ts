import { evidenceForSkill, matchSkill, type JobRequirement } from "./job-match.ts";
import { taskTerms, coversTask, taskCoverage, reviewCoverage, minimumCoverage } from "./task-relevance.ts";
import type { ResumeVersionStore } from "./resume-versions.ts";
import type { ResumeDraft } from "./resume-backup.ts";

export const REVIEW_KEY = "resumepilot-review-notes-v1";
export type ReviewNote = { id: string; role: string; saved: string; lines: string[] };
type Feedback = {role:string; summary:string; strengths:string[]; improvements:string[]; actionPlan:string[]};
export type Source = {
  kind: "project" | "experience" | "review";
  source: string;
  text: string;
  current: boolean;
  saved: string;
  sameRole?: boolean;
  versionId?: string;
};
export type LibraryHit = Source & { level: JobRequirement["level"]; score: number; taskExcerpt?: string };
export type LibraryResult = { facts: LibraryHit[]; advice: LibraryHit[]; cautions: LibraryHit[];
  uncertain: LibraryHit[]; taskMissing: boolean; currentMismatch: boolean;
  stats:{scanned:number; candidates:number; passed:number; pending:number; excluded:number;
    terms:number; best:number|null; rankMs:number; filterMs:number} };

export function addReview(notes: ReviewNote[], feedback: Feedback, id: string, saved: string) {
  const lines = [...new Set([feedback.summary,...feedback.improvements,...feedback.actionPlan,...feedback.strengths]
    .map(s => s.trim()).filter(Boolean))];
  const role = feedback.role.trim() || "未命名岗位";
  if (!lines.length || lines.length > 40 || lines.some(s=>s.length>2000) || role.length>120)
    throw new Error("复盘为空或过长，无法加入经历库。");
  if (notes.some(note => note.role === role && JSON.stringify(note.lines) === JSON.stringify(lines)))
    throw new Error("该复盘已在经历库中。");
  if (notes.length >= 20) throw new Error("最多保存 20 份复盘，请先移除不需要的记录。");
  return [{id, saved, role, lines}, ...notes];
}

export function parseReviews(raw:string|null): ReviewNote[] {
  if (raw === null) return [];
  const list = JSON.parse(raw);
  if (!Array.isArray(list) || list.length > 20 || !list.every(n => n && typeof n.id === "string"
    && n.id && typeof n.role === "string" && n.role.length <= 120 && typeof n.saved === "string"
    && Number.isFinite(Date.parse(n.saved)) && Array.isArray(n.lines) && n.lines.length > 0
    && n.lines.length <= 40 && n.lines.every((line:unknown)=>typeof line === "string" && line.length <= 2000))
    || new Set(list.map(n=>n.id)).size !== list.length) throw new Error("复盘记录无法读取");
  return list;
}

// Keep punctuation and the complete claim. Don't splice unrelated clauses into a quote.
function sentences(text: string) {
  return (text.match(/[^。！？；;\r\n]+[。！？；;]?/gu) ?? []).map(line=>line.trim()).filter(Boolean);
}
const normalize = (s:string) => s.normalize("NFKC").toLowerCase().replace(/\s+/g," ").trim().replace(/[。！？；;.]$/,"");

export function buildLibrary(store:ResumeVersionStore, notes:ReviewNote[], sample?:ResumeDraft): Source[] {
  const excluded = new Set([...(sample?.projects ?? []),...(sample?.experiences ?? [])]
    .flatMap(entry=>sentences(entry.description)).map(normalize));
  const entries:Source[] = [];
  for (const version of store.versions) {
    for (const kind of ["projects","experiences"] as const) {
      version.draft[kind].forEach((entry,index)=>{
        const name = "name" in entry ? entry.name : entry.company;
        const section = (kind === "projects" ? "项目" : "实习") + " " + (index+1);
        const source = [version.name,section,name.trim()].filter(Boolean).join(" · ");
        for (const text of sentences(entry.description)) {
          if (excluded.has(normalize(text))) continue;
          entries.push({kind:kind === "projects" ? "project" : "experience",source,text,
            current:version.id === store.activeId,saved:version.updatedAt,versionId:version.id});
        }
      });
    }
  }
  for (const note of notes) {
    const role = store.versions.find(v=>v.id === store.activeId)?.draft.title.trim();
    for (const text of note.lines.flatMap(sentences)) {
      entries.push({kind:"review",source:"EchoHire · "+note.role,text,current:false,saved:note.saved,
        sameRole:!!role && normalize(note.role) === normalize(role)});
    }
  }
  return entries;
}

// Latin terms and adjacent Chinese characters support short queries without a remote tokenizer.
function terms(text:string) {
  const words:string[] = [];
  for (const [token] of normalize(text).matchAll(/[a-z][a-z0-9.+#-]*|\p{Script=Han}+/gu)) {
    if (/^[a-z]/.test(token)) words.push(token.replace(/\.$/,""));
    else for(let i=1;i<token.length;i++) words.push(token.slice(i-1,i+1));
  }
  return words;
}

// Ranking only. Retain the original BM25 baseline for offline comparisons.
export function rankLibrary(entries:Source[], item: JobRequirement) {
  const query = new Set(terms(item.jdExcerpt));
  const df = new Map<string,number>();
  const docs = entries.flatMap(entry=>{
    const {level,evidence} = matchSkill(item.label,{section:entry.kind === "review" ? "复盘" : "项目经历",excerpt:entry.text});
    // Advice with no skill mention can be found through a matching role, never as evidence.
    if (level === "missing" && !(entry.kind === "review" &&
      (entry.sameRole || evidenceForSkill(item.label,{section:"复盘",excerpt:entry.source}) !== "missing"))) return [];
    const words = terms(entry.text);
    const counts = new Map<string,number>();
    for(const word of words) if(query.has(word)) counts.set(word,(counts.get(word) ?? 0)+1);
    for(const word of counts.keys()) df.set(word,(df.get(word) ?? 0)+1);
    // Rank the complete sentence, but a metric alone cannot establish the task.
    const source = evidence?.metric ? {...entry,taskExcerpt:evidence.excerpt} : entry;
    return [{entry:source,level,counts,length:words.length}];
  });
  // Don't turn a contradiction into a reusable claim by splitting it into sentences.
  const disputed = new Set(docs.filter(d=>d.entry.versionId && (d.level==="negative" || d.level==="conflict"))
    .map(d=>d.entry.versionId));
  const avg = docs.reduce((n,d)=>n+d.length,0)/docs.length || 1;
  const ranked = docs.map(({entry,level,counts,length})=>{
    if (level==="practice" && entry.versionId && disputed.has(entry.versionId)) level="conflict";
    let score=0;
    for(const [word,tf] of counts) {
      const idf = Math.log((docs.length+1)/((df.get(word) ?? 0)+0.5));
      score += idf * tf * 2.2 / (tf + 1.2 * (0.25 + 0.75 * length / avg));
    }
    return {...entry,level,score};
  }).sort((a,b)=>Number(b.current)-Number(a.current) || b.score-a.score || Date.parse(b.saved)-Date.parse(a.saved));
  const result:{facts:LibraryHit[];advice:LibraryHit[];cautions:LibraryHit[]}={facts:[],advice:[],cautions:[]};
  const seen = new Set<string>();
  for (const hit of ranked) {
    const key = (hit.kind==="review" ? "review:" : "resume:") + normalize(hit.text);
    if (seen.has(key)) continue;
    seen.add(key);
    const bucket = hit.kind==="review" ? result.advice : hit.level==="practice" ? result.facts : result.cautions;
    bucket.push(hit);
  }
  // Prefer new material while retaining current-version citations for verification.
  result.facts.sort((a,b)=>Number(a.current)-Number(b.current));
  result.advice.sort((a,b)=>Number(a.level==="missing")-Number(b.level==="missing"));
  return result;
}

export function retrieveLibrary(entries:Source[], item: JobRequirement): LibraryResult {
  const start = performance.now();
  const {facts,advice,cautions} = rankLibrary(entries,item);
  const ranked = performance.now();
  let best:number|null = null;
  const task = taskTerms(item);
  const relevant:LibraryHit[] = [], uncertain:LibraryHit[] = [];
  for (const hit of facts) {
    const score = taskCoverage(task,hit.taskExcerpt ?? hit.text);
    if (task.size) best = Math.max(best ?? 0,score);
    if (score>=minimumCoverage) relevant.push(hit);
    else if (score>=reviewCoverage) uncertain.push(hit);
  }
  const currentMismatch = item.level==="practice" && !coversTask(task,item.evidence?.excerpt ?? "");
  const taskMissing = !!task.size && !relevant.length && (item.level!=="practice" || currentMismatch);
  return {facts:relevant.slice(0,3),advice:advice.slice(0,2),cautions:cautions.slice(0,2),
    stats:{scanned:entries.length,candidates:facts.length,passed:relevant.length,pending:uncertain.length,
      excluded:facts.length-relevant.length-uncertain.length,terms:task.size,best,
      rankMs:ranked-start,filterMs:performance.now()-ranked},
    uncertain:uncertain.slice(0,3),taskMissing,currentMismatch};
}

export function libraryGuidance(result:LibraryResult) {
  if (result.taskMissing) return "没有找到足以支持这项任务的原句，暂不推荐引用。做过类似工作时，可以手动补充具体做法，也可以跳过。";
  const first = result.facts[0];
  if (first && !first.current) return "旧版有相关描述。请核对是否属于同一段经历，再补充你的贡献和验收方式。";
  if (first) return "当前版本已有实践描述。可以核对验证方法或交付结果。";
  if (result.advice.length) return "找到了面试建议。请先回忆真实经历，再决定是否补充。";
  return "没有找到可引用的实践。没有相关经历时可以跳过。";
}
