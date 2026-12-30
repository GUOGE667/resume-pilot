import { analyzeJobRequirements } from "./job-match.ts";
import { retrieveLibrary, type Source } from "./experience-library.ts";
import { actions, runLocalAgent, type Action, type Choose, type Decision, type AgentStep } from "./local-agent.ts";
import { scenarios, type Scenario } from "./decision-cases.ts";

export type Trace = {
  scenario: Scenario;
  skill: string;
  evidence: string | null;
  metricClause?: string;
  decisions: (Decision & { index: number })[];
  steps: Omit<AgentStep, "ms">[];
  proposal: Action | null;
  action: Action;
  question: string;
};

export function scenarioInput(scenario:Scenario) {
  const { jd, section, excerpt, history, review, id } = scenario;
  const items = analyzeJobRequirements(jd,[{ section, excerpt }]);
  const item = items[0];
  if (items.length !== 1 || item.level !== scenario.level)
    throw new Error(id + " 岗位或证据分级变化 " + item?.level);
  const saved = "2026-01-01";
  const entries: Source[] = [];
  if (/^(项目|实习)/.test(section)) entries.push({
    kind: section.startsWith("项目") ? "project" : "experience",
    source:section, text:excerpt, current:true, saved, versionId:"current",
  });
  if (history) entries.push({kind:"project", source:"旧版 · 课程平台", text:history, current:false, saved, versionId:"old"});
  if (review) entries.push({kind:"review", source:"EchoHire · 复盘", text:review, current:false, sameRole:true, saved});
  const library = retrieveLibrary(entries,item);
  return {item,library};
}

export async function evaluateScenario(scenario: Scenario, choose: Choose): Promise<Trace> {
  const {item,library} = scenarioInput(scenario);
  const {id} = scenario;
  const decisions: Trace["decisions"] = [];
  const result = await runLocalAgent(item, async decision=>{
    const index = await choose(decision);
    decisions.push({...decision,index});
    return index;
  },new AbortController().signal,undefined,library);
  const final = decisions.at(-1);
  const proposal = final ? (Object.keys(actions) as Action[]).find(a=>actions[a] === final.choices[final.index]) : null;
  if (result.action==="review" || proposal === undefined || decisions.length > 3 || Boolean(scenario.direct) !== (proposal === null))
    throw new Error(id + " 决策路径异常");
  const steps = result.steps.map(({tool,observation,kind})=>kind ? {tool,observation,kind} : {tool,observation});
  return {scenario,skill:item.label,evidence:item.evidence?.excerpt ?? null,
    ...(item.evidence?.metric ? {metricClause:item.evidence.metric.clause} : {}),
    decisions,steps,proposal,action:result.action,question:result.question};
}

export function counts(row:Trace) {
  return {
    tools:row.steps.filter(step=>step.kind==="tool").length,
    inferences:row.decisions.filter(d=>d.choices.length>1).length,
  };
}

export function summarizeDecisions(rows:Trace[]) {
  const modeled = rows.filter(r=>r.proposal!==null);
  const direct = rows.filter(r=>r.proposal===null);
  const changes = modeled.filter(r=>r.proposal!==r.action);
  const matches = (r:Trace)=>r.action===r.scenario.expected;
  return {
    total:rows.length,
    modeled:modeled.length,
    proposed:modeled.filter(r=>r.proposal===r.scenario.expected).length,
    final:modeled.filter(matches).length,
    direct:direct.length,
    directMatches:direct.filter(matches).length,
    changes:changes.length,
    fixed:changes.filter(matches).length,
    regressed:changes.filter(r=>r.proposal===r.scenario.expected).length,
    misses:rows.filter(r=>!matches(r)).length,
    tools:rows.reduce((n,r)=>n+counts(r).tools,0),
    inferences:rows.reduce((n,r)=>n+counts(r).inferences,0),
  };
}

// Bundlers may reorder JSON object keys. Array order (especially choice order) matters.
function canonical(value: unknown): string {
  return JSON.stringify(value,(_,v)=>v && typeof v==="object" && !Array.isArray(v)
    ? Object.fromEntries(Object.keys(v).sort().map(key=>[key,v[key]])) : v);
}

// Replay recorded choices through current retrieval, tools and policy, never invoke a model.
export async function replayDecisions(rows:Trace[]) {
  if (scenarios.length!==rows.length || new Set(rows.map(r=>r.scenario.id)).size!==rows.length)
    throw new Error("案例数量或编号不一致");
  for (const scenario of scenarios) {
    const row = rows.find(r=>r.scenario.id===scenario.id);
    if (!row) throw new Error(scenario.id+" 缺少案例");
    let cursor = 0;
    const replay = await evaluateScenario(scenario,async ({task,choices})=>{
      const saved = row.decisions[cursor++];
      if (!saved || task!==saved.task || JSON.stringify(choices)!==JSON.stringify(saved.choices))
        throw new Error(scenario.id+" 选择条件变化");
      return saved.index;
    });
    if (cursor!==row.decisions.length || canonical(replay)!==canonical(row))
      throw new Error(scenario.id+" 轨迹不一致");
  }
  return rows.length;
}
