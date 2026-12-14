"use client";

import { useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { LocalAgent } from "@/components/local-agent";
import { ExperienceLibrary } from "@/components/experience-library";
import { retrieveLibrary, type Source } from "@/lib/experience-library";
import { destinations, planReview, previewAddition } from "@/lib/evidence-coach";
import { evidenceLabels } from "@/lib/job-match";
import type { ResumeDraft } from "@/lib/resume-backup";

export function EvidenceCoach({draft, library, onSave}: {draft:ResumeDraft; library:Source[]; onSave:(next:ResumeDraft, label:string) => void}) {
  const [skipped, setSkipped] = useState<string[]>([]);
  const [selected, setSelected] = useState("");
  const [target, setTarget] = useState<number | null>(null);
  const [answer, setAnswer] = useState("");
  const [citations,setCitations] = useState<string[]>([]);
  const [preview, setPreview] = useState<ReturnType<typeof previewAddition> | null>(null);
  const [error, setError] = useState("");
  const plan = useMemo(()=>planReview(draft, skipped, selected),[draft,skipped,selected]);
  const options = destinations(draft);
  const item = plan.focus;
  const result = useMemo(()=>item ? retrieveLibrary(library,item) : null,[item,library]);
  const position = target ?? plan.destination;
  const reset = () => { setPreview(null); setError(""); setAnswer(""); setCitations([]); setTarget(null); setSelected(""); };
  const cite = (text:string,source:string) => {
    if (answer.includes(text)) { setError("补充框已有这条原文。"); return; }
    const next = [answer,text].filter(Boolean).join("\n");
    if (next.length > 1500) { setError("合并后超过 1500 字，请先精简补充内容。"); return; }
    setAnswer(next);
    setCitations([...new Set([...citations,source])]);
    setError("");
  };
  const attempt = (fn:()=>void) => {
    try { setError(""); fn(); }
    catch (err) { setError(err instanceof Error ? err.message : "操作失败，请重试。"); }
  };
  if (plan.failed) return <div className="coach" role="alert">{plan.trace.at(-1)}
    <button type="button" onClick={()=>setSkipped([...skipped])}>重新检查</button></div>;
  if (!item) return <div className="coach"><strong>本轮已核对完毕</strong>
    <button type="button" onClick={()=>setSkipped([])}>重新核对</button></div>;
  const editable = item.level !== "negative" && item.level !== "conflict";
  return <section className="coach" aria-label="逐项补充经历">
    <div className="review-heading"><strong>逐项补充经历</strong><span>本地规则 · 已跳过 {skipped.length} 项</span></div>
    <label className="field"><span>当前要求</span>
      <select value={item.label} disabled={!!preview} onChange={e=>{reset(); setSelected(e.target.value);}}>
        {plan.pending.map(x=><option key={x.label} value={x.label}>{x.label} · {evidenceLabels[x.level]}</option>)}
      </select>
    </label>
    <p>{result?.currentMismatch ? "当前原文能说明用过该技能，但还需核对是否做过岗位要求的具体任务。" : plan.question}</p>
    {item.evidence && <blockquote>{item.evidence.section} · {item.evidence.excerpt}</blockquote>}
    {item.contrary && <blockquote>{item.contrary.section} · {item.contrary.excerpt}</blockquote>}
    {!preview && result && <ExperienceLibrary result={result} skill={item.label} onUse={editable && options.length ? cite : undefined}/>}
    {editable && !preview && !result?.taskMissing && <LocalAgent key={JSON.stringify([item.label,result?.advice.map(x=>x.saved),result?.facts.map(x=>x.source)])} item={item} library={result}/>}
    {editable && (!options.length ? <p>请先到「项目」或「经历」添加一个条目。</p> : <>
      <label className="field"><span>补充到</span>
        <select value={position} disabled={!!preview} onChange={e=>{setTarget(Number(e.target.value));setError("");}}>
          {options.map((entry,i)=><option value={i} key={entry.title}>{entry.title} · {entry.name || "未命名"}</option>)}
        </select>
      </label>
      {citations.length > 0 && answer.trim() && <small role="status">曾引用「{citations.join("、")}」。请核对目标条目和本人分工，避免把不同项目合并。</small>}
      {preview ? <div className="coach-preview" role="status">
        <strong>另存前核对</strong>
        <p>{preview.before || "原描述为空"}</p><ins>{preview.text}</ins>
        <p>复核结果 · {evidenceLabels[preview.level]}</p>
        {preview.findings.map(f=><p key={f.issue}>{f.suggestion}</p>)}
        <small>仅追加上方高亮文字。请确认内容真实，原版会保留。</small>
      </div> : <label className="field"><span>补充原文</span>
        <textarea maxLength={1500} value={answer} placeholder="写下你实际完成的工作和可核验的结果" onChange={e=>{setAnswer(e.target.value);setError("");}} />
      </label>}
    </>)}
    {error && <p role="alert">{error}</p>}
    <div className="coach-actions">
      {preview ? <>
        <Button onClick={()=>attempt(()=>onSave(preview.next, item.label))}>确认另存为新版本</Button>
        <Button variant="outline" onClick={()=>{setPreview(null);setError("");}}>返回编辑</Button>
      </> : <>
        {editable && !!options.length && <Button onClick={()=>attempt(()=>setPreview(previewAddition(draft, options[position], item.label, answer)))}>预览修改</Button>}
        <Button variant="outline" onClick={()=>{setSkipped([...skipped, item.label]);reset();}}>跳过该项</Button>
      </>}
    </div>
    <details><summary>查看处理步骤</summary><ol>{[...plan.trace,...(preview?.trace ?? [])].map(line=><li key={line}>{line}</li>)}</ol></details>
  </section>;
}
