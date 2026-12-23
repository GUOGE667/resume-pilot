import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { createReadStream, mkdirSync, readFileSync, renameSync } from "node:fs";
import { models } from "./agent-models.mjs";

const key = process.argv[2] ?? "qwen";
if (!Object.hasOwn(models,key)) throw new Error("选择 qwen 或 smol");
const { modelId, revision, weights } = models[key];
mkdirSync("outputs/"+key+"/onnx",{recursive:true});
for (const file of ["config.json","tokenizer_config.json","tokenizer.json","generation_config.json","onnx/model_quantized.onnx"]) {
  const path="outputs/"+key+"/"+file;
  const url = "https://huggingface.co/"+modelId+"/resolve/"+revision+"/"+file;
  if (process.platform==="win32") {
    execFileSync("powershell.exe",["-NoProfile","-NonInteractive","-Command",
      "$ErrorActionPreference='Stop'; $ProgressPreference='SilentlyContinue'; Invoke-WebRequest -UseBasicParsing -Uri $env:MODEL_URL -OutFile $env:MODEL_FILE -TimeoutSec 600"],
      {env:{...process.env,MODEL_URL:url,MODEL_FILE:path+".partial"}});
  } else {
    execFileSync("curl",["--fail","--silent","--show-error","--location","--retry","2","--max-time","600",url,"-o",path+".partial"]);
  }
  if (file.endsWith(".onnx")) {
    const hash=createHash("sha256");
    for await (const chunk of createReadStream(path+".partial")) hash.update(chunk);
    if (hash.digest("hex")!==weights)
      throw new Error("模型权重校验失败");
  } else JSON.parse(readFileSync(path+".partial","utf8"));
  renameSync(path+".partial",path);
  console.log("Ready",file);
}
