import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { resolve } from "node:path";

// Use the sibling project's browser dependency. No production requests or mock answers.
const fromEcho = createRequire(resolve(process.env.ECHOHIRE_DIR || "../echohire-ai-interview", "package.json"));
const {chromium, expect} = fromEcho("@playwright/test");
const browser = await chromium.launch({channel:process.env.BROWSER_CHANNEL || "chrome"});
const resume = "http://localhost:5173";
const echo = "http://localhost:5174";
const sites = new Map([["https://echohire-ai-interview.guolinghao6.chatgpt.site", echo],
  ["https://resumepilot-ai-career.guolinghao6.chatgpt.site", resume]]);
const page = await browser.newPage({viewport:{width:1280,height:900}});
page.setDefaultTimeout(14000);
const blocked = [];
const button = name => page.getByRole("button",{name,exact:true});
const box = name => page.getByRole("textbox",{name,exact:true});
const workspace = () => page.evaluate(()=>JSON.parse(localStorage.getItem("resumepilot-versions")));
try {
  await page.route("**/*", async route=>{
    const req = route.request(), url = new URL(req.url());
    if (sites.has(url.origin) && req.isNavigationRequest()) {
      // A redirect without a new fragment keeps the actual handoff payload.
      return route.fulfill({status:302,headers:{location:sites.get(url.origin)+"/"}});
    }
    if (![resume,echo].includes(url.origin) || url.pathname === "/api/optimize") {
      blocked.push(url.origin + url.pathname);
      return route.abort();
    }
    return route.continue();
  });
  await page.goto(resume);
  await page.getByRole("tab",{name:"岗位匹配"}).click();
  await box("职位 JD").fill("前端实习岗位，要求使用 React 开发页面，熟悉 TypeScript 和 Docker。");
  const coach = page.getByRole("region",{name:"逐项补充经历"});
  await expect(coach.getByRole("combobox").first()).toHaveValue("React");
  await expect(page.getByText("1/3 项有实践描述",{exact:true})).toBeVisible();
  const original = await workspace();
  const text = "使用 React 开发筛选表格，编写用例验证空列表。";
  await box("补充原文").fill(text);
  await button("预览修改").click();
  await expect(coach.locator("ins")).toHaveText(text);
  assert.deepEqual(await workspace(),original);
  await button("返回编辑").click();
  await button("预览修改").click();
  await page.evaluate(()=>{ Storage.prototype.setItem = () => { throw new DOMException("quota","QuotaExceededError"); }; });
  await button("确认另存为新版本").click();
  await expect(coach.getByRole("alert")).toBeVisible();
  assert.deepEqual(await workspace(),original);
  await page.reload();
  await page.getByRole("tab",{name:"岗位匹配"}).click();
  await box("补充原文").fill(text);
  await button("预览修改").click();
  await button("确认另存为新版本").click();
  await expect(page.getByRole("tabpanel",{name:"岗位匹配"}).getByText("2/3 项有实践描述",{exact:true})).toBeVisible();
  const saved = await workspace();
  assert.equal(saved.versions.length,2);
  assert.deepEqual(saved.versions[0],original.versions[0]);
  assert(saved.versions[1].draft.projects[0].description.endsWith(text));
  await page.setViewportSize({width:390,height:844});
  await button("关闭提示").click();
  await coach.scrollIntoViewIfNeeded();
  assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),"mobile page overflow");
  await coach.screenshot({path:"outputs/coach.png"});
  await page.setViewportSize({width:1280,height:900});
  await button("前往 EchoHire 练习").click();
  await expect(page.getByText(/已连接 ResumePilot/)).toBeVisible({timeout:20000});
  assert.equal(new URL(page.url()).origin,echo);
  assert.equal((await (await page.request.get(echo+"/api/session")).json()).user,null);
  await button("生成面试").click();
  await expect(page.getByRole("heading",{name:/请结合这段项目经历/})).toBeVisible();
  for (const [i,answer] of [
    "我开发了表格筛选逻辑，通过空结果和重复筛选用例验证交互，完成页面验收。",
    "我比较了两套组件的维护成本并选用接口更简单的方案，验收时回放三类输入。",
    "我先整理不同方案的风险，和团队讨论后确定优先级，按期交付第一个版本。",
    "我复盘发现边界输入覆盖不足，补充了测试用例并在下一轮发布验证。"
  ].entries()) {
    await expect(page.getByText((i+1)+" / 4",{exact:true})).toBeVisible();
    await box("你的回答").fill(answer);
    await button("提交并保存").click();
  }
  await page.getByRole("link",{name:/返回 ResumePilot 优化简历/}).click();
  await expect(page.getByText("EchoHire 面试复盘",{exact:true})).toBeVisible();
  assert.equal(new URL(page.url()).origin,resume);
  assert.deepEqual(await workspace(),saved);
  assert.deepEqual(blocked,[]);
  console.log("PASS · preview, quota failure, new version, mobile, guest interview, return, unchanged originals");
} catch (err) {
  console.error(new URL(page.url()).origin,(await page.locator("body").innerText()).slice(-450));
  throw err;
} finally { await browser.close(); }
