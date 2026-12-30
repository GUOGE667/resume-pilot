import assert from "node:assert/strict";
import test from "node:test";
import { analyzeJobRequirements } from "../lib/job-match.ts";

const sqlMatch = (excerpt,section="实习经历 1") => analyzeJobRequirements("熟悉 SQL",[{section,excerpt}])[0];

test("实践与相邻量化结果分开保存，连续引文保留原始空格、数字和单位",()=>{
  const action = "我用 SQL 编写聚合查询";
  for (const [separator,clause] of [
    ["，","将日报处理时间缩短至 10 分钟"],
    [",  ","查询延迟从 800 ms 降至 92.5 ms"],
    ["，","查询效率提升 23.7％"],
    ["，","内存使用量降低 25%"],
    [", ","reducing runtime by 30%."],
  ]) {
    const quote = action+separator+clause;
    const hit = sqlMatch("整理文档。"+quote+"；后续工作由同事接手。");
    assert.equal(hit.level,"practice");
    assert.equal(hit.evidence.excerpt,action);
    assert.deepEqual(hit.evidence.metric,{quote,clause});
  }
});

test("结果不能来自其他句子、另一项工作、别人的贡献或未实现的目标",()=>{
  const action = "我用 SQL 编写聚合查询";
  for (const suffix of [
    "。将耗时缩短至 10 分钟", "；耗时降到 10 秒", "\n耗时减少 20%", "，但耗时减少 20%",
    "，输出日报，耗时降低 10%", "，用 Python 将耗时缩短至 5 分钟", "，另一个项目处理时间缩短 25%",
    "，同事将处理时间缩短至 10 分钟", "，由团队将耗时降低 10%", "，导师将耗时降至 200 ms",
    "，耗时未缩短至 10 分钟", "，并非提高了 20%", "，预计降低 15%", "，拟把耗时缩短至 3 分钟",
    "，速度提升 25%？", ", reducing runtime by 30%?", "，预估耗时降低 15%", "，如果速度提升 10%",
    "，计划将耗时降低 20%", "，可能使速度提升 20%", ", with a target of reducing time by 30%",
    "，参与 5 人项目提高质量", "，测试 20 次后效率有所提升", "，版本号为 2.3.1", "，运行了 3 次",
  ]) {
    const hit = sqlMatch(action+suffix);
    assert.equal(hit.level,"practice",suffix);
    assert.equal(hit.evidence.excerpt,action,suffix);
    assert.equal(hit.evidence.metric,undefined,suffix);
  }
});

test("出现数字不能把提及、学习、否定、冲突或技能清单升级为实践",()=>{
  for (const [action,level,section] of [
    ["SQL","mention"],["正在学习用 SQL 编写报表","learning"],["未使用 SQL","negative"],
    ["用 SQL 编写报表","mention","专业技能"],["没有 SQL 经验。使用 SQL 编写报表","conflict"],
  ]) {
    const hit = sqlMatch(action+"，耗时减少 12%。",section);
    assert.equal(hit.level,level,action);
    assert.equal(hit.evidence.metric,undefined,action);
  }
});

test("JD 要求随输入变化，并引用实际简历原文", () => {
  const sections = [
    { section: "项目经历", excerpt: "使用 React 完成后台页面。" },
    { section: "专业技能", excerpt: "TypeScript, Git" },
  ];
  const first = analyzeJobRequirements("熟悉 React 和 TypeScript，具备产品意识。", sections);
  assert.deepEqual(first.map((item) => item.label), ["React", "TypeScript", "产品意识"]);
  assert.equal(first[0].evidence?.section, "项目经历");
  assert.match(first[0].evidence?.excerpt ?? "", /React/);
  assert.equal(first[2].evidence, null);

  const changed = analyzeJobRequirements("需要 Python 和 Docker。", sections);
  assert.deepEqual(changed.map((item) => item.label), ["Python", "Docker"]);
  assert.ok(changed.every((item) => item.evidence === null));
});

test("空 JD 和否定要求不产生匹配结论", () => {
  const sections = [{ section: "技能", excerpt: "React、Vue、JavaScript" }];
  assert.deepEqual(analyzeJobRequirements("", sections), []);
  const result = analyzeJobRequirements("无需 React，要求 Vue。", sections);
  assert.deepEqual(result.map((item) => item.label), ["Vue"]);
  assert.equal(result[0].evidence?.section, "技能");
});

test("Java 不会误匹配 JavaScript", () => {
  const result = analyzeJobRequirements("需要 Java。", [{ section: "技能", excerpt: "JavaScript" }]);
  assert.equal(result[0].label, "Java");
  assert.equal(result[0].evidence, null);
});

test("按 JD 出现顺序展示要求", () => {
  const result = analyzeJobRequirements("需要 Docker、Python 和 Git。", []);
  assert.deepEqual(result.map((item) => item.label), ["Docker", "Python", "Git"]);
});

test("前置、后置和并列否定都不会变成岗位要求", () => {
  const cases = [
    ["React 不要求，熟悉 Vue 即可。", ["Vue"]],
    ["不要求 React 和 Vue；要求 TypeScript。", ["TypeScript"]],
    ["React、Vue 均非必需；需要 Python。", ["Python"]],
    ["熟悉 React，Redis 非必需。", ["React"]],
    ["无须掌握 Docker，不过 Git 是必需的。", ["Git"]],
  ];
  for (const [jd, expected] of cases) {
    assert.deepEqual(analyzeJobRequirements(jd, []).map((item) => item.label), expected, jd);
  }
});

test("首次提及被否定后，保留后续明确的正向要求及其原句", () => {
  const jd = "无需 React，但熟悉 React 优先；不需要 Python，不过 Python 项目经验加分。";
  const result = analyzeJobRequirements(jd, [{ section: "项目经历", excerpt: "使用 React 开发看板，使用 Python 整理数据。" }]);
  assert.deepEqual(result.map((item) => item.label), ["React", "Python"]);
  assert.match(result[0].jdExcerpt, /熟悉 React 优先/);
  assert.match(result[1].jdExcerpt, /Python 项目经验加分/);
  assert.ok(result.every((item) => item.evidence?.section === "项目经历"));
});

test("常见后端与 Agent 技术别名能识别，且不能借用别的技能作证据", () => {
  const jd = "熟悉 SpringBoot、Postgres、Redis 和 Model Context Protocol。";
  const sections = [{ section: "技能", excerpt: "Spring Boot、SQL、Redis、MCP" }];
  const result = analyzeJobRequirements(jd, sections);
  assert.deepEqual(result.map((item) => item.label), ["Spring Boot", "PostgreSQL", "Redis", "MCP"]);
  assert.equal(result[0].evidence?.section, "技能");
  assert.equal(result[1].evidence, null);
  assert.equal(result[2].evidence?.section, "技能");
  assert.equal(result[3].evidence?.section, "技能");
});

test("别名必须是完整词，避免技术名称子串误匹配", () => {
  const result = analyzeJobRequirements("需要 PostgreSQL 和 Java。", [{ section: "技能", excerpt: "SQL、JavaScript" }]);
  assert.deepEqual(result.map((item) => item.label), ["PostgreSQL", "Java"]);
  assert.ok(result.every((item) => item.evidence === null));
  assert.deepEqual(analyzeJobRequirements("熟悉 Next.js 与 Vue.js。", []).map((item) => item.label), ["Next.js", "Vue"]);
});
