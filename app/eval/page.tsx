import type { Metadata } from "next";
import EvaluationDashboard from "./dashboard";
import "./dashboard.css";

export const metadata: Metadata = {
  title:"Agent 检索评测 · ResumePilot",
  description:"对比简历经历检索与证据筛选，逐条检查 50 条虚构岗位查询的命中、漏检和误返回。",
};

export default function EvaluationPage() {
  return <EvaluationDashboard/>;
}
