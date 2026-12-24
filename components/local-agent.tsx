"use client";

import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import type { JobRequirement } from "@/lib/job-match";
import type { LibraryResult } from "@/lib/experience-library";
import { actions, runLocalAgent, type Action, type AgentResult, type AgentStep, type Choose, type ModelTrace } from "@/lib/local-agent";
import { adaptiveTally, tally } from "@/lib/order-vote";

const directions = new Set(Object.values(actions));
type Mode = "single" | "vote" | "adaptive";

export function LocalAgent({item,library,onTrace}: {
  item:JobRequirement;library:LibraryResult|null;onTrace:(trace:ModelTrace|null)=>void;
}) {
  const [status,setStatus] = useState("");
  const [mode,setMode] = useState<Mode>("single");
  const voting = mode!=="single";
  const adaptive = mode==="adaptive";
  const [result,setResult] = useState<AgentResult|null>(null);
  const [selected,setSelected] = useState<Action|null>(null);
  const vote = result?.vote;
  const totals = vote && (vote.stop ? adaptiveTally : tally)(vote.ballots[0].order,vote.ballots).totals;
  const maxVotes = totals?.size===2 ? 2 : 6;
  const question = result?.action==="review"
    ? result.options.find(option=>option.action===selected && selected!=="skip")?.question : result?.question;
  const active = useRef<{start:number;steps:AgentStep[]}>({start:0,steps:[]});
  const publish = (state:ModelTrace["state"]) => {
    const {steps,start} = active.current;
    onTrace({state,steps,ms:performance.now()-start});
  };
  const [running,setRunning] = useState(false);
  const current = useRef<AbortController | null>(null);
  useEffect(()=>()=>{ current.current?.abort(); },[]);
  const changeMode = (next:Mode)=>{
    setMode(next);
    setSelected(null);
    setResult(null);
    setStatus("");
    onTrace(null);
  };
  const cancel = () => {
    current.current?.abort();
    publish("已取消");
    setStatus("已取消，可继续使用上方规则提示。");
    setRunning(false);
  };
  const run = async () => {
    current.current?.abort();
    const controller = new AbortController();
    current.current = controller;
    const {signal} = controller;
    let worker: Worker | undefined;
    let timeout: number | undefined;
    setStatus("正在准备本地模型…");
    setResult(null);
    setSelected(null);
    active.current = {start:performance.now(),steps:[]};
    publish("运行中");
    setRunning(true);
    try {
      worker = new Worker("/qwen-worker.mjs",{type:"module"});
      const runner = worker;
      timeout = window.setTimeout(()=>{
        controller.abort();
        publish("超时");
        setStatus("加载或推理超时，请使用上方规则提示。");
        setRunning(false);
      },240000);
      let round = 0;
      const choose: Choose = decision => new Promise((resolve,reject)=>{
        const votingNow = voting && decision.choices.every(choice=>directions.has(choice));
        if (votingNow) round++;
        const abort = ()=>reject(new Error("cancelled"));
        signal.addEventListener("abort",abort,{once:true});
        runner.onerror = ()=>reject(new Error("worker"));
        runner.onmessage = ({data})=>{
          if (signal.aborted) return;
          if (data.status === "loading") {
            setStatus(data.percent === 100 ? "正在初始化模型…" : "正在加载模型 · " + data.percent + "%");
          } else if (data.status === "thinking") setStatus(votingNow
            ? (adaptive ? "自适应投票" : "正在投票")+" · "+round+" / "+(decision.choices.length===2 ? 2 : 6)
            : "正在本机选择下一步…");
          else {
            signal.removeEventListener("abort",abort);
            if (data.status === "done") resolve(data.index);
            else reject(new Error("inference"));
          }
        };
        runner.postMessage(decision);
      });
      const output = await runLocalAgent(item,choose,signal,steps=>{
        if (signal.aborted) return;
        active.current.steps = steps;
        publish("运行中");
      },library,mode);
      if (!signal.aborted) {
        publish("已完成");
        setResult(output);
        setStatus(output.action==="review" ? "投票已完成 · 待本人选择" : "已完成 · Qwen2.5 0.5B");
      }
    } catch {
      if (!signal.aborted) publish("失败");
      if (!signal.aborted) setStatus("本地模型不可用，请检查下载连接或设备内存。上方规则提示仍可使用。");
    } finally {
      window.clearTimeout(timeout);
      worker?.terminate();
      if (!signal.aborted) setRunning(false);
    }
  };
  return <details className="local-agent">
    <summary>本地模型追问 <span>可选</span></summary>
    <p>Qwen 会根据当前证据选择检查工具和追问方向。首次从 Hugging Face 下载约 520 MB 模型，另需约 22 MB 运行文件。建议在电脑和 Wi-Fi 下使用。简历内容留在浏览器。</p>
    <div className="vote-setting">
      <label>
        <input type="checkbox" checked={voting} disabled={running} onChange={e=>changeMode(e.target.checked ? "vote" : "single")}/>
        多顺序投票
      </label>
      <p>轮换追问选项的顺序，二选一投 2 票，三选一最多投 6 票。过半后仍会核对已发现的缺口，未过半时由你决定。</p>
      {voting && <div className="vote-adaptive">
        <label>
          <input type="checkbox" checked={adaptive} disabled={running} onChange={e=>changeMode(e.target.checked ? "adaptive" : "vote")}/>
          自适应提前停止
        </label>
        <p>三选一时，某项已得 4 票或剩余票全投给同一项也凑不够 4 票，就提前结束。二选一仍投满 2 票。</p>
      </div>}
    </div>
    <div className="coach-actions">
      {running ? <Button type="button" variant="outline" onClick={cancel}>取消运行</Button> :
        <Button type="button" variant="outline" onClick={run}>{status ? "重新运行" : "加载并运行本地模型"}</Button>}
    </div>
    <div role="status" aria-live="polite">{status}</div>
    {vote && totals && <div className="vote-summary">
      <strong>共 {vote.ballots.length} 票 · {vote.winner ? "已过半" : "未过半"}</strong>
      {vote.stop && <p className="vote-stop">
        {vote.stop==="complete" ? "已投满 "+maxVotes+" 票，本轮未节省推理。" :
          (vote.stop==="majority" ? "已有选项达到 4 票" : "已无选项能达到 4 票")+
          "，提前停止，节省 "+(maxVotes-vote.ballots.length)+" 次推理。"}
      </p>}
      <dl>{Array.from(totals,([action,count])=>
        <div key={action}><dt>{actions[action]}</dt><dd>{count} 票</dd></div>
      )}</dl>
      {result && result.action!=="review" && vote.winner && vote.winner!==result.action &&
        <p>根据检查发现的缺口，改为{actions[result.action]}。</p>}
    </div>}
    {result?.action==="review" && <div className="vote-review" role="group" aria-label="手动选择追问">
      <p>选择想看的问题，或跳过本轮。选择不会改动简历。</p>
      <div className="coach-actions">
        {result.options.filter(o=>o.action!=="skip").map(({action})=>
          <Button key={action} type="button" variant="outline" aria-pressed={selected===action}
            onClick={()=>{setSelected(action);setStatus("已手动选择 · "+actions[action]);}}>
            {actions[action]}
          </Button>
        )}
        <Button type="button" variant="outline" aria-pressed={selected==="skip"}
          onClick={()=>{setSelected("skip");setStatus("已跳过本轮，简历未修改。");}}>跳过本轮</Button>
      </div>
    </div>}
    {question && <strong>{question}</strong>}
  </details>;
}
