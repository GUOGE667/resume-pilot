import type { Action } from "./local-agent.ts";

export type Ballot = { order: Action[]; index: number };
export type Vote = { ballots: Ballot[]; winner: Action | null };

export function menus(options:Action[]): Action[][] {
  if ((options.length!==2 && options.length!==3) || new Set(options).size!==options.length)
    throw new Error("投票需要两个或三个不同的动作");
  const [a,b,c] = options;
  return options.length===2 ? [[a,b],[b,a]] :
    [[a,b,c],[a,c,b],[b,a,c],[b,c,a],[c,a,b],[c,b,a]];
}

export function tally(options:Action[],ballots:Ballot[]) {
  const orders = menus(options);
  if (orders.length!==ballots.length) throw new Error("票数不完整");
  const totals = new Map(options.map(action=>[action,0]));
  ballots.forEach(({order,index},i)=>{
    if (!Number.isInteger(index) || index<0 || index>=options.length ||
        order.length!==options.length || orders[i].some((a,j)=>order[j]!==a))
      throw new Error("选项排列或索引错误");
    totals.set(order[index],totals.get(order[index])!+1);
  });
  const winner = options.find(action=>totals.get(action)!>ballots.length/2) ?? null;
  return {winner,totals};
}

export async function collectVotes(options:Action[],ask:(order:Action[],round:number,total:number)=>Promise<number>,
  signal:AbortSignal):Promise<Vote> {
  const ballots:Ballot[] = [];
  const orders = menus(options);
  for (const order of orders) {
    signal.throwIfAborted();
    const index = await ask([...order],ballots.length+1,orders.length);
    signal.throwIfAborted();
    if (!Number.isInteger(index) || index<0 || index>=order.length) throw new Error("投票选择无效");
    ballots.push({order,index});
  }
  return {ballots,winner:tally(options,ballots).winner};
}
