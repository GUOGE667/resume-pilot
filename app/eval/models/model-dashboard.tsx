"use client";

import { useEffect, useState } from "react";
import { ChevronDown, Download, FileText, FlaskConical, Play } from "lucide-react";
import qwen from "@/evals/agent-results.json";
import smol from "@/evals/smol-results.json";
import comparison from "@/evals/model-comparison.json";
import order from "@/evals/order-probe.json";
import { counts, evaluateScenario, replayDecisions, type Trace } from "@/lib/decision-evaluation";
import { summarizeOrder, summarizeProfile } from "@/lib/model-comparison";
import { actions, type Action } from "@/lib/local-agent";

const home = "/";
const retrieval = "/eval";
const decisions = "/eval/agent";
const voting = "/eval/vote";
const report = "https://github.com/GUOGE667/resume-pilot/blob/main/docs/MODELS.md";
const models = (["qwen","smol"] as const).map(key=>{
  const rows = (key==="qwen"?qwen:smol).rows as Trace[];
  const profile = comparison.models[key];
  return {
    key,rows,profile,stats:summarizeProfile(profile,rows),probe:summarizeOrder(order[key],rows),
    name:key==="qwen"?"Qwen2.5":"SmolLM2",
    size:key==="qwen"?"0.5B":"135M",
  };
});
const [left,right] = models;
const pairs = left.rows.map(row=>{
  const id = row.scenario.id;
  const other = right.rows.find(r=>r.scenario.id===id)!;
  const base = comparison.baseline.find(b=>b.id===id)!;
  return {id,row,other,base,diff:row.action!==other.action};
});
const ranked = [...pairs].sort((a,b)=>Number(b.diff)-Number(a.diff));
const baseline = pairs.filter(p=>p.base.proposal!==null);
const fixed = {
  proposed:baseline.filter(p=>p.row.scenario.expected===p.base.proposal).length,
  final:baseline.filter(p=>p.row.scenario.expected===p.base.action).length,
  modeled:baseline.length,
};
const tracks = [...models,{key:"first",name:"固定首项",size:"无模型",stats:fixed}];
const runtime = comparison.runtime;
const rounds = left.profile.runs.length;

function download() {
  const blob = new Blob([JSON.stringify({comparison,qwen,smol,order},null,2)],{type:"application/json"});
  const link = document.createElement("a");
  link.href = URL.createObjectURL(blob);
  link.download = "resumepilot-model-comparison.json";
  link.click();
  setTimeout(()=>URL.revokeObjectURL(link.href),1000);
}

const metrics = [
  ["medianMs","整题耗时","秒"],["callMedianMs","单次推理","秒"],
  ["loadMs","模型加载","秒"],["peakMiB","进程峰值","MiB"],["weightMiB","权重文件","MiB"],
] as const;

function Metrics() {
  return <section aria-label="模型指标" className="ev-grid">
    <div className="ev-panel mc-rating">
      <h2>动作符合预设的案例数</h2>
      <p>同一组 {left.stats.modeled} 题 · 每题只计一次</p>
      <div className="mc-axis"><span>决策方式</span><span>初选</span><span>规则核对后</span></div>
      {tracks.map(({key,name,size,stats})=>
        <div key={key} className="mc-axis mc-row" data-model={key}>
          <div><strong>{name}</strong><small>{size}</small></div>
          {(["proposed","final"] as const).map(stage=>
            <div key={stage}>
              <strong>{stats[stage]}<small> / {stats.modeled}</small></strong>
              <div className="mc-track" aria-hidden="true"><i style={{width:100*stats[stage]/stats.modeled+"%"}}/></div>
            </div>)}
        </div>)}
      <p className="mc-aside">固定首项每轮都选第一个选项，同样经过规则核对。另有 {left.stats.direct} 例由规则直接处理，未计入上表。</p>
    </div>
    <div className="ev-panel mc-cost">
      <h2>本机耗时与资源</h2>
      <p>CPU · {runtime.threads} 线程 · {runtime.dtype} 量化 · 每款模型 {rounds} 轮</p>
      <div className="mc-axis"><span>指标</span>{models.map(m=><span key={m.key} data-model={m.key}><i/>{m.name}</span>)}</div>
      {metrics.map(([key,name,unit])=>
        <div className="mc-axis mc-cost-row" key={key}>
          <span>{name}</span>
          {models.map(({stats,key:id})=><div key={id}>
            <strong>{unit==="秒"?(stats[key]/1000).toFixed(2):Math.round(stats[key])}</strong> <small>{unit}</small>
          </div>)}
        </div>)}
      <p className="mc-aside">耗时取中位数，整题耗时不含加载与预热。内存取独立进程的最高值，含运行库和模型。</p>
    </div>
  </section>;
}

function OrderExperiment() {
  return <section className="mc-order" aria-label="选项顺序实验">
    <h2>交换选项顺序，结论还一样吗？</h2>
    <p>固定原有工具和观测，只把最后一轮追问选项倒序，再各运行 {baseline.length} 题。表中分数是最终动作符合预设的题数。</p>
    <table>
      <thead><tr><th>模型</th><th>原顺序</th><th>倒序后</th><th>初选改变</th></tr></thead>
      <tbody>{models.map(({key,name,stats,probe})=>
        <tr key={key}><th scope="row">{name}</th><td>{stats.final}/{stats.modeled}</td>
          <td>{probe.final}/{probe.total}</td><td>{probe.changed} 题</td></tr>)}</tbody>
    </table>
    <p>原顺序下，含工具选择在内，Qwen 有 {left.probe.first}/{left.probe.choices} 次选择首项，SmolLM2 有 {right.probe.first}/{right.probe.choices} 次。
      两种顺序下得分领先的模型不同，单一排列不足以决定选型。</p>
  </section>;
}

function ModelCase({model,row}:{model:typeof left;row:Trace}) {
  const {tools,inferences} = counts(row);
  const samples = model.profile.runs.map(run=>(run.timings as Record<string,{ms:number}>)[row.scenario.id]);
  const match = row.action===row.scenario.expected;
  const reversed = order[model.key].find(s=>s.id===row.scenario.id);
  return <article data-model={model.key}>
    <header><h3><i/>{model.name} · {model.size}</h3><span data-match={match}>{match?"符合预设":"未符合预设"}</span></header>
    <dl>
      <dt>初选</dt><dd>{row.proposal ? actions[row.proposal] : "未调用模型"}</dd>
      <dt>最终</dt><dd>{actions[row.action]}</dd>
    </dl>
    <p>{inferences} 次推理 · {tools} 次工具检查</p>
    {row.proposal && <p>各轮耗时 {samples.map(s=>(s.ms/1000).toFixed(2)).join(" / ")} 秒</p>}
    <blockquote>{row.question}</blockquote>
    {reversed && <details><summary>查看倒序结果</summary>
      <dl><dt>初选</dt><dd>{actions[reversed.proposal as Action]}</dd>
        <dt>最终</dt><dd>{actions[reversed.action as Action]}</dd></dl>
    </details>}
    <details><summary>查看执行轨迹</summary>
      <ol>{row.steps.map((step,i)=><li key={i}><b>{step.tool}</b> · {step.observation}</li>)}</ol>
    </details>
  </article>;
}

function Case({pair,select}:{pair:typeof pairs[number];select:(id:string)=>void}) {
  const {row,other,base} = pair;
  const s = row.scenario;
  return <section className="ev-panel mc-case" aria-label="逐题对照" id="cases">
    <div className="mc-title">
      <h2>逐题对照</h2>
      <label className="ev-select">
        <select aria-label="对比案例" value={pair.id} onChange={e=>select(e.target.value)}>
          {ranked.map(p=><option key={p.id} value={p.id}>{p.row.skill} · {p.row.scenario.title}{p.diff?" · 结论不同":""}</option>)}
        </select><ChevronDown size={16}/>
      </label>
    </div>
    <div className="mc-diffs">
      <span>最终动作不同</span>
      {pairs.filter(p=>p.diff).map(p=><button key={p.id} onClick={()=>select(p.id)}
        aria-pressed={p.id===pair.id}>{p.row.skill} · {p.row.scenario.title}</button>)}
      {!pairs.some(p=>p.diff) && <span>0 例</span>}
    </div>
    <dl>
      <dt>岗位要求</dt><dd>{s.jd}</dd>
      <dt>简历原文</dt><dd>{s.excerpt}</dd>
      {row.metricClause && <><dt>相邻指标</dt><dd><b>{row.metricClause}</b></dd></>}
      {s.history && <><dt>历史版本</dt><dd>{s.history}</dd></>}
      {s.review && <><dt>复盘建议</dt><dd>{s.review}</dd></>}
      <dt>预设动作</dt><dd><b>{actions[s.expected]}</b> · {s.reason}</dd>
    </dl>
    <div className="ev-grid">
      <ModelCase model={left} row={row}/>
      <ModelCase model={right} row={other}/>
    </div>
    <p>固定首项 · {base.proposal ? "初选为"+actions[base.proposal as Action]+"，最终为"+actions[base.action as Action] : "规则直接处理，未调用模型"}</p>
  </section>;
}

export default function ModelDashboard() {
  const [ready,setReady] = useState(false);
  const [pair,setPair] = useState(ranked[0]);
  const [status,setStatus] = useState("");
  const [running,setRunning] = useState(false);
  useEffect(()=>{
    const frame = requestAnimationFrame(()=>{
      const id = new URLSearchParams(location.search).get("case");
      setPair(pairs.find(p=>p.id===id) ?? ranked[0]);
      setReady(true);
    });
    return ()=>cancelAnimationFrame(frame);
  },[]);
  function select(id:string) {
    setPair(pairs.find(p=>p.id===id)!);
    const url = new URL(location.href);
    url.searchParams.set("case",id);
    history.replaceState(history.state,"",url);
  }
  async function replay() {
    setRunning(true);
    setStatus("正在用已记录的选项重跑检索、工具与规则…");
    try {
      let total = 0;
      for (const model of models) total += await replayDecisions(model.rows);
      for (const {row,base} of pairs) {
        const result = await evaluateScenario(row.scenario,async()=>0);
        if (result.action!==base.action || result.proposal!==base.proposal) throw new Error("固定首项有差异");
      }
      setStatus(total+" 条轨迹一致，固定首项也已复核。回放没有重新运行模型或计时。");
    } catch (error) {
      setStatus("校验未通过 · "+(error instanceof Error ? error.message : "请检查快照"));
    } finally {setRunning(false);}
  }
  return <main className="ev mc">
    <header className="ev-head"><div className="ev-wrap">
      <a className="brand" href={home} aria-label="ResumePilot 首页"><span className="brand-mark"><FileText size={19}/></span>ResumePilot</a>
      <nav><a className="ev-editor" href={home}>简历编辑器</a><a className="mc-retrieval" href={retrieval}>检索评测</a><a href={decisions}>Agent 决策</a><a className="ev-here" aria-current="page" href="#cases">多模型对比</a><a href={voting}>投票实验</a></nav>
      <a className="ev-report" href={report} target="_blank" rel="noopener noreferrer">实验报告</a>
    </div></header>
    <div className="ev-wrap">
      <fieldset data-ready={ready} disabled={!ready}>
        <section className="ev-intro">
          <div>
            <div className="ev-eyebrow"><FlaskConical size={16}/>离线实验 <span>/</span> 虚构样本</div>
            <h1>本地模型对比</h1>
            <p>{pairs.length} 个中文案例 · 两款模型 · 同一套工具与规则</p>
          </div>
          <div className="ev-actions">
            <button onClick={download}><Download size={16}/>导出对比</button>
            <button className="ev-primary" onClick={replay} disabled={running}><Play size={16}/>校验两组轨迹</button>
          </div>
        </section>
        <div className="ev-status" role="status">{status}</div>
        <Metrics/>
        <OrderExperiment/>
        <p className="mc-limit">每题仅预设一个动作，其他选择也可能合理。结果限于本机和这组中文样本。访问与回放均无需下载模型，也不会读取简历。</p>
        <Case pair={pair} select={select}/>
      </fieldset>
      <details className="ev-info">
        <summary>实验环境与计分方式</summary>
        <p>{runtime.cpu} · {runtime.platform} {runtime.arch} · Node {runtime.node} · Transformers.js {runtime.transformers}</p>
        <p>两款模型各在独立进程运行两轮，顺序为 Qwen、SmolLM2、SmolLM2、Qwen。使用各自的对话模板和相同的中文指令，工具观测随选择变化。每轮先预热一次。每题允许最多两次工具检查，再选择一次追问或停止。</p>
        <p>单次推理含分词和受限解码，唯一选项直接执行。耗时来自本机 Node 进程，浏览器使用保存的选择回放。SmolLM2 主要面向英语，这次结果仅供中文场景选型参考。</p>
        <a href={report} target="_blank" rel="noopener noreferrer">查看实验方法与复现命令</a>
      </details>
    </div>
  </main>;
}
