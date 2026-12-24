import { runLocalAgent, actions, type Action, type Choose } from "./local-agent.ts";
import { scenarios } from "./decision-cases.ts";
import { counts, scenarioInput, type Trace } from "./decision-evaluation.ts";
import { adaptiveTally, tally, type Ballot, type VoteStop } from "./order-vote.ts";

export type VoteCase = {
  id:string;
  ballots:Ballot[];
  winner:Action | null;
  action:Action | "review";
  calls:number;
  stop?:VoteStop;
};

type Strategy = "vote" | "adaptive";
export async function runVoteCase(reference:Trace,choose:Choose,mode:Strategy="vote"):Promise<VoteCase> {
  const scenario = scenarios.find(s=>s.id===reference.scenario.id);
  if (!scenario) throw new Error("案例编号无效");
  const {item,library} = scenarioInput(scenario);
  const final = reference.decisions.at(-1);
  const toolRounds = Math.max(0,reference.decisions.length-1);
  let cursor = 0, calls = 0;
  const result = await runLocalAgent(item,async decision=>{
    const round = cursor++;
    if (!final) throw new Error("规则直达时不应调用模型");
    const saved = round<toolRounds ? reference.decisions[round] : final;
    if (saved.task!==decision.task ||
        (round<=toolRounds && JSON.stringify(saved.choices)!==JSON.stringify(decision.choices)))
      throw new Error(scenario.id+" 任务或选项变化");
    const index = await choose(decision);
    if (decision.choices.length>1) calls++;
    if (round<=toolRounds && index!==saved.index)
      throw new Error(scenario.id+" 原顺序选择发生变化，请先核对单次基线");
    return index;
  },new AbortController().signal,undefined,library,mode);
  const ballots = result.vote?.ballots ?? [];
  if (Boolean(scenario.direct)!==(result.vote===undefined) || cursor!==toolRounds+ballots.length ||
      (!result.vote && result.action!==reference.action))
    throw new Error(scenario.id+" 投票路径异常");
  return {id:scenario.id,ballots,winner:result.vote?.winner ?? null,action:result.action,calls,
    ...(result.vote?.stop ? {stop:result.vote.stop} : {})};
}

// This replays the original tool history and every recorded final menu through the editor's controller.
export async function replayVotes(rows:Trace[],cases:VoteCase[],mode:Strategy="vote") {
  const summary = summarizeVotes(rows,cases,mode);
  for (const row of rows) {
    const entry = cases.find(c=>c.id===row.scenario.id)!;
    const toolRounds = row.decisions.length-1;
    let cursor = 0;
    const result = await runVoteCase(row,async decision=>{
      const i = cursor++;
      if (i<toolRounds) return row.decisions[i].index;
      const ballot = entry.ballots[i-toolRounds];
      if (!ballot || ballot.order.some((a,j)=>actions[a]!==decision.choices[j]))
        throw new Error(entry.id+" 选项不一致");
      return ballot.index;
    },mode);
    if (result.action!==entry.action || result.winner!==entry.winner || result.calls!==entry.calls || result.stop!==entry.stop)
      throw new Error(entry.id+" 决策不一致");
  }
  return summary.total;
}

export function summarizeVotes(rows:Trace[],cases:VoteCase[],mode:Strategy="vote") {
  if (rows.length!==scenarios.length || cases.length!==rows.length ||
      new Set(cases.map(c=>c.id)).size!==cases.length ||
      new Set(rows.map(r=>r.scenario.id)).size!==rows.length)
    throw new Error("案例数或编号异常");
  let direct=0, originalMatches=0, matches=0, reviews=0, calls=0, originalCalls=0, corrected=0, deferredErrors=0;
  for (const row of rows) {
    const entry = cases.find(c=>c.id===row.scenario.id);
    if (!entry) throw new Error("案例缺失");
    const {ballots,winner,action} = entry;
    if (row.proposal===null) {
      if (ballots.length || winner!==null || entry.calls!==0 || row.action!==action || entry.stop!==undefined)
        throw new Error("规则直达记录异常");
      direct++;
      continue;
    }
    const menu = row.decisions.at(-1)!.choices;
    const options = menu.map(label=>(Object.keys(actions) as Action[]).find(a=>actions[a]===label)!);
    const base = counts(row).inferences;
    const result = mode==="adaptive" ? adaptiveTally(options,ballots) : {...tally(options,ballots),stop:undefined};
    if (result.winner!==winner || result.stop!==entry.stop || (winner===null)!==(action==="review") ||
        (action!=="review" && !options.includes(action)) || entry.calls!==base+ballots.length-1 ||
        ballots[0].index!==row.decisions.at(-1)!.index)
      throw new Error("投票结果异常");
    const expected = row.scenario.expected;
    if (row.action===expected) originalMatches++;
    if (action==="review") {
      reviews++;
      if (row.action!==expected) deferredErrors++;
    } else {
      if (action===expected) matches++;
      if (action!==winner) corrected++;
    }
    calls+=entry.calls;
    originalCalls+=base;
  }
  const modeled = rows.length-direct, covered = modeled-reviews;
  return {total:rows.length,modeled,direct,originalMatches,originalErrors:modeled-originalMatches,
    matches,errors:covered-matches,covered,reviews,deferredErrors,corrected,calls,originalCalls};
}
