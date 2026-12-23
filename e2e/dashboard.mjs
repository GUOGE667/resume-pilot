import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
const fromEcho = createRequire(resolve(process.env.ECHOHIRE_DIR || "../echohire-ai-interview","package.json"));
const {chromium,expect} = fromEcho("@playwright/test");
const browser = await chromium.launch({channel:process.env.BROWSER_CHANNEL || "chrome"});
const page = await browser.newPage({viewport:{width:1440,height:1100}});
const base = "http://localhost:5173";
const blocked = [], errors = [];
const button = name=>page.getByRole("button",{name,exact:true});
const panel = page.getByRole("region",{name:"案例对照"});
const chart = page.getByRole("region",{name:"指标对比"});
const skill = page.getByRole("combobox",{name:"按技能筛选"});
const method = page.getByRole("combobox",{name:"逐题方案"});
const overflow = ()=>page.evaluate(()=>document.documentElement.scrollWidth>innerWidth+1);
page.setDefaultTimeout(15000);
try {
  page.on("pageerror",e=>errors.push(e.message));
  page.on("console",msg=>{if(msg.type()==="error") console.log(msg.text().slice(0,180));});
  await page.route("**/*", route=>{
    const url = new URL(route.request().url());
    if (url.origin===base && !url.pathname.startsWith("/api/")) return route.continue();
    blocked.push(url.origin+url.pathname);
    return route.abort();
  });
  await page.addInitScript(()=>{
    Object.defineProperty(navigator,"clipboard",{value:undefined,configurable:true});
    const get = Storage.prototype.getItem;
    window.reads = [];
    Storage.prototype.getItem = function(key) {
      if(key.startsWith("resumepilot")) window.reads.push(key);
      return get.call(this,key);
    };
  });
  await page.goto(base+"/eval");
  await page.locator('[data-ready="true"]').waitFor();
  await expect(page.getByRole("heading",{name:"Agent 检索评测"})).toBeVisible();
  await expect(chart).toContainText("24/40");
  await expect(chart).toContainText("86.25%");
  await expect(chart).toContainText("0/10");
  await expect(page.locator(".ev-cell-row button")).toHaveCount(50);
  await expect(panel).toContainText("E2 · 开发端到端测试");
  await expect(panel).toContainText("仅供核对");
  await page.screenshot({path:"outputs/dashboard.png",fullPage:true});
  await button("React 无答案 正确拒绝").click();
  await expect(panel).toContainText("没有符合该任务的经历");
  await expect(panel).toContainText("运营看板");
  await expect(panel.locator("article").nth(1)).toContainText("正确拒绝");
  await button("检索排序").click();
  await expect(chart).toContainText("96.25%");
  await expect(chart).toContainText("38/40");
  await expect(method).toHaveValue("bm25");
  await button("RAG 改写 漏检").click();
  await expect(panel).toContainText("让读者能从回答回到资料出处");
  await expect(panel.locator("article").last()).toContainText("首位命中");
  await button("复制案例链接").click();
  const shared = await page.getByLabel("选中并复制案例链接").inputValue();
  assert.equal(shared,base+"/eval?case=g2&method=bm25&view=rank#case");
  await page.goto(shared);
  await expect(panel).toContainText("让读者能从回答回到资料出处");
  await expect(method).toHaveValue("bm25");
  await expect(panel.locator("article").last()).toContainText("BGE 离线");
  await button("下一条错例").click();
  await expect(panel).not.toContainText("让读者能从回答回到资料出处");
  await method.selectOption("bge");
  await skill.selectOption("RAG");
  await expect(page.locator(".ev-cell-row button")).toHaveCount(5);
  await expect(page.locator(".ev-shortlist button")).toHaveCount(5);
  await expect(chart).toContainText("有答案 4 题 · 无答案 1 题");
  await expect(panel).toContainText("RAG");
  await button("本机复测").click();
  await expect(page.locator(".ev-status")).toContainText("50 条查询与快照一致",{timeout:30000});
  const download = page.waitForEvent("download");
  await button("导出结果").click();
  const body = JSON.parse(readFileSync(await (await download).path(),"utf8"));
  assert.equal(body.queries.length,5);
  assert(body.queries.every(q=>q.skill==="RAG"));
  assert.equal(body.summary.at(-1).method,"bge");
  await skill.selectOption("");
  await button("证据筛选").click();
  await method.selectOption("direct");
  await button("自动化测试 改写 漏检").click();
  await expect(panel).toContainText("仅供核对");
  assert.deepEqual(await page.evaluate(()=>window.reads),[]);
  await page.goto(base+"/eval?case=r0&method=direct#case");
  await expect(panel).toContainText("使用 React 接入视频通话");
  await expect(method).toHaveValue("direct");
  await expect(panel.locator("article").nth(1)).toContainText("正确拒绝");
  await page.goto(base+"/eval");
  await page.locator('[data-ready="true"]').waitFor();
  await page.evaluate(()=>window.scrollTo({top:0,behavior:"instant"}));
  for (const width of [1024,390,320]) {
    await page.setViewportSize({width,height:850});
    assert(!await overflow(),"dashboard width "+width);
    if(width===390) await page.screenshot({path:"outputs/dashboard-mobile.png",fullPage:true});
  }
  assert.deepEqual(await page.evaluate(()=>window.reads),[]);
  assert.deepEqual(await page.evaluate(()=>Object.keys(localStorage).filter(k=>k.startsWith("resumepilot"))),[]);
  await page.setViewportSize({width:1440,height:1100});
  await page.getByRole("link",{name:"Agent 决策",exact:true}).click();
  await expect(page).toHaveURL(base+"/eval/agent");
  await page.locator('[data-ready="true"]').waitFor();
  await expect(page.getByRole("heading",{name:"Agent 决策评测",exact:true})).toBeVisible();
  const detail = page.getByRole("region",{name:"案例详情"});
  await expect(detail).toBeVisible();
  for (const width of [1440,390,320]) {
    await page.setViewportSize({width,height:width===1440?1100:850});
    assert(!await overflow(),"decision dashboard width "+width);
    if(width===1440) await page.screenshot({path:"outputs/decision.png",fullPage:true});
    if(width===390) await page.screenshot({path:"outputs/decision-mobile.png",fullPage:true});
  }
  await button("回放校验").click();
  await expect(page.getByRole("status")).toContainText("条轨迹与快照一致",{timeout:30000});
  const traceDownload = page.waitForEvent("download");
  await button("导出轨迹").click();
  assert.deepEqual(JSON.parse(readFileSync(await (await traceDownload).path(),"utf8")),
    JSON.parse(readFileSync("evals/agent-results.json","utf8")));
  await button("规则修正").click();
  const cases = page.getByRole("combobox",{name:"选择案例"});
  await cases.selectOption("sql-verify");
  await expect(page).toHaveURL(/case=sql-verify/);
  await expect(detail).toContainText("10 分钟并未参与检查");
  await detail.locator("summary").click();
  await expect(detail.getByText("第 1 轮 · 模型选择")).toBeVisible();
  assert(!await overflow(),"decision candidates width 320");
  await button("规则直达").click();
  await expect(detail).toContainText("未调用模型");
  await button("全部案例").click();
  assert.deepEqual(await page.evaluate(()=>window.reads),[]);
  assert.deepEqual(await page.evaluate(()=>Object.keys(localStorage).filter(k=>k.startsWith("resumepilot"))),[]);
  await page.goto(base+"/eval/agent?case=react-result");
  await page.locator('[data-ready="true"]').waitFor();
  await expect(detail).toContainText("使用 React 开发选课界面并实现筛选功能");
  assert(!await overflow(),"decision deep link width 320");
  assert.deepEqual(await page.evaluate(()=>window.reads),[]);
  assert.deepEqual(await page.evaluate(()=>Object.keys(localStorage).filter(k=>k.startsWith("resumepilot"))),[]);
  await page.setViewportSize({width:1440,height:1100});
  await page.getByRole("link",{name:"多模型对比",exact:true}).click();
  await expect(page).toHaveURL(base+"/eval/models");
  await page.locator('[data-ready="true"]').waitFor();
  await expect(page.getByRole("heading",{name:"本地模型对比",exact:true})).toBeVisible();
  const metrics = page.getByRole("region",{name:"模型指标"});
  for (const label of ["Qwen2.5","SmolLM2","固定首项"]) {
    await expect(metrics).toContainText(label);
  }
  for (const width of [1440,390,320]) {
    await page.setViewportSize({width,height:width===1440?1100:850});
    assert(!await overflow(),"model comparison width "+width);
    if(width===1440) await page.screenshot({path:"outputs/models.png",fullPage:true});
    if(width===390) await page.screenshot({path:"outputs/models-mobile.png",fullPage:true});
  }
  await button("校验两组轨迹").click();
  await expect(page.getByRole("status")).toContainText("32 条轨迹一致",{timeout:30000});
  const comparisonDownload = page.waitForEvent("download");
  await button("导出对比").click();
  const snapshot = file=>JSON.parse(readFileSync("evals/"+file+".json","utf8"));
  assert.deepEqual(JSON.parse(readFileSync(await (await comparisonDownload).path(),"utf8")),{
      comparison:snapshot("model-comparison"),qwen:snapshot("agent-results"),smol:snapshot("smol-results"),order:snapshot("order-probe"),
  });
  const compareCase = page.getByRole("combobox",{name:"对比案例"});
  const comparison = page.getByRole("region",{name:"逐题对照"});
  await compareCase.selectOption("react-result");
  await expect(page).toHaveURL(/[?&]case=react-result(?:[&#]|$)/);
  await expect(comparison).toContainText("使用 React 开发选课界面");
    await expect(page.getByRole("region",{name:"选项顺序实验"})).toContainText("初选改变");
    await comparison.locator("article").last().getByText("查看倒序结果").click();
    await expect(comparison.locator("article").last().locator("details").first()).toContainText("追问本人做过的具体工作");
  assert(!await overflow(),"model comparison selection width 320");
  assert.deepEqual(await page.evaluate(()=>window.reads),[]);
  assert.deepEqual(await page.evaluate(()=>Object.keys(localStorage).filter(k=>k.startsWith("resumepilot"))),[]);
  await page.goto(base+"/eval/models?case=negative");
  await page.locator('[data-ready="true"]').waitFor();
  await expect(compareCase).toHaveValue("negative");
  await expect(comparison).toContainText("未调用模型");
  assert(!await overflow(),"model comparison deep link width 320");
  assert.deepEqual(await page.evaluate(()=>window.reads),[]);
  assert.deepEqual(await page.evaluate(()=>Object.keys(localStorage).filter(k=>k.startsWith("resumepilot"))),[]);
  await page.goto(base+"/eval");
  await page.locator('[data-ready="true"]').waitFor();
  await page.getByRole("link",{name:"简历编辑器",exact:true}).click();
  await expect(page).toHaveURL(base+"/");
  await expect(page.locator(".dashboard-entry")).toHaveAttribute("href","/eval");
  await expect(page.locator(".dashboard-entry")).toHaveAttribute("target","_blank");
  for (const width of [320,390,1024,1440]) {
    await page.setViewportSize({width,height:850});
    assert(await page.locator(".topbar").evaluate(el=>el.scrollWidth<=innerWidth+1),"header overflow "+width);
  }
  assert.deepEqual(errors,[]);
  assert.deepEqual(blocked,[]);
  console.log("PASS · retrieval, decision and model comparison dashboards, ranking, filters, deep links, replay, export, responsive layout, no resume reads or remote calls");
} catch (error) {
  console.error((await page.locator("body").innerText()).slice(0,380),errors.slice(0,2));
  throw error;
} finally { await browser.close(); }
