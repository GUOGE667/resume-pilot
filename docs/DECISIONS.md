# ResumePilot · Agent 决策评测

[打开交互看板](https://resumepilot-ai-career.guolinghao6.chatgpt.site/eval/agent) · [案例与预设](../lib/decision-cases.ts) · [推理快照](../evals/agent-results.json) · [复现脚本](../evals/agent.mjs)

本实验检查一件事。给定岗位要求和候选经历，控制器最后选择的动作，是否与案例预设相符？每题只有一个预设动作。它用于回归检查，部分题目存在其他合理追问。

## 结果

这里报告的是原始选项顺序。[后续对照实验](MODELS.md)发现，仅反转最后一轮候选项，Qwen 的最终动作符合数就从 12/12 变为 8/12。

| 比较对象 | 符合预设 | 分母 |
| --- | ---: | --- |
| Qwen 初选 | 9/12 | 进入模型的案例 |
| 同一批案例经规则核对后的动作 | 12/12 | 进入模型的案例 |
| 规则直接处理 | 4/4 | 明确否定、描述冲突、两例任务证据不足 |

在 12 例中，3 例从不符合转为符合，0 例从符合转为不符合。共执行 22 次工具检查、32 次受限推理。模型每次从给定选项中选择一个字母。唯一选项直接采用，不计推理。第二轮选择提前结束会计一次推理，不算工具检查。

样本为人工编写的虚构场景，覆盖已有演示场景和新增边界案例。评分只比较动作标签，未独立评估工具选择是否最优、问题措辞、事实完整性或求职效果。模型初选已经使用了工具观测和受限动作集合。两行差异只反映追加的规则核对，无法说明引入模型相对纯规则的收益。没有独立盲测或真实用户数据。

## SQL 案例的修复前后

原句是「我用 SQL 编写聚合查询，将日报处理时间缩短至 10 分钟。」[旧轨迹](https://github.com/GUOGE667/resume-pilot/blob/d68d25287e2fe7b9cb3420c53a9b585af2217aa7/evals/agent-results.json)只保留了逗号前的实践分句。检查器误判缺少结果，将 Qwen 初选的「个人行动」改为「结果与验证方式」。最终标签符合预设，却遗漏了已经写出的耗时。

[新轨迹](../evals/agent-results.json)把「我用 SQL 编写聚合查询」记为 `evidence`，把「将日报处理时间缩短至 10 分钟」记为 `metricClause`。本地工具读取两段原文，模型得到「已有量化结果，需核对测量方式和比较基准」的摘要。模型初选就指向验证方式，页面追问数字如何测得。

沿用同一组 16 个虚构案例和原预设，Qwen 的单次推理轨迹只有本例变化。12 个模型案例中，初选符合数从 8 增至 9，规则核对后仍为 12。[多顺序投票](VOTING.md)中本例改由用户选择，自动处理数从 7 降至 6。这是对已知问题的回归检查，不能据此推断其他简历上的效果。

## 面试演示

1. [Redis 缺少方法](https://resumepilot-ai-career.guolinghao6.chatgpt.site/eval/agent?case=redis-method)展示工具如何改变追问。模型先检查来源，再检查行动与结果，仍想追问结果。控制器根据方法缺口转向技术选型。
2. [SQL 耗时](https://resumepilot-ai-career.guolinghao6.chatgpt.site/eval/agent?case=sql-verify)可对照「实践分句」「相邻指标」和工具检查摘要，查看模型实际得到什么信息。
3. [跨版本匹配](https://resumepilot-ai-career.guolinghao6.chatgpt.site/eval/agent?case=history-task)和[只有当前版](https://resumepilot-ai-career.guolinghao6.chatgpt.site/eval/agent?case=wrong-task)都要求视频通话。前一例有历史原句，追问时提示先核对来源。后一例只找到选课界面，规则直接停止。
4. [矛盾描述](https://resumepilot-ai-career.guolinghao6.chatgpt.site/eval/agent?case=conflict)要求本人核对原文。复盘建议只能影响关注点，不能充当实践证据。

## 执行和复现

[评测器](../lib/decision-evaluation.ts)将虚构片段交给岗位匹配、经历检索和[产品控制器](../lib/local-agent.ts)。案例编号、预设动作和理由不参与模型选择。模型输入只使用技能、证据分类、固定工具摘要和选项。最多两轮工具选择和一轮追问选择，最后由模板输出问题。快照记录可见动作与观测，省略随设备变化的耗时。

- **快速回放**。点击看板的「回放校验」，或在已安装依赖的仓库运行 `npm test`。回放逐轮校验任务和有序选项，再使用保存的索引执行当前控制器，比较动作、问题和工具轨迹。它可发现代码与快照的差异，无法验证模型是否仍会作出相同选择。
- **重新推理**。首次运行 `node evals/setup-agent.mjs` 从 Hugging Face 下载固定版本的 Qwen2.5-0.5B-Instruct 及分词文件。已有文件可直接运行 `npm run eval:agent`。脚本校验 ONNX 权重的 SHA-256，在 Node 上使用本机 q8 权重、4 个推理线程和贪心单字母解码，对照仓库所存轨迹。模型版本与权重摘要在快照开头。不同运行时的结果可能有差异。
- **更新基准**。先审查不一致的题目和预设依据。确认需要更新时运行 `npm run eval:agent -- --write`，检查版本差异。日常回归不会覆盖原记录。
- **浏览器验收**。按[项目演示说明](PORTFOLIO.md)准备同级 EchoHire 的 Playwright 依赖，启动本地 5173 端口后执行 `npm run test:dashboard`。该测试检查手机布局、跳转、导出、回放和隐私边界。编辑器中的真实 WASM 推理另由 `npm run test:agent-browser` 检查。
