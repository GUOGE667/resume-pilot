export type Query = {
  id: string;
  skill: string;
  group: string;
  jd: string;
  relevant: string[];
  keyword: string[];
  bm25: string[];
  bge: string[];
  direct: string[];
  review: string[];
};

export type Method = "keyword" | "bm25" | "bge" | "direct" | "visible";
export type Outcome = "first" | "later" | "miss" | "falseReturn" | "withheld";

export function ranking(q: Query, method: Method): string[] {
  const ids = method === "visible" ? [...q.direct, ...q.review].slice(0, 3) : q[method];
  if (ids.length > 3 || new Set(ids).size !== ids.length) {
    throw new Error(`评测结果重复或超过三条（${q.id}）`);
  }
  return ids;
}

export function outcome(q: Query, method: Method): Outcome {
  const ids = ranking(q, method);
  if (!q.relevant.length) return ids.length ? "falseReturn" : "withheld";
  const index = ids.findIndex(id => q.relevant.includes(id));
  return index < 0 ? "miss" : index === 0 ? "first" : "later";
}

// Mirror evals/retrieval-metrics.mjs without its Node-only assertion dependency.
export function summarize(rows: Query[], method: Method) {
  let n = 0, first = 0, recall = 0, reciprocalRank = 0;
  let absent = 0, falseReturns = 0;
  for (const q of rows) {
    const ids = ranking(q, method);
    if (!q.relevant.length) {
      absent++;
      if (ids.length) falseReturns++;
      continue;
    }
    const gold = new Set(q.relevant);
    if (gold.size !== q.relevant.length) throw new Error(`参考答案重复（${q.id}）`);
    n++;
    const index = ids.findIndex(id => gold.has(id));
    if (index === 0) first++;
    if (index >= 0) reciprocalRank += 1 / (index + 1);
    recall += ids.filter(id => gold.has(id)).length / gold.size;
  }
  return {
    n, first,
    hit1: n ? first / n : null,
    recall3: n ? recall / n : null,
    mrr3: n ? reciprocalRank / n : null,
    absent, falseReturns,
    falseRate: absent ? falseReturns / absent : null,
  };
}
