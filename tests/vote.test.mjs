import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { models } from "../evals/agent-models.mjs";
import { scenarios } from "../lib/decision-cases.ts";
import { scenarioInput } from "../lib/decision-evaluation.ts";
import { actions, runLocalAgent } from "../lib/local-agent.ts";
import { menus, tally, collectVotes } from "../lib/order-vote.ts";
import { runVoteCase, replayVotes, summarizeVotes } from "../lib/vote-evaluation.ts";

const read = name=>JSON.parse(readFileSync(new URL("../evals/"+name+".json",import.meta.url),"utf8"));
const scenario = id=>scenarios.find(s=>s.id===id);
const practice = ["result","method","action"];
const limited = ["action","skip"];
function vote(input,choose,signal=new AbortController().signal,report) {
  const {item,library} = scenarioInput(input);
  return runLocalAgent(item,choose,signal,report,library,"vote");
}

test("全排列让每个动作均匀占据每个位置，固定首项没有多数",async()=>{
  for (const options of [limited,practice]) {
    const original = [...options];
    const orders = menus(options);
    const size = options.length===2 ? 2 : 6;
    assert.equal(orders.length,size);
    assert.equal(new Set(orders.map(order=>order.join(","))).size,size);
    assert.deepEqual(orders[0],original);
    assert.deepEqual(orders.at(-1),[...original].reverse());
    for (const action of options) for (let i=0;i<options.length;i++)
      assert.equal(orders.filter(order=>order[i]===action).length,size/options.length);
    const rounds = [];
    const result = await collectVotes(options,async (order,n,total)=>{
      assert.equal(total,size);
      rounds.push(n);
      order.reverse(); // A caller cannot mutate the canonical menu.
      return 0;
    },new AbortController().signal);
    assert.deepEqual(rounds,orders.map((_,i)=>i+1));
    assert.deepEqual(result.ballots.map(b=>b.order),orders);
    assert.deepEqual(options,original);
    assert.equal(result.winner,null);
  }
  for (const options of [[],["skip"],["skip","skip"],[...practice,"skip"]])
    assert.throws(()=>menus(options));
});

test("按动作计票，二选需两票，三选三票即便领先也不够",()=>{
  const count = (options,picks)=>tally(options,menus(options).map((order,i)=>({
    order,index:order.indexOf(picks[i]),
  })));
  assert.equal(count(limited,["skip","skip"]).winner,"skip");
  assert.equal(count(limited,["skip","action"]).winner,null);
  const plurality = count(practice,["action","method","action","result","method","action"]);
  assert.deepEqual(Object.fromEntries(plurality.totals),{action:3,method:2,result:1});
  assert.equal(plurality.winner,null);
  assert.equal(count(practice,["action","method","action","result","action","action"]).winner,"action");
});

test("仅重排追问，已有缺口也不能替代未过半的人工选择",async()=>{
  const input = scenario("react-result");
  const result = await vote(input,async()=>0);
  assert.equal(result.action,"review");
  assert.equal(result.question,"");
  assert.deepEqual(result.options.map(o=>o.action),practice);
  assert(result.steps.some(s=>s.observation.includes("结果缺少")));
  assert(!result.steps.some(s=>s.tool==="核对模型选择"));
  assert.equal(result.steps.filter(s=>s.kind==="tool").length,2);
  assert.equal(result.steps.filter(s=>s.kind==="choice").length,8);
  const corrected = await vote(input,async ({choices})=>Math.max(0,choices.indexOf(actions.method)));
  assert.equal(corrected.vote.winner,"method");
  assert.equal(corrected.action,"result");
  assert.equal(corrected.steps.filter(s=>s.tool==="核对模型选择").length,1);
  const weak = await vote(scenario("missing"),async()=>0);
  assert.equal(weak.action,"review");
  assert.deepEqual(weak.options.map(o=>o.action),limited);
  assert.equal(weak.steps.filter(s=>s.kind==="choice").length,2);
  assert.equal(weak.steps.filter(s=>s.kind==="auto").length,1);
});

test("旧版来源只出现在给本人的问题中，各票任务固定且不含原文或复盘",async()=>{
  const input = {...scenario("history-task"),excerpt:"使用 React 开发课程列表 CURRENT_PRIVATE。",
    history:"使用 React 接入视频通话并实现静音控制 OLD_PRIVATE。",
    review:"React 需要补充视频通话验收方式 REVIEW_PRIVATE。"};
  const votes = [];
  const result = await vote(input,async decision=>{
    assert.doesNotMatch(JSON.stringify(decision),/PRIVATE|视频通话|静音控制|课程列表|旧版|课程平台/);
    if (decision.choices.includes(actions.result)) votes.push(decision);
    return 0;
  });
  assert.equal(votes.length,6);
  assert.equal(new Set(votes.map(d=>d.task)).size,1);
  assert.deepEqual(votes.map(d=>d.choices),menus(practice).map(order=>order.map(a=>actions[a])));
  assert(result.steps.some(s=>s.tool==="复盘建议"));
  assert.equal(result.action,"review");
  for (const option of result.options) assert.match(option.question,/请先核对「旧版 · 课程平台」/);
  const decided = await vote(input,async ({choices})=>Math.max(0,choices.indexOf(actions.result)));
  assert.equal(decided.action,"result");
  assert.match(decided.question,/请先核对「旧版 · 课程平台」/);
});

test("规则直达不调用模型，也不产生投票或待选问题",async()=>{
  for (const input of scenarios.filter(s=>s.direct)) {
    const result = await vote(input,async()=>assert.fail("直接处理时不应请求选择"));
    assert.equal(result.action,input.expected);
    assert.equal(result.vote,undefined);
    assert.equal(result.options,undefined);
    assert.equal(result.steps.filter(s=>s.kind==="choice").length,0);
  }
});

test("即使前四票相同，后续越界、取消或失败也要中断，不能采用局部多数",async()=>{
  for (const [failure,error] of [["index",/无效/],["cancel",{name:"AbortError"}],["fail",/模拟中断/]]) {
    const controller = new AbortController();
    let n = 0,steps = [];
    await assert.rejects(vote(scenario("react-result"),async ({choices})=>{
      const index = choices.indexOf(actions.result);
      if (index<0) return 0;
      if (++n===5) {
        if (failure==="index") return choices.length;
        if (failure==="cancel") controller.abort();
        else throw new Error("模拟中断");
      }
      return index;
    },controller.signal,s=>{steps=s;}),error);
    assert.equal(n,5);
    assert(!steps.some(s=>["结束","过半票"].includes(s.tool)));
  }
});

test("全回退不算命中或误选，保留原有错误数，单独区分自动给错与交给本人",async()=>{
  const rows = read("smol-results").rows;
  const cases = [];
  for (const row of rows) {
    let i = 0;
    // Replay the reference tools, then keep choosing the same position.
    cases.push(await runVoteCase(row,async()=>row.decisions[Math.min(i++,row.decisions.length-1)].index));
  }
  const allReview = summarizeVotes(rows,cases);
  assert.deepEqual(allReview,{total:16,modeled:12,direct:4,originalMatches:9,originalErrors:3,
    matches:0,errors:0,covered:0,reviews:12,deferredErrors:3,corrected:0,calls:76,originalCalls:32});
  for (const id of ["missing","typescript"]) {
    const row = rows.find(r=>r.scenario.id===id);
    let i = 0;
    cases[cases.findIndex(c=>c.id===id)] = await runVoteCase(row,async ({choices})=>
      i<row.decisions.length-1 ? row.decisions[i++].index : choices.indexOf(actions.action));
  }
  assert.deepEqual(summarizeVotes(rows,cases),{...allReview,covered:2,reviews:10,matches:1,errors:1,deferredErrors:2});
});

test("两款模型逐题回放，首票与原顺序、末票与独立倒序实验逐一核对",async()=>{
  const snapshot = read("vote-results");
  const reversed = read("order-probe");
  assert.equal(snapshot.rule,"strict-majority");
  for (const [key,spec] of Object.entries(models)) {
    const rows = read(key==="qwen" ? "agent-results" : "smol-results").rows;
    const model = snapshot.models[key];
    for (const field of Object.keys(spec)) assert.equal(model[field],spec[field]);
    assert.equal(await replayVotes(rows,model.cases),16);
    assert.equal(model.cases.reduce((n,c)=>n+c.ballots.length,0),56);
    for (const entry of model.cases) {
      const row = rows.find(r=>r.scenario.id===entry.id);
      const probe = reversed[key].find(r=>r.id===entry.id);
      assert.equal(entry.ballots[0]?.index,row.decisions.at(-1)?.index);
      assert.equal(entry.ballots.at(-1)?.index,probe?.reversedIndex);
      if (probe) assert.equal(entry.ballots.at(-1).order[probe.reversedIndex],probe.proposal);
    }
  }
});

test("拒绝缺票、错序、越界、虚报多数、规则直达计数和篡改的基线",async()=>{
  const rows = read("agent-results").rows;
  const cases = read("vote-results").models.qwen.cases;
  for (const change of [
    c=>c.ballots.pop(),c=>c.ballots[1].order.reverse(),c=>{c.ballots[2].index=-1;},
    c=>{c.ballots[0].index=(c.ballots[0].index+1)%3;},
    c=>{c.winner=c.winner===null?"method":null;},c=>{c.calls++;},
  ]) {
    const copy = structuredClone(cases);
    change(copy.find(c=>c.id==="react-result"));
    await assert.rejects(replayVotes(rows,copy));
  }
  const fake = structuredClone(cases);
  fake.find(c=>c.id==="negative").calls++;
  await assert.rejects(replayVotes(rows,fake),/规则直达/);
  await assert.rejects(replayVotes(rows,[...cases.slice(1),cases[1]]),/编号/);
  const reference = structuredClone(rows);
  reference.find(r=>r.scenario.id==="react-result").decisions.at(-1).task+="改写";
  await assert.rejects(replayVotes(reference,cases),/任务或选项变化/);
});
