"use client";

import { useState } from "react";
import { Activity, ChevronDown } from "lucide-react";
import { LocalAgent } from "@/components/local-agent";
import type { ModelTrace } from "@/lib/local-agent";
import type { planReview, previewAddition } from "@/lib/evidence-coach";
import type { LibraryResult } from "@/lib/experience-library";
import { minimumCoverage, reviewCoverage } from "@/lib/task-relevance";

type Props = {
  plan: ReturnType<typeof planReview>;
  library: LibraryResult | null;
  preview: ReturnType<typeof previewAddition> | null;
};
type Row = { label:string; ms?:number; warning?:boolean };
const duration = (ms:number) => ms<0.1 ? "<0.1 ms" : ms<1000 ? ms.toFixed(1)+" ms" : (ms/1000).toFixed(2)+" s";
const percent = (value:number) => +(value*100).toFixed(1)+"%";

function Timeline({rows}:{rows:Row[]}) {
  return <ol className="trace-list">{rows.map(({label,ms,warning},i)=>
    <li key={i} className={warning?"trace-warning":undefined}>
      <span>{label}</span>{ms!==undefined && <time>{duration(ms)}</time>}
    </li>)}</ol>;
}

export function AgentInspector({plan,library,preview}:Props) {
  const [model,setModel] = useState<ModelTrace|null>(null);
  const item = plan.focus;
  const stats = library?.stats;
  const blocked = plan.failed ? "检查失败" : item?.level==="negative" ? "明确未实践" :
    item?.level==="conflict" ? "原文有冲突" : library?.taskMissing ? "任务证据不足" : "";
  const verdict = blocked || (library?.facts.some(f=>!f.current) ? "找到历史依据" :
    item?.level==="practice" && !library?.currentMismatch ? "已有实践" : "需本人补充");
  const rows:Row[] = plan.events.map(e=>({label:e.message,ms:e.ms,warning:e.outcome!=="ok"}));
  if (stats) {
    rows.push({label:"经历库检索 · 扫描 "+stats.scanned+" 条，去重后有 "+stats.candidates+" 条同技能实践",ms:stats.rankMs});
    rows.push({label:stats.terms ? "任务核对 · "+stats.terms+" 个任务词"+
      (stats.best===null?"，没有候选实践":"，最高覆盖 "+percent(stats.best)) : "仅按技能匹配 · 未提取到具体任务词",ms:stats.filterMs});
  }
  const total = rows.reduce((sum,row)=>sum+(row.ms??0),0);
  const stop = blocked ? (plan.failed ? "工具重试后仍未完成，未启动模型。" :
    blocked==="任务证据不足" ? "缺少匹配的任务依据，已暂停引用和模型追问。" :
    "请先核对当前原文，已暂停引用和模型追问。") : "";
  return <>
    {item && !blocked && <div hidden={!!preview && model?.state!=="运行中"}>
      <LocalAgent item={item} library={library} onTrace={setModel}/>
    </div>}
    <details className="agent-inspector">
      <summary>
        <Activity size={17} aria-hidden="true"/><strong>Agent 运行记录</strong>
        <span className={blocked?"trace-warning":undefined}>{verdict}</span>
        <ChevronDown size={16} aria-hidden="true"/>
      </summary>
      <div className="trace-body">
        <div className="trace-heading"><strong>本地规则 · {item?.label || "岗位匹配"}</strong><time>{duration(total)}</time></div>
        <Timeline rows={rows}/>
        {stats && <>
          <dl className="trace-stats">
            <div><dt>通过</dt><dd>{stats.passed}</dd></div>
            <div><dt>待核对</dt><dd>{stats.pending}</dd></div>
            <div><dt>已过滤</dt><dd>{stats.excluded}</dd></div>
          </dl>
          <p>统计全部候选实践，复盘建议不计入。{stats.terms>0 &&
            "任务词覆盖达到 "+percent(minimumCoverage)+" 通过，达到 "+percent(reviewCoverage)+" 但未通过时仅供核对。覆盖率不代表可信度。"}</p>
        </>}
        {stop && <p className="trace-stop">{stop}</p>}
        <div className="trace-heading"><strong>本地模型 · {model?.state ?? "未运行"}</strong>
          {model && model.state!=="运行中" && <time>{duration(model.ms)}</time>}
        </div>
        {model && <>
          <p>已完成 {model.steps.filter(s=>s.kind==="choice").length} 次模型选择，执行 {model.steps.filter(s=>s.kind==="tool").length} 次检查。唯一选项不计入模型选择，首次调用可能含加载耗时。</p>
          <Timeline rows={model.steps.map(s=>({label:s.tool+" · "+s.observation,ms:s.ms}))}/>
          {["已取消","超时","失败"].includes(model.state) && <p className="trace-stop">本轮未生成追问，仍可使用规则提示。</p>}
        </>}
        {preview && <>
          <div className="trace-heading"><strong>另存前复核</strong></div>
          <Timeline rows={preview.trace.map((label,i)=>({label,ms:preview.durations[i]}))}/>
        </>}
        <small>只显示当前要求及最近一次模型运行。耗时按本机实测，切换要求或离开页面后清除。</small>
      </div>
    </details>
  </>;
}
