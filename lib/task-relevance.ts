import { taskClause, type JobRequirement } from "./job-match.ts";

// Ignore generic actions and hiring language. Keep task objects and technical phrases.
const generic = /熟练掌握|熟练使用|能够独立|独立完成|工作经验|项目经验|相关经验|实际经验|开发经验|具备|熟悉|熟练|精通|掌握|了解|有过|经验|实习生|岗位|技能|要求|优先|至少|以上|前端|后端|相关|技术栈|技术|能力|基于|使用|利用|通过|负责|参与|进行|完成|开发|实现|编写|维护|配置|构建|搭建|部署|设计|接入|优化|支持|管理|训练|应用|项目|功能|工作|业务|系统|方面|以及|需要|可以|能够|(?:\d+年)|\b(?:using|with|use|and|or|build|develop|experience|in|the|required|proficient|for|to)\b/giu;

function clues(text:string) {
  const result = new Set<string>();
  const plain = text.normalize("NFKC").toLowerCase()
    .replace(/服务端渲染/g," ssr ").replace(/客户端渲染/g," csr ")
    .replace(generic," ");
  for (const [word] of plain.matchAll(/[a-z][a-z0-9+#-]*|\p{Script=Han}+/gu)) {
    if (/^[a-z]/.test(word)) result.add(word);
    else for (let i=1;i<word.length;i++) result.add(word.slice(i-1,i+1));
  }
  return result;
}

export function taskTerms(item:JobRequirement) {
  return clues(taskClause(item));
}

export function taskCoverage(task:Set<string>, text:string) {
  if (!task.size) return 1;
  const found = new Set<string>();
  for (const part of text.split(/[，,。；;！!\n]|但是|不过|但|然而/gu)) {
    if (/从未|没有|未做|未用|未参与|未实现|不涉及|不负责|计划|准备|打算|(?<!机器|深度|强化)学习|由同事|他人负责/.test(part)) continue;
    for(const term of clues(part)) if(task.has(term)) found.add(term);
  }
  return found.size / task.size;
}

export const reviewCoverage = 0.1;
export const minimumCoverage = 0.3;

export function coversTask(task:Set<string>,text:string) {
  return taskCoverage(task,text)>=minimumCoverage;
}
