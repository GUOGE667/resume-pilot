import { useState } from "react";
import { Check } from "lucide-react";
import { actions, type Action } from "@/lib/local-agent";
import type { VoteCase } from "@/lib/vote-evaluation";
import type { compareStrategies } from "@/lib/adaptive-comparison";

type Model = {
  name:string;
  key:string;
  stats:ReturnType<typeof compareStrategies>;
  cases:VoteCase[];
  full:VoteCase[];
};
type Props = {models:Model[]};
const short:Record<Action,string> = {action:"个人行动",method:"技术方法",result:"验证结果",skip:"停止追问",verify:"核对原文"};
const percent = (n:number,d:number)=>(100*n/d).toFixed(1)+"%";

export function Savings({models}:Props) {
  const before = models.reduce((n,m)=>n+m.stats.before.calls,0);
  const after = models.reduce((n,m)=>n+m.stats.after.calls,0);
  const matches = models.reduce((n,m)=>n+m.stats.aligned,0);
  const total = models.reduce((n,m)=>n+m.stats.after.modeled,0);
  const released = models.reduce((n,m)=>n+m.stats.released,0);
  return <section aria-label="推理次数对比" className="av-summary ev-panel">
    <div>
      <h2>推理次数对比</h2>
      <p>同一组中文案例 · 含工具选择</p>
      <div className="av-total"><strong>{after}</strong> / {before} 次</div>
      <p>共少 {before-after} 次推理，减少 {percent(before-after,before)}。</p>
    </div>
    <div className="av-charts">
      {models.map(({key,name,stats:s})=><article key={key}>
        <header><h3>{name}</h3><span>少 {s.saved} 次 · {percent(s.saved,s.before.calls)}</span></header>
        {[s.before.calls,s.after.calls].map((calls,i)=>
          <div className="av-bar" key={i}><span>{i?"自适应":"完整"}</span>
            <div><i style={{width:100*calls/s.before.calls+"%"}}/></div><b>{calls}</b>
          </div>)}
        <p>{s.majority+s.impossible} 例提前停止 · {s.after.reviews} 例转人工</p>
      </article>)}
    </div>
    <p className="av-verdict">每款模型各测 {models[0].stats.after.modeled} 例，{matches}/{total} 个结果与完整投票一致。
      {released===0?"没有把原需人工确认的案例改为自动处理。":"有 "+released+" 例从人工确认改为自动处理。"}
      推理次数的降幅不代表耗时降幅。</p>
  </section>;
}

function Round({name,current,full,step}:{name:string;current:VoteCase;full:VoteCase;step:number}) {
  const options = current.ballots[0]?.order;
  if (!options) return <article className="vt-ballots">
    <header><h3>{name}</h3><span>规则直达</span></header>
    <p>未调用模型，两种模式均由证据规则直接处理。</p>
    <strong>{actions[full.action as Action]}</strong>
  </article>;
  const limit = full.ballots.length;
  const threshold = limit/2+1;
  const seen = current.ballots.slice(0,step);
  const rest = limit-seen.length;
  const counts = options.map(a=>seen.filter(b=>b.order[b.index]===a).length);
  const best = Math.max(...counts);
  const finished = seen.length===current.ballots.length;
  const outcome = !finished ? "继续投票" : current.stop==="majority" ? "已达到过半门槛" :
    current.stop==="impossible" ? "已不可能过半" : "已投满";
  const label = (item:VoteCase)=>item.action==="review"?"待本人确认":actions[item.action];
  return <article className="vt-ballots">
    <header><h3>{name}</h3><span data-review={finished && !current.winner}>{outcome}</span></header>
    <p>已投 {seen.length} / {limit} 票 · 通过需 {threshold} 票</p>
    {options.map((a,j)=><div key={a} className="vt-count">
      <span>{short[a]}</span><div>{Array.from({length:limit},(_,i)=>{
        const ballot = seen[i];
        return <i key={i} aria-hidden="true" data-open={!ballot} data-picked={!!ballot && ballot.order[ballot.index]===a}/>;
      })}</div>
      <strong>{counts[j]} 票</strong>
    </div>)}
    <p className="av-explanation">
      {!finished ? "最高 "+best+" 票，剩 "+rest+" 票，仍可能改变结果。" :
       current.stop==="impossible" ? "最高 "+best+" 票，即使加上余下 "+rest+" 票也达不到 "+threshold+" 票。转人工确认。" :
       current.stop==="majority" ? "已有动作得 "+best+" 票，余下 "+rest+" 票无法改变多数结果。" :
       current.winner ? "最后一票才达到过半门槛。" : "没有动作获得过半票，转人工确认。"}
    </p>
    <dl>
      <dt>自适应</dt><dd>{finished?label(current):"等待下一票"}</dd>
      <dt>完整投票</dt><dd>{finished?label(full):"结束后对照"}</dd>
      <dt>省下推理</dt><dd>{finished?(full.calls-current.calls)+" 次":"待确定"}</dd>
    </dl>
    {finished && current.winner && current.winner!==current.action &&
      <p>过半动作是「{short[current.winner]}」，工具已发现其他缺口，规则改为「{short[current.action as Action]}」。</p>}
    <details>
      <summary>逐票查看选项顺序</summary>
      <ol>{seen.map(({order,index},i)=>
        <li key={i}><span>{i+1}</span>{order.map((a,j)=>
          <span key={a} data-chosen={j===index}>{j===index && <Check size={14} aria-label="选中"/>}{short[a]}</span>)}
        </li>)}</ol>
    </details>
  </article>;
}

export function Walkthrough({models,id}:{models:Model[];id:string}) {
  const pairs = models.map(m=>({name:m.name,current:m.cases.find(c=>c.id===id)!,full:m.full.find(c=>c.id===id)!}));
  const last = Math.max(...pairs.map(p=>p.current.ballots.length));
  const [step,setStep] = useState(last);
  return <>
    {last>0 && <div className="av-replay">
      <div>
        <button onClick={()=>setStep(1)} disabled={step===1}>从头看</button>
        <button onClick={()=>setStep(n=>n-1)} disabled={step===1}>上一步</button>
        <strong aria-live="polite">第 {step} 步 / {last}</strong>
        <button onClick={()=>setStep(n=>n+1)} disabled={step===last}>下一步</button>
      </div>
      <p>每列是一轮，虚线表示未投。已停止的模型保留最终结果。</p>
    </div>}
    <div className="ev-grid">{pairs.map(pair=><Round key={pair.name} {...pair} step={step}/>)}</div>
  </>;
}
