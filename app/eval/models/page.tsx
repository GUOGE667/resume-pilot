import type { Metadata } from "next";
import ModelDashboard from "./model-dashboard";
import "../dashboard.css";
import "./models.css";

export const metadata: Metadata = {
  title:"本地模型对比 · ResumePilot",
  description:"在相同的虚构简历案例上，对比两款本地模型的初选、规则修正、执行耗时与进程内存峰值。",
};

export default function ModelPage() {
  return <ModelDashboard/>;
}
