import type { Metadata } from "next";
import VoteDashboard from "./vote-dashboard";
import "../dashboard.css";
import "./vote.css";

export const metadata: Metadata = {
  title:"多顺序投票实验 · ResumePilot",
  description:"逐题检查本地模型对不同候选顺序的选择，比较单次决策与过半投票的自动处理量、误选和人工确认。",
};

export default function VotePage() {
  return <VoteDashboard/>;
}
