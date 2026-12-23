import { counts, summarizeDecisions, type Trace } from "./decision-evaluation.ts";
import { actions } from "./local-agent.ts";

export type OrderSample = { id:string; reversedIndex:number; proposal:string; action:string };

export function summarizeOrder(samples:OrderSample[], rows:Trace[]) {
  const items = rows.filter(row=>row.proposal!==null);
  if (!items.length || items.length!==samples.length || new Set(samples.map(s=>s.id)).size!==items.length)
    throw new Error("倒序案例数量或编号异常");
  const choices = items.flatMap(row=>row.decisions.filter(d=>d.choices.length>1));
  let changed = 0, proposed = 0, final = 0;
  for (const row of items) {
    const sample = samples.find(s=>s.id===row.scenario.id);
    const options = row.decisions.at(-1)!.choices;
    if (!sample || !Number.isInteger(sample.reversedIndex) || sample.reversedIndex<0 ||
        sample.reversedIndex>=options.length || !Object.hasOwn(actions,sample.proposal) ||
        options[options.length-1-sample.reversedIndex]!==actions[sample.proposal as keyof typeof actions] ||
        !Object.hasOwn(actions,sample.action)) throw new Error("倒序选择无效");
    if (row.proposal!==sample.proposal) changed++;
    if (row.scenario.expected===sample.proposal) proposed++;
    if (row.scenario.expected===sample.action) final++;
  }
  return {first:choices.filter(c=>c.index===0).length,choices:choices.length,changed,proposed,final,total:items.length};
}

export type Profile = {
  modelId: string;
  revision: string;
  weights: string;
  bytes: number;
  runs: {
    loadMs: number;
    peakKiB: number;
    timings: Record<string, { ms: number; calls: number[] }>;
  }[];
};

const positive = (n:number)=>Number.isFinite(n) && n>0;

function median(samples:number[]) {
  const sorted = [...samples].sort((a,b)=>a-b);
  const middle = Math.floor(sorted.length/2);
  return sorted.length%2 ? sorted[middle] : (sorted[middle-1]+sorted[middle])/2;
}

export function summarizeProfile(profile:Profile, rows:Trace[]) {
  const modeled = rows.filter(row=>row.proposal!==null);
  if (!modeled.length || new Set(rows.map(row=>row.scenario.id)).size!==rows.length)
    throw new Error("没有模型案例或案例编号重复");
  if (!Number.isSafeInteger(profile.bytes) || profile.bytes<=0)
    throw new Error("权重文件大小无效");
  if (!Array.isArray(profile.runs) || !profile.runs.length)
    throw new Error("缺少运行记录");

  const elapsed:number[] = [];
  const calls:number[] = [];
  const loads:number[] = [];
  let peak = 0;
  for (const {loadMs,peakKiB,timings} of profile.runs) {
    if (!positive(loadMs) || !Number.isSafeInteger(peakKiB) || peakKiB<=0)
      throw new Error("加载时间或内存峰值无效");
    if (!timings || Array.isArray(timings) || Object.keys(timings).length!==modeled.length)
      throw new Error("计时案例数量不符");
    loads.push(loadMs);
    peak = Math.max(peak,peakKiB);
    for (const row of modeled) {
      const id = row.scenario.id;
      if (!Object.hasOwn(timings,id)) throw new Error(id+" 缺少计时");
      const sample = timings[id];
      if (!sample || !positive(sample.ms) || !Array.isArray(sample.calls) ||
        !sample.calls.length || sample.calls.length!==counts(row).inferences)
        throw new Error(id+" 整题耗时或推理次数无效");
      let sum = 0;
      for (const ms of sample.calls) {
        if (!positive(ms)) throw new Error(id+" 推理耗时无效");
        calls.push(ms);
        sum += ms;
      }
      // Allow for rounding in the recorded durations.
      if (sum>sample.ms+1) throw new Error(id+" 推理总耗时超过整题耗时");
      elapsed.push(sample.ms);
    }
  }

  // Score each scenario once, but pool timing samples across every measured run.
  return {...summarizeDecisions(rows), medianMs:median(elapsed), callMedianMs:median(calls),
    peakMiB:peak/1024, weightMiB:profile.bytes/(1024*1024), loadMs:median(loads)};
}
