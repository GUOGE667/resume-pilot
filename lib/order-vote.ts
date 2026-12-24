import type { Action } from "./local-agent.ts";

export type Ballot = { order: Action[]; index: number };
export type VoteStop = "majority" | "impossible" | "complete";
export type Vote = { ballots: Ballot[]; winner: Action | null; stop?:VoteStop };
type Ask = (order:Action[],round:number,total:number)=>Promise<number>;

export function menus(options:Action[]): Action[][] {
  if ((options.length!==2 && options.length!==3) || new Set(options).size!==options.length)
    throw new Error("投票需要两个或三个不同的动作");
  const [a,b,c] = options;
  return options.length===2 ? [[a,b],[b,a]] :
    [[a,b,c],[a,c,b],[b,a,c],[b,c,a],[c,a,b],[c,b,a]];
}

// Both cycles put each action in every position before the next cycle starts.
export function adaptiveMenus(options:Action[]) {
  const orders = menus(options);
  return options.length===2 ? orders : [0,3,4,1,2,5].map(i=>orders[i]);
}

function count(options:Action[],orders:Action[][],ballots:Ballot[],adaptive:boolean) {
  if (ballots.length>orders.length) throw new Error("票数超出上限");
  const totals = new Map(options.map(action=>[action,0]));
  const threshold = orders.length/2+1;
  let stop:VoteStop|undefined;
  ballots.forEach(({order,index},i)=>{
    if (stop) throw new Error("停止后仍有投票");
    if (!Number.isInteger(index) || index<0 || index>=options.length ||
        order.length!==options.length || orders[i].some((a,j)=>order[j]!==a))
      throw new Error("选项排列或索引错误");
    totals.set(order[index],totals.get(order[index])!+1);
    const remaining = orders.length-i-1;
    const best = Math.max(...totals.values());
    if (remaining===0) stop="complete";
    else if (adaptive && best>=threshold) stop="majority";
    else if (adaptive && best+remaining<threshold) stop="impossible";
  });
  const winner = options.find(action=>totals.get(action)!>=threshold) ?? null;
  return {winner,totals,stop};
}

export function tally(options:Action[],ballots:Ballot[]) {
  const {winner,totals,stop} = count(options,menus(options),ballots,false);
  if (!stop) throw new Error("票数不完整");
  return {winner,totals};
}

export function adaptiveTally(options:Action[],ballots:Ballot[]) {
  const {winner,totals,stop} = count(options,adaptiveMenus(options),ballots,true);
  if (!stop) throw new Error("尚未达到停止条件");
  return {winner,totals,stop};
}

export function collectVotes(options:Action[],ask:Ask,signal:AbortSignal) {
  return collect(options,ask,signal,false);
}

export function collectAdaptiveVotes(options:Action[],ask:Ask,signal:AbortSignal) {
  return collect(options,ask,signal,true);
}

async function collect(options:Action[],ask:Ask,signal:AbortSignal,adaptive:boolean):Promise<Vote> {
  const ballots:Ballot[] = [];
  const orders = adaptive ? adaptiveMenus(options) : menus(options);
  for (const order of orders) {
    signal.throwIfAborted();
    const index = await ask([...order],ballots.length+1,orders.length);
    signal.throwIfAborted();
    if (!Number.isInteger(index) || index<0 || index>=order.length) throw new Error("投票选择无效");
    ballots.push({order,index});
    const {winner,stop} = count(options,orders,ballots,adaptive);
    if (stop) return adaptive ? {ballots,winner,stop} : {ballots,winner};
  }
  throw new Error("投票未结束");
}
