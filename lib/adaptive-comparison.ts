import type { Trace } from "./decision-evaluation.ts";
import { summarizeVotes, type VoteCase } from "./vote-evaluation.ts";

// Compare the same menus by content, because the two modes schedule them differently.
export function compareStrategies(rows:Trace[],full:VoteCase[],adaptive:VoteCase[]) {
  const before = summarizeVotes(rows,full);
  const after = summarizeVotes(rows,adaptive,"adaptive");
  let majority=0, impossible=0, complete=0, aligned=0, changed=0, released=0;
  for (const current of adaptive) {
    const reference = full.find(c=>c.id===current.id)!;
    for (const ballot of current.ballots) {
      const original = reference.ballots.find(b=>b.order.length===ballot.order.length &&
        b.order.every((a,i)=>a===ballot.order[i]));
      if (!original || original.index!==ballot.index) throw new Error(current.id+" 同一排列的模型选择发生变化");
    }
    if (!current.stop) continue;
    if (current.stop==="majority") majority++;
    else if (current.stop==="impossible") impossible++;
    else complete++;
    if (current.winner===reference.winner && current.action===reference.action) aligned++;
    else changed++;
    if (reference.action==="review" && current.action!=="review") released++;
  }
  return {before,after,majority,impossible,complete,aligned,changed,released,saved:before.calls-after.calls};
}
