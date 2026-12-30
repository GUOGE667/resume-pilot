# ResumePilot · 本地模型选型实验

[打开对比看板](https://resumepilot-ai-career.guolinghao6.chatgpt.site/eval/models) · [逐题预设](../lib/decision-cases.ts) · [运行记录](../evals/model-comparison.json) · [倒序记录](../evals/order-probe.json)

**暂时保留编辑器原有的 Qwen。** SmolLM2 在这台电脑上更快、占用更低，但原始顺序的 32 次多选中全部选择第一项。交换最终选项的顺序后，两款模型按最终动作计分的排名互换。现有小样本不足以支持更换默认模型。

## 同一组中文案例

沿用[决策实验](DECISIONS.md)的 16 个虚构案例和单一预设动作。4 例由规则直接处理，两款模型均未收到这些请求。下面对另外 12 例分别计分，重复测量不会增加样本量。每轮固定选首项的对照不使用任何模型，工具和规则仍照常执行。

| 决策方式 | 初选符合预设 | 规则核对后符合预设 | 每轮真实推理次数 | 每轮工具检查次数 |
| --- | ---: | ---: | ---: | ---: |
| [Qwen2.5-0.5B](../evals/agent-results.json) | 9/12 | 12/12 | 32 | 22 |
| [SmolLM2-135M](../evals/smol-results.json) | 6/12 | 9/12 | 32 | 22 |
| 固定首项 | 6/12 | 9/12 | 0 | 22 |

原顺序下两款模型最终动作不同的三题都是弱证据场景。[只有复盘](https://resumepilot-ai-career.guolinghao6.chatgpt.site/eval/models?case=review-only)、[仍在学习](https://resumepilot-ai-career.guolinghao6.chatgpt.site/eval/models?case=learning)和[没有证据](https://resumepilot-ai-career.guolinghao6.chatgpt.site/eval/models?case=missing)的预设是停止追问。Qwen 选择停止，SmolLM2 选择核实个人行动。现实中可以有其他合理做法。

[SQL 耗时](https://resumepilot-ai-career.guolinghao6.chatgpt.site/eval/models?case=sql-verify)中，两款模型都收到了核对测量方式和比较基准的工具摘要，单次模式下都选择追问验证方式。详见[修复前后](DECISIONS.md#sql-案例的修复前后)。

## 选项顺序实验

看到 SmolLM2 总选首项后，增加一次探索性干预。每个模型沿用自己的原始工具选择和观测，仅将最后一轮的候选项反转。再次运行真实模型，将索引映射回原来的动作再执行规则。每个模型多做 12 次推理，单独记录，未混入耗时统计。只比较原顺序与倒序，尚未遍历全部排列。

| 模型 | 原流程所有多选中选首项 | 倒序后追问初选发生变化 | 倒序后初选符合 | 倒序后规则核对符合 |
| --- | ---: | ---: | ---: | ---: |
| Qwen2.5 | 21/32 | 9/12 | 2/12 | 8/12 |
| SmolLM2 | 32/32 | 12/12 | 4/12 | 11/12 |

两款模型都表现出顺序敏感性。Qwen 的 12/12 仅成立于原顺序、已有工具和既定规则。SmolLM2 在倒序下仍然 12 次选首项，这次碰巧有更多题的预设与首项相近。后续可预先登记多种排列，报告平均分和最差分，引入独立标注的新样本。

后续[多顺序投票实验](VOTING.md)固定工具历史，遍历最终菜单的全部排列。评价时将自动处理和人工确认分开统计。

## 本机资源与延迟

| 模型 | 整题中位数 | 单次推理中位数 | 加载中位数 | 进程峰值 | 权重文件 |
| --- | ---: | ---: | ---: | ---: | ---: |
| Qwen2.5 | 0.50 秒 | 0.17 秒 | 1.28 秒 | 2103 MiB | 488 MiB |
| SmolLM2 | 0.28 秒 | 0.09 秒 | 0.34 秒 | 760 MiB | 131 MiB |

- Windows x64，Intel Core i9-14900HX，Node v24.18.0，Transformers.js 3.7.2。两者均使用 CPU、q8 权重、4 个算子内线程、相同中文指令与单字母受限贪心解码。各自使用原生分词器与对话模板，输入 token 数和工具观测可能不同。根据 [SmolLM2 模型卡](https://huggingface.co/HuggingFaceTB/SmolLM2-135M-Instruct#limitations)，该模型主要面向英语。实验只反映当前中文任务。
- 按 Qwen、SmolLM2、SmolLM2、Qwen 顺序串行启动四个独立进程。父进程先核对权重摘要。每个子进程单独加载分词器和模型，先运行一个预热请求。文件可能已在系统缓存中。加载时间不含下载、模块导入和预热。
- 每个模型的整题中位数基于 24 次调用流程，包含匹配、检索、工具、推理和规则。单次推理中位数来自 64 次真正的多选，含分词和受限解码。唯一选项不会调用模型。[进程峰值](https://nodejs.org/api/process.html#processresourceusage)取两个子进程各自在推理结束时报告的最大驻留集高水位中的较大值，包含运行库、加载暂存和模型。浏览器和手机的表现可能不同。
- 两轮的每一条选择、工具反馈和最终动作必须一致，计时值允许不同。结果受负载、运行库和设备影响，没有进行显著性检验。新版与旧版测试时的机器负载和缓存状态没有统一控制，耗时差异无法归因于分句修复。

## 复现

以下命令在已安装依赖的仓库根目录运行。前两条从 [Qwen 固定版本](https://huggingface.co/onnx-community/Qwen2.5-0.5B-Instruct/tree/22942cb7d7ba4cc81bb4673549ca4d4614469b5e) 和 [SmolLM2 固定版本](https://huggingface.co/HuggingFaceTB/SmolLM2-135M-Instruct/tree/12fd25f77366fa6b3b4b768ec3050bf629380bac) 获取文件。已有本地权重时跳过。模型文件保存在 Git 忽略的 outputs 目录。

```sh
node evals/setup-agent.mjs qwen
node evals/setup-agent.mjs smol
npm run eval:models
npm run eval:order
```

[测量脚本](../evals/compare-models.mjs)默认用本机模型复现并核对轨迹，只打印本次耗时和资源数据。[倒序脚本](../evals/order-probe.mjs)独立核对倒序选择。需要刷新记录时，先核对 Qwen 参考轨迹，分别给后两个命令添加 `-- --write`，复查数据与文档后运行 `npm test`。常规测试只重放保存的索引，不需要权重。

浏览器内「校验两组轨迹」重跑原顺序的 32 条控制器轨迹，并检查固定首项对照。倒序结果和耗时取自本机实验记录，可随原始数据一起导出。看板不会读取用户简历或触发模型下载。
