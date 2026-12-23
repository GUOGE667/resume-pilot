"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import {
  Check, ChevronDown, CircleAlert, Download, FileText, FlaskConical, Link2, Minus, Play,
  RotateCw, ShieldCheck, X,
} from "lucide-react";
import snapshot from "@/evals/dashboard.json";
import { outcome, ranking, summarize, type Query, type Method, type Outcome } from "@/lib/dashboard";
import { type Source } from "@/lib/experience-library";
import { differs, replayQuery } from "@/lib/replay-evaluation";

const docs: Record<string,string> = snapshot.docs;
const sources = snapshot.sources as Source[];
const original:Query[] = snapshot.queries;
const skills = [...new Set(original.map(q=>q.skill))];
const groupNames: Record<string,string> = {
  direct:"原词",paraphrase:"改写",multiple:"多答案",variant:"变体",absent:"无答案",
};
const methodNames:Record<Method,string> = {
  keyword:"关键词",bm25:"BM25",bge:"BGE 离线",direct:"直接引用",visible:"含待核对",
};
const methods:Record<"filter"|"rank",Method[]> = {
  filter:["bm25","direct","visible"],rank:["keyword","bm25","bge"],
};
const labels:Record<Outcome,string> = {
  first:"首位命中",later:"后位命中",miss:"漏检",falseReturn:"误返回",withheld:"正确拒绝",
};
const percentage = (rate:number|null) => rate===null ? "—" : +(rate*100).toFixed(2)+"%";
const reportUrl = "https://github.com/GUOGE667/resume-pilot/blob/main/docs/RETRIEVAL.md";
// Use a full document navigation. The editor initializes the local workspace on load.
const editorUrl = "/";
const decisionUrl = "/eval/agent";
const subscribe = () => () => {};

function CaseLink({id,method,mode}:{id:string;method:Method;mode:"filter"|"rank"}) {
  const [status,setStatus] = useState<"idle"|"copied"|"manual">("idle");
  const path = "/eval?case="+id+"&method="+method+"&view="+mode+"#case";
  const copy = async()=>{
    try {
      await navigator.clipboard.writeText(new URL(path,location.origin).href);
      setStatus("copied");
    } catch { setStatus("manual"); }
  };
  return <div className="ev-share">
    <button onClick={copy}><Link2 size={16}/>{status==="copied"?"已复制链接":"复制案例链接"}</button>
    {status==="manual" && <input aria-label="选中并复制案例链接" readOnly
      value={new URL(path,location.origin).href} onFocus={e=>e.target.select()} onClick={e=>e.currentTarget.select()}/>}
  </div>;
}
const metrics = [
  {key:"hit1",title:"首位命中率",description:"第一条就找对的比例"},
  {key:"recall3",title:"前三条召回率",description:"每题找回的正确材料比例，再取平均"},
  {key:"falseRate",title:"无答案误返回率",description:"无对应任务却返回材料的比例"},
] as const;

function OutcomeMark({value}:{value:Outcome}) {
  const Icon = {first:Check,later:Minus,miss:X,falseReturn:CircleAlert,withheld:ShieldCheck}[value];
  return <Icon size={16} strokeWidth={2.2} aria-hidden="true"/>;
}

function Results({q,method}:{q:Query;method:Method}) {
  const rankingIds = ranking(q,method);
  const result = outcome(q,method);
  return <article className="ev-results">
    <header><h3>{methodNames[method]}</h3><span className={"ev-badge ev-"+result}>
      <OutcomeMark value={result}/>{labels[result]}</span></header>
    {rankingIds.length ? <ol>{rankingIds.map((id,index)=>{
      const match = q.relevant.includes(id);
      return <li key={id} className={match ? "ev-match":""}>
        <span>{index+1}</span>
        <div><small>{id} · {match ? "符合标注":"未匹配标注"}
          {method==="visible" && q.review.includes(id) && " · 仅供核对"}</small>
          <p>{docs[id]}</p></div>
      </li>;
    })}</ol>:<p className="ev-none">{q.relevant.length ? "未返回原句，漏掉了有依据的经历。" : "未返回原句，符合本题标注。"}</p>}
  </article>;
}

export default function EvaluationDashboard() {
  const ready = useSyncExternalStore(subscribe,()=>true,()=>false);
  const [rows,setRows] = useState<Query[]>(original);
  const [mode,setMode] = useState<"filter"|"rank">("filter");
  const [skill,setSkill] = useState("");
  const [method,setMethod] = useState<Method>("visible");
  const [chosen,setChosen] = useState("e2");
  const [progress,setProgress] = useState<number|null>(null);
  const [message,setMessage] = useState("");
  const detail = useRef<HTMLElement>(null);
  useEffect(()=>{
    const search = new URLSearchParams(window.location.search);
    const q = original.find(row=>row.id===search.get("case"));
    if (!q) return;
    const target = (Object.keys(methodNames) as Method[]).find(m=>m===search.get("method")) ?? "visible";
    const frame = requestAnimationFrame(()=>{
      setChosen(q.id);
      setMode(target==="bge" || target==="keyword" || (target==="bm25" && search.get("view")==="rank")?"rank":"filter");
      setMethod(target);
      detail.current?.scrollIntoView({block:"start",behavior:"instant"});
    });
    return ()=>cancelAnimationFrame(frame);
  },[]);
  const subset = rows.filter(q=>!skill || q.skill===skill);
  const variants = methods[mode];
  const stats = variants.map(key=>summarize(subset,key));
  const selected = rows.find(q=>q.id===chosen)!;
  const errors = subset.filter(q=>["miss","falseReturn","later"].includes(outcome(q,method)));
  const index = errors.findIndex(q=>q.id===chosen);
  const showCase = (q:Query) => {
    setChosen(q.id);
    requestAnimationFrame(()=>{
      detail.current?.focus({preventScroll:true});
      detail.current?.scrollIntoView({block:"start",behavior:"instant"});
    });
  };
  function switchMode(next:"filter"|"rank") {
    if (mode===next) return;
    setMode(next);
    setMethod(next==="filter"?"visible":"bm25");
  }
  function filterSkill(next:string) {
    setSkill(next);
    if (next && selected.skill!==next) setChosen(rows.find(q=>q.skill===next && q.group==="paraphrase")!.id);
  }
  async function replay() {
    if (progress!==null) return;
    setMessage("");
    setProgress(0);
    try {
      const next:Query[] = [];
      const changes:string[] = [];
      for (const q of original) {
        if (next.length%5===0) await new Promise(resolve=>window.setTimeout(resolve,0));
        const row = replayQuery(q,sources);
        if (differs(row,q)) changes.push(q.id);
        next.push(row);
        setProgress(next.length);
      }
      setRows(next);
      setMessage(changes.length ? "复测有差异，已更新页面结果。请核对 "+changes.join("、") :
        next.length+" 条查询与快照一致。BGE 沿用离线结果。");
    } catch {
      setMessage("本机复测失败，保留上一次完整结果。请重试。");
    } finally {
      setProgress(null);
    }
  }
  function download() {
    const body = {dataset:snapshot.dataset,skill:skill||"全部",mode,
      bge:"离线快照",summary:variants.map((key,i)=>({method:key,...stats[i]})),
      queries:subset.map(q=>({id:q.id,skill:q.skill,group:q.group,jd:q.jd,
        relevant:q.relevant,results:variants.map(key=>({method:key,outcome:outcome(q,key),ids:ranking(q,key)}))})),
      docs};
    const url = URL.createObjectURL(new Blob([JSON.stringify(body,null,2)],{type:"application/json"}));
    const link = document.createElement("a");
    link.href=url;
    link.download="resumepilot-"+mode+"-"+(skill||"all")+".json";
    link.click();
    window.setTimeout(()=>URL.revokeObjectURL(url),1000);
  }

  return <main className="ev">
    <header className="ev-head"><div className="ev-wrap">
      <a className="brand" href={editorUrl} aria-label="ResumePilot 首页"><span className="brand-mark"><FileText size={19}/></span>ResumePilot</a>
      <nav><a href={editorUrl}>简历编辑器</a><a className="ev-here" aria-current="page" href="#comparison">检索评测</a><a href={decisionUrl}>Agent 决策</a></nav>
      <a className="ev-report" href={reportUrl} target="_blank" rel="noopener noreferrer">实验报告</a>
    </div></header>
    <div className="ev-wrap">
      <fieldset disabled={!ready} data-ready={ready} aria-label="检索评测操作与结果">
      <section className="ev-intro">
        <div>
          <div className="ev-eyebrow"><FlaskConical size={16}/>离线实验 <span>/</span> 虚构样本</div>
          <h1>Agent 检索评测</h1>
          <p>{original.length} 条岗位查询 · {sources.length} 条材料 · {skills.length} 类技能</p>
        </div>
        <div className="ev-actions">
          <button onClick={download} disabled={progress!==null}><Download size={17}/>导出结果</button>
          <button className="ev-primary" onClick={replay} disabled={progress!==null}>
            {progress===null?<Play size={16}/>:<RotateCw size={16}/>}
            {progress===null?"本机复测":"复测中 "+progress+"/"+original.length}
          </button>
        </div>
      </section>
      <div role="status" className="ev-status">{message}</div>
      <div className="ev-controls" id="comparison">
        <div className="ev-tabs" role="group" aria-label="评测环节">
          <button aria-pressed={mode==="filter"} onClick={()=>switchMode("filter")}>证据筛选</button>
          <button aria-pressed={mode==="rank"} onClick={()=>switchMode("rank")}>检索排序</button>
        </div>
        <label className="ev-select"><select aria-label="按技能筛选" value={skill} onChange={e=>filterSkill(e.target.value)}>
          <option value="">全部技能</option>{skills.map(s=><option key={s}>{s}</option>)}
        </select><ChevronDown size={15}/></label>
      </div>
      <div className="ev-grid">
        <section className="ev-chart ev-panel" aria-label="指标对比">
          <h2>{mode==="filter"?"筛选前后对比":"检索方案对比"}</h2>
          <p>有答案 {stats[0].n} 题 · 无答案 {stats[0].absent} 题</p>
          {metrics.map(({key,title,description})=><div key={key} className="ev-group">
            <h3>{title}<small>{key==="falseRate"?"越低越好":"越高越好"}</small></h3>
            <p>{description}</p>
            {variants.map((variant,i)=>{
              const value = stats[i][key];
              const fraction = key==="hit1" ? stats[i].first+"/"+stats[i].n :
                key==="falseRate" ? stats[i].falseReturns+"/"+stats[i].absent : "";
              return <div className={"ev-bar ev-color-"+i} key={variant}>
                <span>{methodNames[variant]}</span><div aria-hidden="true"><i style={{width:percentage(value)}}/></div>
                <small>{fraction}</small><b>{percentage(value)}</b>
              </div>;
            })}
          </div>)}
        </section>
        <section className="ev-matrix ev-panel" aria-label="逐题结果">
          <div className="ev-matrix-title"><h2>逐题结果</h2>
            <label className="ev-select"><select aria-label="逐题方案" value={method} onChange={e=>setMethod(e.target.value as Method)}>
              {variants.map(m=><option key={m} value={m}>{methodNames[m]}</option>)}
            </select><ChevronDown size={15}/></label>
          </div>
          <p>选择格子，查看该题的标注和检索原句。</p>
          <div className="ev-cells">
            <div className="ev-cell-row ev-col-label"><span>技能</span>{Object.values(groupNames).map(t=><span key={t}>{t}</span>)}</div>
            {skills.filter(s=>!skill || s===skill).map(s=><div className="ev-cell-row" key={s}>
              <strong>{s}</strong>
              {Object.keys(groupNames).map(group=>{
                const q = subset.find(row=>row.skill===s && row.group===group)!;
                const state = outcome(q,method);
                return <button key={q.id} className={"ev-"+state} aria-pressed={chosen===q.id}
                  aria-label={s+" "+groupNames[group]+" "+labels[state]} title={q.jd+" · "+labels[state]}
                  onClick={()=>showCase(q)}><OutcomeMark value={state}/></button>;
              })}
            </div>)}
          </div>
          <div className="ev-legend">{(Object.keys(labels) as Outcome[]).map(state=>
            <span key={state}><i className={"ev-"+state}><OutcomeMark value={state}/></i>
              {labels[state]} {subset.filter(q=>outcome(q,method)===state).length}</span>)}</div>
          <p className="ev-note">{method==="visible" ? "直接引用在前，待核对材料在后，合计取前三条。待核对材料需要本人确认。":
            method==="direct" ? "只看通过任务筛选的实践，排除待核对材料。":
            "按同技能候选排序，尚未应用任务证据筛选。"}</p>
          {skill && <div className="ev-shortlist">{subset.map(q=>
            <button key={q.id} aria-pressed={q.id===chosen} onClick={()=>showCase(q)}>
              <span>{q.jd}</span><span className={"ev-badge ev-"+outcome(q,method)}>{labels[outcome(q,method)]}</span>
            </button>)}</div>}
          <button className="ev-errors" disabled={!errors.length} onClick={()=>showCase(errors[(index+1)%errors.length])}>
            {errors.length ? "查看"+(index>=0?"下一条":"首条")+"错例 · 共 "+errors.length+" 题":"当前方案无首位错例"}
          </button>
        </section>
      </div>
      <div className="ev-insight">
        <strong>{mode==="filter"?"筛选取舍":"排序对照"}</strong>
        <p>{mode==="filter" ?
          "在这 "+stats[0].n+" 道有答案的题中，直接引用首位命中 "+stats[1].first+" 道，计入待核对区后命中 "+stats[2].first+" 道。无答案题中，直接引用误返回 "+stats[1].falseReturns+" 道，计入待核对区后误返回 "+stats[2].falseReturns+" 道。" :
          "在这 "+stats[0].n+" 道有答案的题中，BM25 首位命中 "+stats[1].first+" 道，BGE 命中 "+stats[2].first+" 道。三种排序均未设置拒绝阈值，只有技能相同也会返回材料。"}</p>
      </div>
      <section id="case" ref={detail} tabIndex={-1} className="ev-detail ev-panel" aria-label="案例对照">
        <div className="ev-detail-top">
          <div className="ev-eyebrow">案例 {selected.id.toUpperCase()} <span>/</span> {selected.skill} · {groupNames[selected.group]}</div>
          <div>
            <button onClick={()=>showCase(subset[(subset.indexOf(selected)+1)%subset.length])}>下一题</button>
            <button disabled={!errors.length} onClick={()=>showCase(errors[(index+1)%errors.length])}>下一条错例</button>
          </div>
        </div>
        <h2>{selected.jd}</h2>
        <div className="ev-gold"><strong>参考答案</strong>
          <div>{selected.relevant.length ? selected.relevant.map(id=><p key={id}>{id} · {docs[id]}</p>) :
            <p>材料库中没有符合该任务的经历，应当不返回原句。</p>}</div>
        </div>
        <div className="ev-columns">{variants.map(m=><Results key={m} q={selected} method={m}/>)}</div>
        <div className="ev-detail-top">
          <a href="#comparison">返回对比图</a>
          <CaseLink key={chosen+method+mode} id={chosen} method={method} mode={mode}/>
        </div>
      </section>
      </fieldset>
      <details className="ev-info">
        <summary>评测方法与数据来源</summary>
        <p>每个技能有五条可用实践，以及学习计划、否定和面试反馈各一条。每题从同技能的五条实践中检索。采用预先标注的虚构样本，结果只反映这批查询的表现。</p>
        <p>首位命中和前三条召回仅计算有答案的题。多答案题找回两条中的一条计为 50%。无答案误返回率只看无答案题中至少返回一条的比例，不能衡量有答案题中混入的无关材料。错例包括首条未命中和无答案误返回。</p>
        <p>本机复测会在浏览器内对全部查询重新运行关键词、BM25 和任务筛选，并比对已保存排名。BGE 使用预先计算的离线排名。页面不读取个人简历。导出文件包含所选环节及技能的指标、逐题结果和虚构材料。</p>
        <a href={reportUrl} target="_blank" rel="noopener noreferrer">阅读完整实验报告</a>
      </details>
    </div>
  </main>;
}
