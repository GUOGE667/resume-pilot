import { createRequire } from "node:module";
import { resolve } from "node:path";
import assert from "node:assert/strict";
import { modelId,revision } from "../public/qwen-choice.mjs";
const {chromium,expect} = createRequire(resolve(process.env.ECHOHIRE_DIR || "../echohire-ai-interview","package.json"))("@playwright/test");
import { createServer } from "node:http";
import { createReadStream, statSync } from "node:fs";
const files=["config.json","tokenizer.json","tokenizer_config.json","generation_config.json","onnx/model_quantized.onnx"];
const server=createServer((req,res)=>{
  const file=req.url.slice(1);
  if(!files.includes(file)) {res.writeHead(404);res.end();return;}
  const path=resolve("outputs/qwen",file);
  res.writeHead(200,{"access-control-allow-origin":"*","content-length":statSync(path).size,"content-type":file.endsWith("json")?"application/json":"application/octet-stream"});
  createReadStream(path).pipe(res);
});
const browser = await chromium.launch({channel:process.env.BROWSER_CHANNEL || "chrome"});
const page = await browser.newPage();
const base = "http://localhost:5173";
let load = "cancel";
const requests = [];
const forbidden = [];
page.on("pageerror",error=>console.error(error.message.slice(0,160)));
page.on("console",msg=>{ if(msg.type()==="error")console.log(msg.text().slice(0,150)); });
const modelURL = "https://huggingface.co/" + modelId + "/resolve/" + revision + "/";
try {
  await new Promise(done=>server.listen(0,"127.0.0.1",done));
  const weights="http://127.0.0.1:"+server.address().port+"/";
  await page.context().route("**/*",async route=>{
    const req=route.request();
    const url=new URL(req.url());
    if (req.url().startsWith(weights)) return route.continue();
    if (url.origin===base && !url.pathname.startsWith("/api/")) return route.continue();
    if (req.method()!=="GET" || !req.url().startsWith(modelURL)) {
      forbidden.push(url.origin + url.pathname);
      return route.abort();
    }
    const file=req.url().slice(modelURL.length);
    requests.push(file);
    if (load === "cancel") return route.abort();
    if (load === "fail") return route.fulfill({status:503,headers:{"access-control-allow-origin":"*"}});
    if(!files.includes(file)) return route.abort();
    return route.fulfill({status:302,headers:{location:weights+file,"access-control-allow-origin":"*"}});
  });
  await page.goto(base);
  await page.getByRole("tab",{name:"项目",exact:true}).click();
  const description = page.getByRole("textbox",{name:"项目描述",exact:true});
  await description.fill("使用 TypeScript 开发课程列表组件。");
  await page.locator(".version-panel summary").first().click();
  await page.getByRole("button",{name:"复制当前版本",exact:true}).click();
  await page.getByRole("button",{name:"关闭提示",exact:true}).click();
  await page.getByRole("tab",{name:"项目",exact:true}).click();
  await description.fill("整理操作文档。");
  await page.getByRole("tab",{name:"岗位匹配"}).click();
  const coach=page.getByRole("region",{name:"逐项补充经历"});
  await coach.getByRole("combobox").first().selectOption("TypeScript");
  const panel=coach.locator(".local-agent");
  await panel.locator("summary").click();
  assert.equal(requests.length,0);
  const snapshot=()=>page.evaluate(()=>localStorage.getItem("resumepilot-versions"));
  const before=await snapshot();
  await panel.getByText("加载并运行本地模型").click();
  await panel.getByText("取消运行").click();
  await expect(panel).toContainText("已取消");
  const inspector = page.locator(".agent-inspector");
  await inspector.locator("summary").click();
  await expect(inspector).toContainText("本地模型 · 已取消");
  load="fail";
  await panel.getByText("重新运行").click();
  await expect(panel).toContainText("本地模型不可用",{timeout:30000});
  await expect(inspector).toContainText("本地模型 · 失败");
  assert(requests.length>0,"worker did not reach model files");
  await expect(coach.getByRole("textbox")).toBeEnabled();
  load="real";
  await panel.getByText("重新运行").click();
  await expect(panel).toContainText(/已完成|本地模型不可用/,{timeout:190000});
  console.log(await panel.innerText(),requests,forbidden);
  await expect(panel).toContainText("已完成");
  await expect(inspector).toContainText("检索经历库");
  await expect(inspector).toContainText("本地模型 · 已完成");
  await expect(inspector).toContainText(/已完成 [23] 次模型选择，执行 [12] 次检查/);
  await expect(inspector).not.toContainText("本轮未生成追问");
  await page.setViewportSize({width:1440,height:1400});
  await inspector.evaluate(el=>el.scrollIntoView({block:"center",behavior:"instant"}));
  await inspector.screenshot({path:"outputs/trace-model.png"});
  await expect(panel).toContainText("主简历 · 项目 1");
  if ((await inspector.innerText()).includes("结果缺少可核验线索")) {
    await expect(panel).toContainText("你怎样验证结果");
  }
  assert.equal(before,await snapshot());
  assert.deepEqual(forbidden,[]);
  await panel.screenshot({path:"outputs/agent.png"});
  await coach.getByRole("combobox").first().selectOption("React");
  await inspector.locator("summary").click();
  await expect(inspector).toContainText("本地模型 · 未运行");
  await expect(inspector).not.toContainText("选择工具");
  assert.equal(before,await snapshot());
} finally {server.close();await browser.close();}
