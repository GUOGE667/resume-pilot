import assert from "node:assert/strict";

export function summarize(rows) {
  const answerable = rows.filter(r=>r.relevant.length);
  const absent = rows.filter(r=>!r.relevant.length);
  const top = k => r => r.ranked.slice(0,k).filter(id=>r.relevant.includes(id)).length;
  const mean = fn => answerable.length
    ? answerable.reduce((sum,row)=>sum+fn(row),0) / answerable.length : null;
  for (const {ranked,relevant} of rows) {
    assert.ok(ranked.length<=3);
    assert.equal(new Set(ranked).size,ranked.length,"duplicate retrieval");
    assert.equal(new Set(relevant).size,relevant.length,"duplicate annotation");
  }
  return {
    n: answerable.length,
    first: answerable.filter(top(1)).length,
    hit1: mean(top(1)),
    recall3: mean(row=>top(3)(row)/row.relevant.length),
    mrr3: mean(row=>{
      const i = row.ranked.findIndex(id=>row.relevant.includes(id));
      return i<0 ? 0 : 1/(i+1);
    }),
    absent: absent.length,
    falseReturns: absent.filter(row=>row.ranked.length).length,
  };
}
