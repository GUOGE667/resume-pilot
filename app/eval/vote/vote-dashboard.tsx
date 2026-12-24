"use client";

import { useState, useEffect } from "react";
import { Check, ChevronDown, Download, FileText, FlaskConical, Play } from "lucide-react";
import qwen from "@/evals/agent-results.json";
import smol from "@/evals/smol-results.json";
import snapshot from "@/evals/vote-results.json";
import adaptiveData from "@/evals/adaptive-results.json";
import { compareStrategies } from "@/lib/adaptive-comparison";
import { Savings, Walkthrough } from "./adaptive";
import { actions, type Action } from "@/lib/local-agent";
import { replayDecisions, type Trace } from "@/lib/decision-evaluation";
import { tally } from "@/lib/order-vote";
import { summarizeVotes, replayVotes, type VoteCase } from "@/lib/vote-evaluation";

const editor = "/";
const comparison = "/eval/models";
const decision = "/eval/agent";
const report = "https://github.com/GUOGE667/resume-pilot/blob/main/docs/VOTING.md";
const models = (["qwen","smol"] as const).map(key=>{
  const rows = (key==="qwen" ? qwen : smol).rows as Trace[];
  const cases = snapshot.models[key].cases as VoteCase[];
  return {rows,cases,stats:summarizeVotes(rows,cases),name:key==="qwen"?"Qwen2.5":"SmolLM2",key};
});
const [qwenData,smolData] = models;
const adaptiveModels = models.map(({key,name,rows,cases:full})=>{
  const cases = adaptiveData.models[key].cases as VoteCase[];
  return {key,name,rows,full,cases,stats:compareStrategies(rows,full,cases)};
});
const {rows,stats} = qwenData;
const initial = rows.find(r=>qwenData.cases.find(c=>c.id===r.scenario.id)?.winner &&
  smolData.cases.find(c=>c.id===r.scenario.id)?.action==="review") ?? rows[0];
const short:Record<Action,string> = {action:"个人行动",method:"技术方法",result:"验证结果",skip:"停止追问",verify:"核对原文"};

function download(adaptive:boolean) {
  const data = adaptive ? {full:snapshot,adaptive:adaptiveData} : snapshot;
  const url = URL.createObjectURL(new Blob([JSON.stringify(data,null,2)],{type:"application/json"}));
  const link = document.createElement("a");
  link.href = url;
  link.download = adaptive?"resumepilot-adaptive-comparison.json":"resumepilot-vote-results.json";
  link.click();
  setTimeout(()=>URL.revokeObjectURL(url),1000);
}

function Strip({title,correct,errors,reviews}:{title:string;correct:number;errors:number;reviews:number}) {
  return <div className="vt-strip">
    <strong>{title}</strong>
    <div aria-hidden="true">{Array.from({length:correct+errors+reviews},(_,i)=>
      <i key={i} data-outcome={i<correct?"correct":i<correct+errors?"error":"review"}/>)}</div>
    <span role="img" aria-label={correct+" 例符合预设，"+errors+" 例不符，"+reviews+" 例人工确认"}>
      <b>{correct}</b><b>{errors}</b><b>{reviews}</b>
    </span>
  </div>;
}

function Summary() {
  return <section aria-label="投票结果" className="vt-summary">
    <div className="vt-title">
      <h2>自动处理与人工确认</h2>
      <div className="vt-key">
        <span><i data-outcome="correct"/>符合预设</span>
        <span><i data-outcome="error"/>不符</span>
        <span><i data-outcome="review"/>人工确认</span>
      </div>
    </div>
    <div className="ev-grid">
      {models.map(({key,name,stats:s})=><article className="ev-panel" key={key}>
        <header>
          <h3>{name} <small>{key==="qwen"?"0.5B":"135M"}</small></h3>
          <span>投票后自动处理 <strong>{s.covered}/{s.modeled}</strong></span>
        </header>
        <Strip title="单次" correct={s.originalMatches} errors={s.originalErrors} reviews={0}/>
        <Strip title="投票" correct={s.matches} errors={s.errors} reviews={s.reviews}/>
        <p>{s.covered
          ? "自动处理的 "+s.covered+" 例中，"+s.matches+" 例符合预设，其中 "+s.corrected+" 例经规则改选。"
          : "全部转为人工确认，无法计算自动符合率。"}
          {s.reviews>0 && (s.deferredErrors===0 ? "转人工的 "+s.reviews+" 例在单次模式下均符合预设。" :
            "转人工的 "+s.reviews+" 例中，单次模式有 "+s.deferredErrors+" 例不符。")}</p>
      </article>)}
    </div>
    <p>每格代表 1 例，颜色按结果分组。{stats.direct} 例由规则直接处理，未计入上图。每个模型的推理次数从 {stats.originalCalls} 次增加到 {stats.calls} 次。</p>
  </section>;
}

function Ballots({model,id}:{model:typeof qwenData;id:string}) {
  const single = model.rows.find(row=>row.scenario.id===id)!;
  const {ballots,action,winner} = model.cases.find(c=>c.id===id)!;
  const review = action==="review";
  const options = ballots[0]?.order;
  const totals = options && tally(options,ballots).totals;
  return <article className="vt-ballots">
    <header>
      <h3>{model.name}</h3>
      <span data-review={review}>{review?"待人工确认":winner?"已过半":"规则直达"}</span>
    </header>
    {totals ? <>
      <p>共 {ballots.length} 票 · 至少 {Math.floor(ballots.length/2)+1} 票才通过</p>
      {options.map(a=><div key={a} className="vt-count">
        <span>{short[a]}</span>
        <div>{ballots.map((b,i)=><i key={i} data-picked={b.order[b.index]===a} aria-hidden="true"/>)}</div>
        <strong>{totals.get(a)} 票</strong>
      </div>)}
    </> : <p>未调用模型，直接按证据规则处理。</p>}
    <dl>
      <dt>单次最终</dt><dd>{actions[single.action]}</dd>
      {totals && <><dt>过半选项</dt><dd>{winner?actions[winner]:"无"}</dd></>}
      <dt>本次结果</dt><dd>{review?"不自动追问，由本人选择":actions[action]}</dd>
    </dl>
    {winner && winner!==action && <p>过半选项和工具发现的缺口不一致，已按原规则调整。</p>}
    {totals && <details>
      <summary>逐票查看选项顺序</summary>
      <p>每行是一种排序，勾选标记表示模型选中的动作。</p>
      <ol>{ballots.map(({order,index},i)=>
        <li key={i}><span>{i+1}</span>{order.map((a,j)=>
          <span key={a} data-chosen={j===index}>{j===index && <Check size={14} aria-label="选中"/>}{short[a]}</span>)}
        </li>)}</ol>
    </details>}
  </article>;
}

export default function VoteDashboard() {
  const [ready,setReady] = useState(false);
  const [selected,setSelected] = useState(initial);
  const [status,setStatus] = useState("");
  const [running,setRunning] = useState(false);
  const [adaptive,setAdaptive] = useState(false);
  const s = selected.scenario;
  useEffect(()=>{
    const frame = requestAnimationFrame(()=>{
      const params = new URLSearchParams(location.search);
      const adaptiveMode = params.get("mode")==="adaptive";
      const id = params.get("case") ?? (adaptiveMode?"history":initial.scenario.id);
      setAdaptive(adaptiveMode);
      setSelected(rows.find(r=>r.scenario.id===id) ?? initial);
      setReady(true);
    });
    return ()=>cancelAnimationFrame(frame);
  },[]);
  const select = (id:string,mode=adaptive)=>{
    if (mode!==adaptive) setStatus("");
    setAdaptive(mode);
    setSelected(rows.find(r=>r.scenario.id===id)!);
    const url = new URL(location.href);
    if (mode) url.searchParams.set("mode","adaptive");
    else url.searchParams.delete("mode");
    url.searchParams.set("case",id);
    history.replaceState(history.state,"",url);
  };
  async function replay() {
    setRunning(true);
    setStatus("正在校验工具轨迹、排列和票数…");
    try {
      let n = 0;
      for (const model of models) {
        await replayDecisions(model.rows);
        const count = await replayVotes(model.rows,model.cases);
        if (adaptive) {
          const next = adaptiveModels.find(m=>m.key===model.key)!;
          n+=await replayVotes(model.rows,next.cases,"adaptive");
          if (compareStrategies(model.rows,model.cases,next.cases).changed) throw new Error("投票结论不同");
        } else n+=count;
      }
      setStatus(n+(adaptive?" 条自适应轨迹一致。":" 条轨迹一致。")+"已按保存的选择重跑工具和规则，未重新推理。");
    } catch (e) {
      setStatus("校验未通过 · "+(e instanceof Error?e.message:"请检查快照"));
    } finally {setRunning(false);}
  }
  return <main className="ev vt">
    <header className="ev-head"><div className="ev-wrap">
      <a className="brand" href={editor} aria-label="ResumePilot 首页"><span className="brand-mark"><FileText size={19}/></span>ResumePilot</a>
      <nav><a className="ev-editor" href={editor}>简历编辑器</a><a href={decision}>Agent 决策</a><a href={comparison}>多模型对比</a><a className="ev-here" aria-current="page" href="#cases">投票实验</a></nav>
      <a className="ev-report" href={report} target="_blank" rel="noopener noreferrer">实验报告</a>
    </div></header>
    <div className="ev-wrap">
      <fieldset data-ready={ready} disabled={!ready}>
        <section className="ev-intro">
          <div>
            <div className="ev-eyebrow"><FlaskConical size={16}/>离线实验 <span>/</span> 虚构样本</div>
            <h1>多顺序投票实验</h1>
            <p>{adaptive?"通过门槛不变。剩余票数无法改变结论时，提前停止推理。":"试遍最后一轮的选项顺序，只有同一动作获得过半票才继续。"}</p>
          </div>
          <div className="ev-actions">
            <button onClick={()=>download(adaptive)}><Download size={16}/>导出实验</button>
            <button className="ev-primary" disabled={running} onClick={replay}><Play size={16}/>回放校验</button>
          </div>
        </section>
        <div role="status" className="ev-status">{status}</div>
        <div className="ev-controls">
          <div role="group" aria-label="投票模式" className="ev-tabs">
            <button disabled={running} aria-pressed={!adaptive} onClick={()=>select(s.id,false)}>完整投票</button>
            <button disabled={running} aria-pressed={adaptive} onClick={()=>select(s.id,true)}>自适应投票</button>
          </div>
        </div>
        {adaptive?<Savings models={adaptiveModels}/>:<Summary/>}
        <section aria-label="逐题票数" className="ev-panel vt-case" id="cases">
          <div className="vt-title">
            <h2>逐题票数</h2>
            <label className="ev-select">
              <select aria-label="投票案例" value={s.id} onChange={e=>select(e.target.value)}>
                {rows.map(({skill,scenario:c})=><option value={c.id} key={c.id}>{skill} · {c.title}</option>)}
              </select><ChevronDown size={16}/>
            </label>
          </div>
          <dl>
            <dt>岗位要求</dt><dd>{s.jd}</dd>
            <dt>简历原文</dt><dd>{s.excerpt}</dd>
            {s.history && <><dt>历史版本</dt><dd>{s.history}</dd></>}
            {s.review && <><dt>复盘建议</dt><dd>{s.review}</dd></>}
            <dt>预设动作</dt><dd><b>{actions[s.expected]}</b> · {s.reason}</dd>
          </dl>
          {s.id==="sql-verify" && <p className="vt-warning">本例只检查了逗号前的分句，漏掉了 10 分钟。动作符合预设，仍需复核证据。</p>}
          {adaptive?<Walkthrough models={adaptiveModels} id={s.id} key={s.id}/>:<div className="ev-grid">
            {models.map(m=><Ballots key={m.key+s.id} model={m} id={s.id}/>)}
          </div>}
          <p>每列对应一次投票。票数只说明同一模型对排序变化的反应，无法表示答案正确的概率。</p>
        </section>
      </fieldset>
      <details className="ev-info">
        <summary>实验方法和编辑器用法</summary>
        <p>两款模型分别投票。每题只执行一次工具流程，固定最后一轮的上下文。二选一要 2 票，三选一要至少 4 票。过半后仍核对已发现的缺口。没有过半时不自动输出追问，人工确认的案例单独计数。</p>
        <p>自适应模式先让每个动作在每个位置出现一次。三选一时，已有 4 票或最高票数加余票仍不足 4 票时停止。二选一仍投满两票。编辑器中勾选「多顺序投票」后，可开启「自适应提前停止」。</p>
        <p>本次比较沿用 {stats.total} 个虚构案例和预设动作。看板回放只使用快照，不会读取简历或下载模型。在简历编辑器的「岗位匹配」中展开「本地模型追问」，可手动开启多顺序投票。编辑器使用 Qwen，首次需下载模型。</p>
        <a href={report} target="_blank" rel="noopener noreferrer">查看实验记录与复现命令</a>
      </details>
    </div>
  </main>;
}
