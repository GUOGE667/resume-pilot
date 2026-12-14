"use client";

import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import type { JobRequirement } from "@/lib/job-match";
import type { LibraryResult } from "@/lib/experience-library";
import { runLocalAgent, type AgentStep, type Choose, type ModelTrace } from "@/lib/local-agent";

export function LocalAgent({item,library,onTrace}: {
  item:JobRequirement;library:LibraryResult|null;onTrace:(trace:ModelTrace)=>void;
}) {
  const [status,setStatus] = useState("");
  const [question,setQuestion] = useState("");
  const active = useRef<{start:number;steps:AgentStep[]}>({start:0,steps:[]});
  const publish = (state:ModelTrace["state"]) => onTrace({state,steps:active.current.steps,ms:performance.now()-active.current.start});
  const [running,setRunning] = useState(false);
  const current = useRef<AbortController | null>(null);
  useEffect(()=>()=>{ current.current?.abort(); },[]);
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
    setQuestion("");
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
      const choose: Choose = decision => new Promise((resolve,reject)=>{
        const abort = ()=>reject(new Error("cancelled"));
        signal.addEventListener("abort",abort,{once:true});
        runner.onerror = ()=>reject(new Error("worker"));
        runner.onmessage = ({data})=>{
          if (signal.aborted) return;
          if (data.status === "loading") {
            setStatus(data.percent === 100 ? "正在初始化模型…" : "正在加载模型 · " + data.percent + "%");
          } else if (data.status === "thinking") setStatus("正在本机选择下一步…");
          else {
            signal.removeEventListener("abort",abort);
            if (data.status === "done") resolve(data.index);
            else reject(new Error("inference"));
          }
        };
        runner.postMessage(decision);
      });
      const result = await runLocalAgent(item,choose,signal,steps=>{
        if (signal.aborted) return;
        active.current.steps = steps;
        publish("运行中");
      },library);
      if (!signal.aborted) {
        publish("已完成");
        setQuestion(result.question);
        setStatus("已完成 · Qwen2.5 0.5B");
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
    <div className="coach-actions">
      {running ? <Button variant="outline" onClick={cancel}>取消运行</Button> :
        <Button variant="outline" onClick={run}>{status ? "重新运行" : "加载并运行本地模型"}</Button>}
    </div>
    <div role="status" aria-live="polite">{status}</div>
    {question && <strong>{question}</strong>}
  </details>;
}
