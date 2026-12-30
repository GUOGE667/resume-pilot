"use client";

import { useEffect, useState } from "react";
import { Download, FileText, FlaskConical, Play, ArrowRight, Check, ChevronDown } from "lucide-react";
import snapshot from "@/evals/agent-results.json";
import { counts, replayDecisions, summarizeDecisions, type Trace } from "@/lib/decision-evaluation";
import { actions } from "@/lib/local-agent";
import { evidenceLabels } from "@/lib/job-match";

const home = "/";
const retrieval = "/eval";
const modelUrl = "/eval/models";
const report = "https://github.com/GUOGE667/resume-pilot/blob/main/docs/DECISIONS.md";
const rows = snapshot.rows as Trace[];
const stats = summarizeDecisions(rows);
const changed = (row:Trace)=>row.proposal!==null && row.action!==row.proposal;
const filters = [
  {name:"全部案例",cases:rows},
  {name:"规则修正",cases:rows.filter(changed)},
  {name:"规则直达",cases:rows.filter(row=>row.proposal===null)},
  {name:"未符合预期",cases:rows.filter(row=>row.action!==row.scenario.expected)},
].filter(f=>f.cases.length);
const initial = rows.find(changed) ?? rows[0];

function download() {
  const link = document.createElement("a");
  link.href = URL.createObjectURL(new Blob([JSON.stringify(snapshot,null,2)],{type:"application/json"}));
  link.download = "resumepilot-agent-traces.json";
  link.click();
  setTimeout(()=>URL.revokeObjectURL(link.href),1000);
}

function Overview() {
  return <section className="ev-panel dec-summary" aria-label="决策对照">
    <div>
      <h2>追问是否符合预期</h2>
      <p>同一组 {stats.modeled} 例，逐题对照预设动作</p>
      {([["模型初选",stats.proposed],["最终动作",stats.final]] as const).map(([label,value])=>
        <div className="dec-bar" key={label}>
          <span>{label}</span>
          <div aria-hidden="true">{Array.from({length:stats.modeled},(_,i)=><i key={i} data-on={i<value}/>)}</div>
          <strong>{value}/{stats.modeled}</strong>
        </div>)}
    </div>
    <div>
      <h3>规则修正</h3>
      <strong>{stats.changes}<small> 例</small></strong>
      <p>{stats.fixed} 例转为符合，{stats.regressed} 例转为不符</p>
    </div>
    <div>
      <h3>规则直达</h3>
      <strong>{stats.directMatches}<small> / {stats.direct} 例符合预期</small></strong>
      <p>未调用模型，单独统计</p>
    </div>
  </section>;
}

function outcome(row:Trace) {
  if (row.scenario.expected!==row.action) return "未符合";
  if (!row.proposal) return "直达";
  return changed(row) ? "修正" : "一致";
}

function Detail({row}:{row:Trace}) {
  const {scenario:s,skill,question,steps,action,proposal,evidence} = row;
  const {inferences,tools} = counts(row);
  const truncated = s.level==="practice" && !s.history && evidence && !row.metricClause && evidence!==s.excerpt.replace(/[。！？]$/,"");
  return <section aria-label="案例详情" className="ev-panel dec-detail" id="detail">
    <div className="dec-title">
      <h2>{skill} · {s.title}</h2>
      <span>{evidenceLabels[s.level]}</span>
    </div>
    <dl>
      <dt>岗位要求</dt><dd>{s.jd}</dd>
      <dt>简历原文</dt><dd>{s.excerpt}</dd>
      {s.history && <><dt>历史版本</dt><dd>{s.history}</dd></>}
      {s.review && <><dt>复盘建议</dt><dd>{s.review}</dd></>}
      {truncated && <><dt>命中片段</dt><dd>{evidence}</dd></>}
      {row.metricClause && <>
        <dt>实践分句</dt><dd>{evidence}</dd>
        <dt>相邻指标</dt><dd className="dec-metric">{row.metricClause}</dd>
      </>}
    </dl>
    {truncated && <p className="dec-warning">命中片段只覆盖部分原文，请核对上下文。</p>}
    {row.metricClause && <p className="dec-context">本地检查会同时读取这两段。模型只收到检查摘要，原始数字留在浏览器。</p>}
    <div className="dec-compare">
      <div><span>{proposal ? "模型初选" : "决策路径"}</span><strong>{proposal ? actions[proposal] : "未调用模型"}</strong></div>
      <ArrowRight size={18} aria-hidden="true"/>
      <div><span>最终动作</span><strong>{actions[action]}</strong></div>
    </div>
    <p className="dec-expected">{s.expected===action && <Check size={16}/>}预设动作 · {actions[s.expected]}</p>
    <p>{s.reason}</p>
    <blockquote>{question}</blockquote>
    <div className="dec-title">
      <h3>执行轨迹</h3><span>{inferences} 次推理 · {tools} 次工具检查</span>
    </div>
    <ol>
      {steps.map((step,i)=><li key={i} data-kind={step.kind ?? "rule"}>
        <span>{String(i+1).padStart(2,"0")}</span>
        <b>{step.tool}</b><span>{step.observation}</span>
      </li>)}
    </ol>
    {row.decisions.length>0 && <details>
      <summary>查看各轮候选项</summary>
      {row.decisions.map((d,i)=><div key={i}>
        <strong>第 {i+1} 轮 · {d.choices.length===1 ? "唯一选项，跳过推理" : "模型选择"}</strong>
        <p>{d.choices.map((text,index)=><span key={text} data-chosen={index===d.index}>{index===d.index?"✓ ":""}{text}</span>)}</p>
      </div>)}
    </details>}
  </section>;
}

export default function AgentDashboard() {
  const [ready,setReady] = useState(false);
  const [active,setActive] = useState(filters[0]);
  const [selected,setSelected] = useState(initial);
  const [message,setMessage] = useState("");
  const [running,setRunning] = useState(false);
  useEffect(()=>{
    const frame = requestAnimationFrame(()=>{
      const id = new URLSearchParams(location.search).get("case");
      setSelected(rows.find(row=>row.scenario.id===id) ?? initial);
      setReady(true);
    });
    return ()=>cancelAnimationFrame(frame);
  },[]);
  const select = (row:Trace)=>{
    setSelected(row);
    const url = new URL(location.href);
    url.searchParams.set("case",row.scenario.id);
    url.hash = "";
    history.replaceState(history.state,"",url);
  };
  const replay = async()=>{
    setRunning(true);
    setMessage("正在用快照选择重跑控制器…");
    try {
      const n = await replayDecisions(rows);
      setMessage(n+" 条轨迹与快照一致。已重跑检索、工具和规则，未重新推理。");
    } catch (error) {
      setMessage("校验未通过 · "+(error instanceof Error ? error.message : "请重新加载快照"));
    } finally { setRunning(false); }
  };
  return <main className="ev dec">
    <header className="ev-head"><div className="ev-wrap">
      <a className="brand" href={home} aria-label="ResumePilot 首页"><span className="brand-mark"><FileText size={19}/></span>ResumePilot</a>
      <nav><a href={home} className="ev-editor">简历编辑器</a><a href={retrieval}>检索评测</a><a href="#cases" aria-current="page" className="ev-here">Agent 决策</a><a href={modelUrl}>多模型对比</a></nav>
      <a className="ev-report" href={report} target="_blank" rel="noopener noreferrer">实验报告</a>
    </div></header>
    <div className="ev-wrap">
      <fieldset disabled={!ready} data-ready={ready} aria-label="决策评测操作与结果">
        <section className="ev-intro">
          <div>
            <div className="ev-eyebrow"><FlaskConical size={16}/>离线实验 <span>/</span> 虚构样本</div>
            <h1>Agent 决策评测</h1>
            <p>{stats.total} 个案例 · Qwen2.5-0.5B Instruct · 本机推理快照</p>
          </div>
          <div className="ev-actions">
            <button onClick={download}><Download size={16}/>导出轨迹</button>
            <button className="ev-primary" disabled={running} onClick={replay}><Play size={16}/>回放校验</button>
          </div>
        </section>
        <div role="status" className="ev-status">{message}</div>
        <Overview/>
        <p className="dec-note">每例预先指定一个动作，其他追问也可能合理。结果仅反映这组案例。回放不下载模型，也不读取你的简历。</p>
        <div className="ev-controls" id="cases">
          <div className="ev-tabs" role="group" aria-label="按结果筛选">
            {filters.map(filter=><button key={filter.name} aria-pressed={active===filter} onClick={()=>{
              setActive(filter);
              select(filter.cases[0]);
            }}>{filter.name}</button>)}
          </div>
          <span>共 {active.cases.length} 例</span>
        </div>
        <div className="dec-layout">
          <section className="ev-panel dec-list" aria-label="选择案例">
            {active.cases.map(row=><button key={row.scenario.id} aria-pressed={row===selected}
              onClick={()=>select(row)} aria-controls="detail">
              <strong>{row.skill}</strong><span>{row.scenario.title}</span>
              <small data-outcome={outcome(row)}>{outcome(row)}</small>
            </button>)}
          </section>
          <label className="dec-mobile">
            <select aria-label="选择案例" value={selected.scenario.id}
              onChange={e=>select(active.cases.find(r=>r.scenario.id===e.target.value)!)}>
              {active.cases.map(r=><option key={r.scenario.id} value={r.scenario.id}>{r.skill} · {r.scenario.title} · {outcome(r)}</option>)}
            </select><ChevronDown size={17} aria-hidden="true"/>
          </label>
          <Detail row={selected}/>
        </div>
      </fieldset>
      <footer className="dec-note">本次共 {stats.inferences} 次模型推理、{stats.tools} 次工具检查。唯一选项不计入推理。 <a href={report} target="_blank" rel="noopener noreferrer">实验方法与限制</a></footer>
    </div>
  </main>;
}
