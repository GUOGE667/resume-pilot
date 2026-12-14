"use client";

import { useState } from "react";
import { BookOpen } from "lucide-react";
import { Button } from "@/components/ui/button";
import { evidenceLabels } from "@/lib/job-match";
import { libraryGuidance, type LibraryResult, type ReviewNote } from "@/lib/experience-library";

export function ExperienceLibrary({result, skill, onUse}: {
  result: LibraryResult; skill: string; onUse?: (text:string,source:string)=>void;
}) {
  const {facts, advice, cautions, uncertain} = result;
  return <section className="experience-library" aria-label="个人经历库">
    <header><BookOpen size={18} aria-hidden="true"/><strong>个人经历库</strong><span>{skill}</span></header>
    {result.taskMissing && <strong className="library-missing">任务证据不足</strong>}
    <p>{libraryGuidance(result)}</p>
    {facts.map(hit=><article key={"fact:"+hit.text}>
      <small>{hit.current ? "当前版" : "历史版"} · {hit.source}</small>
      <blockquote>{hit.text}</blockquote>
      {!hit.current && onUse && <Button variant="outline" onClick={()=>onUse(hit.text,hit.source)}>引用到补充框</Button>}
    </article>)}
    {!!uncertain.length && <details>
      <summary>部分词语相同 · 待核对（{uncertain.length}）</summary>
      <p>这些描述可能涉及其他任务，仅供回忆，不提供直接引用。</p>
      {uncertain.map(hit=><article key={hit.text}>
        <small>{hit.source}</small><blockquote>{hit.text}</blockquote>
      </article>)}
    </details>}
    {advice.map(hit=><article className="library-advice" key={"advice:"+hit.text}>
      <small>复盘建议 · {hit.source} · {new Date(hit.saved).toLocaleDateString("zh-CN")}</small>
      <blockquote>{hit.text}</blockquote>
      <small>{hit.level === "missing" ? "按岗位名称找到，" : ""}仅供回忆，不计入实践。</small>
    </article>)}
    {!!cautions.length && <details>
      <summary>其他提及 · 需核对（{cautions.length}）</summary>
      {cautions.map(hit=><article key={hit.text}>
        <small>{evidenceLabels[hit.level]} · {hit.source}</small><blockquote>{hit.text}</blockquote>
      </article>)}
    </details>}
    <small>检索本机各版本的项目、实习和已保存的复盘，排除内置示例原句。最多展示 3 条实践和 2 条复盘。</small>
  </section>;
}

export function ReviewShelf({notes, remove}: {notes:ReviewNote[]; remove:(id:string)=>void}) {
  const [confirm,setConfirm] = useState("");
  return <details className="review-shelf">
    <summary>经历库中的面试复盘（{notes.length}）</summary>
    <p>在 EchoHire 报告中返回简历页，再点「保存到经历库」。复盘只保存在当前浏览器，与简历备份分开管理。</p>
    {notes.map(note=><article key={note.id}>
      <strong>{note.role} · {new Date(note.saved).toLocaleString("zh-CN")}</strong>
      {note.lines.map((line,i)=><p key={i}>{line}</p>)}
      {confirm === note.id ? <div className="coach-actions">
        <Button variant="destructive" onClick={()=>{remove(note.id);setConfirm("");}}>确认移除</Button>
        <Button variant="outline" onClick={()=>setConfirm("")}>取消</Button>
      </div> : <Button variant="outline" onClick={()=>setConfirm(note.id)}>移除复盘</Button>}
    </article>)}
  </details>;
}
