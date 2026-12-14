export type ResumeEvidence = {
  section: string;
  excerpt: string;
  contextOnly?: boolean;
};

export const evidenceLabels = {
  practice: "有实践描述", learning: "学习或计划", mention: "仅提及",
  negative: "明确否定", missing: "未找到", conflict: "描述有冲突",
};
export type JobRequirement = {
  level: keyof typeof evidenceLabels;
  contrary?: ResumeEvidence;
  label: string;
  jdExcerpt: string;
  evidence: ResumeEvidence | null;
};

type RequirementDefinition = {
  label: string;
  aliases: string[];
};

const REQUIREMENTS: RequirementDefinition[] = [
  { label: "React", aliases: ["React"] },
  { label: "TypeScript", aliases: ["TypeScript", "TS"] },
  { label: "JavaScript", aliases: ["JavaScript", "JS"] },
  { label: "Next.js", aliases: ["Next.js", "NextJS"] },
  { label: "Vue", aliases: ["Vue.js", "Vue"] },
  { label: "Node.js", aliases: ["Node.js", "NodeJS"] },
  { label: "Python", aliases: ["Python"] },
  { label: "Java", aliases: ["Java"] },
  { label: "SQL", aliases: ["SQL"] },
  { label: "Git", aliases: ["Git"] },
  { label: "Docker", aliases: ["Docker"] },
  { label: "Linux", aliases: ["Linux"] },
  { label: "AWS", aliases: ["AWS"] },
  { label: "FastAPI", aliases: ["FastAPI"] },
  { label: "Spring Boot", aliases: ["Spring Boot", "SpringBoot"] },
  { label: "PostgreSQL", aliases: ["PostgreSQL", "Postgres"] },
  { label: "MySQL", aliases: ["MySQL"] },
  { label: "Redis", aliases: ["Redis"] },
  { label: "Kubernetes", aliases: ["Kubernetes", "K8s"] },
  { label: "PyTorch", aliases: ["PyTorch"] },
  { label: "LangChain", aliases: ["LangChain"] },
  { label: "MCP", aliases: ["MCP", "Model Context Protocol"] },
  { label: "OpenAI API", aliases: ["OpenAI API"] },
  { label: "RAG", aliases: ["RAG", "检索增强生成"] },
  { label: "Agent", aliases: ["Agent", "智能体"] },
  { label: "机器学习", aliases: ["机器学习"] },
  { label: "数据分析", aliases: ["数据分析"] },
  { label: "产品意识", aliases: ["产品意识"] },
  { label: "团队协作", aliases: ["团队协作", "团队合作", "协作"] },
  { label: "沟通能力", aliases: ["沟通能力", "沟通"] },
  { label: "用户研究", aliases: ["用户研究", "用户调研"] },
  { label: "性能优化", aliases: ["性能优化"] },
  { label: "自动化测试", aliases: ["自动化测试", "单元测试", "端到端测试"] },
  { label: "英语", aliases: ["英语", "English"] },
];

const NEGATION = "(?:无需|无须|不要求|不需要|非必需|非必须|不必|没有必要|不用|不强制要求|没有硬性要求)";
const PREFIX_NEGATION = new RegExp(`${NEGATION}.{0,36}$`, "u");
const SUFFIX_NEGATION = new RegExp(`^\\s*(?:[（(]\\s*)?(?:经验|技能|背景)?\\s*(?:均|都)?\\s*${NEGATION}`, "u");
const GROUPED_SUFFIX_NEGATION = new RegExp(`^(?:\\s*(?:[、/]|和|与|及|或)\\s*[\\p{L}\\p{N}.+#-]+){1,4}\\s*(?:均|都)?\\s*${NEGATION}`, "u");
const CLAUSE_BREAK = /[。！？!?；;，,\n\r]|(?:但是|但|不过|然而|却|\bbut\b)/giu;

function mentionPattern(alias: string): RegExp {
  const escaped = alias.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const startsLatin = /^[A-Za-z]/.test(alias);
  const endsLatin = /[A-Za-z0-9]$/.test(alias);
  // Short abbreviations such as JS/TS must not match a filename or Next.js.
  const preceding = startsLatin ? alias.length <= 3 ? "(?<![A-Za-z0-9.])" : "(?<![A-Za-z0-9])" : "";
  return new RegExp(`${preceding}${escaped}${endsLatin ? "(?![A-Za-z0-9])" : ""}`, "gi");
}

function allMentions(text: string, aliases: string[]): Array<{ index: number; length: number }> {
  const found: Array<{ index: number; length: number }> = [];
  for (const alias of aliases) {
    for (const match of text.matchAll(mentionPattern(alias))) {
      found.push({ index: match.index, length: match[0].length });
    }
  }
  // Longer aliases win when, for example, both "Vue" and "Vue.js" start at one position.
  return found.sort((a, b) => a.index - b.index || b.length - a.length)
    .filter((item, index, items) => index === 0 || item.index !== items[index - 1].index);
}

const DENIAL = /(?:从未|没有|未曾|尚未|暂未|没|未|暂无|无|缺少|缺乏|不具备|不熟悉|不会|不懂|不涉及|不使用|不负责|never|without|\bno\b|haven't|not used)[^，,。；;]{0,18}$/i;
const ASPIRATION = /计划|拟用|准备|打算|希望|有意|将来|想学|将使用|学习|在学|自学|选修|修读|入门|教程|阅读|了解|learning|studying|plan to/i;
const ACTION = /编写|搭建|开发|部署|封装|上线|落地|修复|实现|交付|接入|构建|重构|测试了|训练|复现|清洗|处理|整理|分析了|维护|调优|优化了|优化\s+[A-Za-z]|压缩|迁移|重写|合并|管理|完成|统计|计算|转换|验证|集成|配置|设计|开展|改造|拆分|built|deployed|implemented|developed|trained|created|maintained/i;
const priority = { practice: 4, negative: 3, learning: 2, mention: 1 };

// Classify each occurrence within its clause. Exclude the keyword itself so
// nouns such as “性能优化” don't count as completed actions.
function findEvidence(sections: ResumeEvidence[], aliases: string[]): Pick<JobRequirement, "level" | "evidence" | "contrary"> {
  const hits = new Map<keyof typeof priority, { source: ResumeEvidence; rank: number }>();
  for (const {section, excerpt: text, contextOnly} of sections) {
    if (section === "求职方向") continue;
    const context = contextOnly || /^(?:教育|专业技能|技能)/.test(section);
    const detail = /^(?:项目|实习|工作)/.test(section);
    for (const clause of text.split(CLAUSE_BREAK)) {
      for (const {index, length} of allMentions(clause, aliases)) {
        const left = clause.slice(Math.max(0, index - 36), index);
        const right = clause.slice(index + length, index + length + 36);
        const around = left + " " + right;
        const denied = DENIAL.test(left) || /^\s*(?:方面|相关|经验|项目)?\s*(?:暂无|尚无|没有|未用过|零经验|不熟悉|未使用|无经验|未参与)/.test(right);
        const level = denied ? "negative" : ASPIRATION.test(around) ? "learning" :
          !context && ACTION.test(around) && !/团队其他人|他人负责|同事负责|由同事|其他成员/.test(around) ? "practice" : "mention";
        const rank = priority[level] * 10 + (context ? 0 : detail ? 2 : 1);
        if ((hits.get(level)?.rank ?? -1) < rank) {
          hits.set(level, { rank, source: { section, excerpt: excerpt(clause, index, length) } });
        }
      }
    }
  }
  const strongest = [...hits.entries()].sort((a,b) => b[1].rank - a[1].rank)[0];
  if (!strongest) return {level:"missing", evidence:null};
  const [level, {source}] = strongest;
  const contrary = hits.get("negative")?.source;
  if (level === "practice" && contrary) return {level:"conflict", evidence:source, contrary};
  return {level, evidence:source};
}

// Match one known skill without treating the supplied sentence as a new JD.
export function evidenceForSkill(label: string, section: ResumeEvidence) {
  const definition = REQUIREMENTS.find(entry => entry.label === label);
  return definition ? findEvidence([section], definition.aliases).level : "missing";
}

// Isolate the selected requirement so adjacent skills do not become task clues.
export function taskClause(item: JobRequirement) {
  const skill = REQUIREMENTS.find(x=>x.label===item.label);
  if (!skill) return "";
  const clause = item.jdExcerpt.split(CLAUSE_BREAK)
    .find(part=>allMentions(part,skill.aliases).some(hit=>!isNegated(part,hit)));
  if (!clause) return "";
  let task = clause;
  for (const {aliases} of REQUIREMENTS) {
    for (const alias of aliases) task = task.replace(mentionPattern(alias)," ");
  }
  return task;
}

function isNegated(text: string, mention: { index: number; length: number }): boolean {
  let start = 0;
  let end = text.length;
  for (const boundary of text.matchAll(CLAUSE_BREAK)) {
    if (boundary.index + boundary[0].length <= mention.index) start = boundary.index + boundary[0].length;
    else if (boundary.index >= mention.index + mention.length) {
      end = boundary.index;
      break;
    }
  }
  const before = text.slice(start, mention.index);
  const after = text.slice(mention.index + mention.length, end);
  return PREFIX_NEGATION.test(before) || SUFFIX_NEGATION.test(after) || GROUPED_SUFFIX_NEGATION.test(after);
}

function excerpt(text: string, index: number, length: number): string {
  const start = Math.max(0, index - 22);
  const end = Math.min(text.length, index + length + 28);
  return `${start ? "…" : ""}${text.slice(start, end).replace(/\s+/g, " ").trim()}${end < text.length ? "…" : ""}`;
}

export function analyzeJobRequirements(
  jobDescription: string,
  resumeSections: ResumeEvidence[],
): JobRequirement[] {
  if (!jobDescription.trim()) return [];

  const identified = REQUIREMENTS.flatMap(({ label, aliases }) => {
    const mention = allMentions(jobDescription, aliases).find((item) => !isNegated(jobDescription, item));
    if (!mention) return [];

    return [{ index: mention.index, label, jdExcerpt: excerpt(jobDescription, mention.index, mention.length), ...findEvidence(resumeSections, aliases) }];
  });

  return identified
    .sort((a, b) => a.index - b.index)
    .slice(0, 12)
    .map(({ label, jdExcerpt, level, evidence, contrary }) => ({ label, jdExcerpt, level, evidence, contrary }));
}
