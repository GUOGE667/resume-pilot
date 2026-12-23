import type { Metadata } from "next";
import AgentDashboard from "./agent-dashboard";
import "../dashboard.css";
import "./agent.css";

export const metadata: Metadata = {
  title: "Agent 决策评测 · ResumePilot",
  description: "对照本地 Qwen 的初选、规则修正和最终追问，逐步回放虚构简历的工具调用与停止条件。",
};

export default function AgentEvaluationPage() {
  return <AgentDashboard/>;
}
