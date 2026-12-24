import test from "node:test";
import assert from "node:assert/strict";
import { adaptiveMenus, adaptiveTally, collectAdaptiveVotes, menus, tally } from "../lib/order-vote.ts";
import { actions, runLocalAgent } from "../lib/local-agent.ts";
import { scenarios } from "../lib/decision-cases.ts";
import { scenarioInput } from "../lib/decision-evaluation.ts";

const practice = ["result","method","action"];
const limited = ["action","skip"];
const scenario = id=>scenarios.find(s=>s.id===id);
const signal = ()=>new AbortController().signal;
function run(input,choose) {
  const {item,library} = scenarioInput(input);
  return runLocalAgent(item,choose,signal(),undefined,library,"adaptive");
}

for (const options of [limited,practice]) {
  const size = options.length===2 ? 2 : 6;
  const paths = options.length**size;
  test("穷举 "+paths+" 条选择序列，与全量结果相同且只在结论唯一时立即停止",async()=>{
    const full = menus(options);
    const orders = adaptiveMenus(options);
    const sequence = size===2 ? [0,1] : [0,3,4,1,2,5];
    assert.deepEqual(orders,sequence.map(i=>full[i]));

    // Derive the earliest safe stop independently from every possible completion.
    // A null winner (manual review) is a distinct outcome.
    const possible = new Map();
    const trials = [];
    for (let code=0;code<paths;code++) {
      const indices = code.toString(options.length).padStart(size,"0");
      const ballots = orders.map((order,i)=>({order,index:Number(indices[i])}));
      const original = full.map((_,i)=>ballots[sequence.indexOf(i)]);
      const {winner} = tally(options,original);
      trials.push({indices,ballots,winner});
      for (let n=0;n<=size;n++) {
        const prefix = indices.slice(0,n);
        if (!possible.has(prefix)) possible.set(prefix,new Set());
        possible.get(prefix).add(winner);
      }
    }
    const stops = {majority:0,impossible:0,complete:0};
    for (const {indices,ballots,winner} of trials) {
      let limit = 0;
      while (possible.get(indices.slice(0,limit)).size>1) limit++;
      const stop = limit===size ? "complete" : winner===null ? "impossible" : "majority";
      let calls = 0;
      const vote = await collectAdaptiveVotes(options,async(order,n,total)=>{
        assert.equal(n,++calls);
        assert.equal(total,size);
        assert.deepEqual(order,orders[n-1]);
        assert(n<=limit,"停止后不应发起新推理");
        return ballots[n-1].index;
      },signal());
      assert.equal(calls,limit,indices);
      assert.deepEqual(vote,{ballots:ballots.slice(0,limit),winner,stop},indices);
      const totals = new Map(options.map(a=>[a,vote.ballots.filter(b=>b.order[b.index]===a).length]));
      assert.deepEqual(adaptiveTally(options,vote.ballots),{winner,stop,totals},indices);
      stops[stop]++;
    }
    assert.deepEqual(stops,size===2
      ? {majority:0,impossible:0,complete:4}
      : {majority:99,impossible:270,complete:360});
  });
}

test("拒绝篡改排列、缺票、非法索引和停止后追加的投票",()=>{
  const orders = adaptiveMenus(practice);
  const unanimous = orders.map(order=>({order,index:order.indexOf("method")}));
  const positional = orders.map(order=>({order,index:0}));
  for (const [ballots,n] of [[unanimous,4],[positional,5]]) {
    const valid = ballots.slice(0,n);
    assert.doesNotThrow(()=>adaptiveTally(practice,valid));
    assert.throws(()=>adaptiveTally(practice,valid.slice(0,-1)));
    assert.throws(()=>adaptiveTally(practice,ballots.slice(0,n+1)));
    assert.throws(()=>adaptiveTally(practice,[valid[1],...valid.slice(1)]));
    for (const index of [-1,0.5,3,NaN,"1"]) {
      assert.throws(()=>adaptiveTally(practice,[{...valid[0],index},...valid.slice(1)]));
    }
  }
});

test("预先取消或在决定性一票中取消、越界、推理失败均不产生结果",async()=>{
  const cancelled = new AbortController();
  cancelled.abort();
  await assert.rejects(collectAdaptiveVotes(practice,async()=>assert.fail(),cancelled.signal),{name:"AbortError"});
  for (const [failure,error] of [["cancel",{name:"AbortError"}],["index",/无效/],["fail",/推理失败/]]) {
    const controller = new AbortController();
    let calls = 0;
    await assert.rejects(collectAdaptiveVotes(practice,async order=>{
      const index = order.indexOf("result");
      if (++calls===4) {
        if (failure==="index") return order.length;
        if (failure==="cancel") controller.abort();
        else throw new Error("推理失败");
      }
      return index;
    },controller.signal),error);
    assert.equal(calls,4);
  }
});

test("只有最终动作重排，过半后仍按缺口改选并保留历史来源",async()=>{
  const input = {...scenario("history-task"),excerpt:"使用 React 开发课程列表 CURRENT_PRIVATE。",
    history:"使用 React 接入视频通话并实现静音控制 OLD_PRIVATE。",
    review:"React 需要补充视频通话验收方式 REVIEW_PRIVATE。"};
  const prompts = [];
  const result = await run(input,async decision=>{
    assert.doesNotMatch(JSON.stringify(decision),/PRIVATE|视频通话|静音控制|课程列表|旧版|课程平台/);
    const index = decision.choices.indexOf(actions.method);
    if (index<0) return 0;
    prompts.push(decision.task);
    return index;
  });
  assert.equal(prompts.length,4);
  assert.equal(new Set(prompts).size,1);
  assert.equal(result.vote.stop,"majority");
  assert.equal(result.vote.winner,"method");
  assert.equal(result.action,"result");
  assert.match(result.question,/请先核对「旧版 · 课程平台」/);
  assert.equal(result.steps.filter(s=>s.tool==="核对模型选择").length,1);
  assert.equal(result.steps.filter(s=>s.kind==="tool").length,2);
  assert.equal(result.steps.filter(s=>s.kind==="choice").length,6);
});

test("固定首项在第五票后不可能过半，已有缺口也必须由本人选择",async()=>{
  const result = await run(scenario("history-task"),async()=>0);
  assert.equal(result.vote.ballots.length,5);
  assert.equal(result.vote.stop,"impossible");
  assert.equal(result.vote.winner,null);
  assert.equal(result.action,"review");
  assert.equal(result.question,"");
  assert.deepEqual(result.options.map(o=>o.action),practice);
  for (const option of result.options) assert.match(option.question,/请先核对「旧版 · 课程平台」/);
  assert(result.steps.some(s=>s.observation.includes("结果缺少")));
  assert(!result.steps.some(s=>s.tool==="核对模型选择"));
  assert.equal(result.steps.filter(s=>s.kind==="choice").length,7);
  const weak = await run(scenario("missing"),async()=>0);
  assert.equal(weak.vote.stop,"complete");
  assert.equal(weak.vote.ballots.length,2);
  assert.equal(weak.action,"review");
  assert.deepEqual(weak.options.map(o=>o.action),limited);
  assert.equal(weak.steps.filter(s=>s.kind==="choice").length,2);
});

test("规则直达跳过自适应投票，不请求模型或人工选题",async()=>{
  for (const input of scenarios.filter(s=>s.direct)) {
    const result = await run(input,async()=>assert.fail("规则直达不得请求模型"));
    assert.equal(result.action,input.expected);
    assert.equal(result.vote,undefined);
    assert.equal(result.options,undefined);
    assert(!result.steps.some(s=>s.kind==="choice"));
  }
});
