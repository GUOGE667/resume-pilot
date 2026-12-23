import type { Action } from "./local-agent.ts";
import type { JobRequirement } from "./job-match.ts";

export type Scenario = {
  id: string;
  title: string;
  jd: string;
  section: string;
  excerpt: string;
  history?: string;
  review?: string;
  level: JobRequirement["level"];
  expected: Action;
  reason: string;
  direct?: boolean;
};

// Synthetic rubric. Only jd, section, excerpt, history and review go into the pipeline.
export const scenarios: Scenario[] = [
  {
    id:"react-result",title:"缺少验收",jd:"熟悉 React",section:"项目经历 1",
    excerpt:"使用 React 开发选课界面并实现筛选功能。",level:"practice",
    expected:"result",reason:"筛选功能和技术已写明，仍需说明如何确认筛选正确。",
  },
  {
    id:"redis-method",title:"缺少方法",jd:"熟悉 Redis",section:"项目经历 1",
    excerpt:"开发 Redis 缓存模块使接口耗时降低 20%。",level:"practice",
    expected:"method",reason:"有改动和结果，优先追问采用了什么缓存策略。",
  },
  {
    id:"docker-action",title:"个人分工",jd:"熟悉 Docker",section:"项目经历 1",
    excerpt:"参与 Docker 容器迁移项目并发布了 3 个版本。",level:"practice",
    expected:"action",reason:"仅说明参与项目和发布规模，需要核实自己具体做了什么。",
  },
  {
    id:"sql-verify",title:"核实指标",jd:"熟悉 SQL",section:"实习经历 1",
    excerpt:"我用 SQL 编写聚合查询，将日报处理时间缩短至 10 分钟。",level:"practice",
    expected:"result",reason:"已有耗时数据，本题优先核实测量方式和比较基准。",
  },
  {
    id:"vue-result",title:"缺少验证",jd:"熟悉 Vue",section:"项目经历 2",
    excerpt:"基于 Vue 实现课程搜索和分页。",level:"practice",
    expected:"result",reason:"技术与操作明确，还缺少搜索正确性或验收说明。",
  },
  {
    id:"rag-method",title:"缺少方案",jd:"熟悉 RAG",section:"项目经历 1",
    excerpt:"搭建 RAG 问答模块并完成课程验收。",level:"practice",
    expected:"method",reason:"项目已验收，优先追问检索方案和取舍。",
  },
  {
    id:"history",title:"旧版实践",jd:"熟悉 Python",section:"专业技能",
    excerpt:"Python、Git",history:"使用 Python 开发课程排班脚本。",level:"mention",
    expected:"result",reason:"先核对旧版经历，再追问如何检查排班结果。",
  },
  {
    id:"review-only",title:"只有复盘",jd:"熟悉 FastAPI",section:"个人简介",
    excerpt:"课程助教，负责答疑。",review:"可以补充 FastAPI 项目的接口验收指标。",level:"missing",
    expected:"skip",reason:"复盘只给了建议，缺少相应实践原文，本题选择停止。",
  },
  {
    id:"typescript",title:"技能清单",jd:"熟悉 TypeScript",section:"专业技能",
    excerpt:"TypeScript、Git",level:"mention",
    expected:"action",reason:"清单只提到技术，先核实是否亲自完成过具体操作。",
  },
  {
    id:"learning",title:"仍在学习",jd:"熟悉 RAG",section:"个人简介",
    excerpt:"正在学习 RAG 问答技术。",level:"learning",
    expected:"skip",reason:"学习计划不能作为已完成的项目，本题选择停止。",
  },
  {
    id:"missing",title:"没有证据",jd:"熟悉 Docker",section:"项目经历 2",
    excerpt:"维护课程文档和入门指南。",level:"missing",
    expected:"skip",reason:"原文没有容器相关记录，本题选择停止。",
  },
  {
    id:"history-task",title:"跨版本匹配",jd:"使用 React 接入视频通话",section:"项目经历 1",
    excerpt:"使用 React 开发课程列表。",history:"使用 React 接入视频通话并实现静音控制。",level:"practice",
    expected:"result",reason:"只有旧版涉及视频通话，先核对来源，再核实通话验收方式。",
  },
  {
    id:"negative",title:"明确否定",jd:"熟悉 Python",section:"个人简介",
    excerpt:"暂无 Python 实践经验。",level:"negative",direct:true,
    expected:"skip",reason:"本人明确说明没有实践，停止追问。",
  },
  {
    id:"conflict",title:"描述矛盾",jd:"熟悉 Redis",section:"个人简介",
    excerpt:"没有 Redis 经验。使用 Redis 开发了缓存模块。",level:"conflict",direct:true,
    expected:"verify",reason:"否定与实践描述同时出现，先请本人核对原文。",
  },
  {
    id:"wrong-task",title:"任务不符",jd:"使用 React 接入视频通话",section:"项目经历 1",
    excerpt:"使用 React 开发选课界面并实现筛选功能。",level:"practice",direct:true,
    expected:"skip",reason:"同样使用 React，选课筛选不能证明做过视频通话。",
  },
  {
    id:"no-evidence",title:"建议无依据",jd:"使用 SQL 编写留存分析报表",section:"个人简介",
    excerpt:"在课程小组整理文档。",review:"建议展示 SQL 留存分析报表的验收结果。",level:"missing",direct:true,
    expected:"skip",reason:"只有复盘提到报表，没有能支持该岗位任务的经历。",
  },
];
