import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { createReadStream, mkdirSync, readFileSync, renameSync } from "node:fs";
import { modelId, revision } from "../public/qwen-choice.mjs";

mkdirSync("outputs/qwen/onnx",{recursive:true});
for (const file of ["config.json","tokenizer_config.json","tokenizer.json","generation_config.json","onnx/model_quantized.onnx"]) {
  const path="outputs/qwen/"+file;
  execFileSync("curl",["--fail","--silent","--show-error","--location","--max-time","600",
    "https://huggingface.co/"+modelId+"/resolve/"+revision+"/"+file,"-o",path+".partial"]);
  if (file.endsWith(".onnx")) {
    const hash=createHash("sha256");
    for await (const chunk of createReadStream(path+".partial")) hash.update(chunk);
    if (hash.digest("hex")!=="41834041ab1b29eff9fc592f1a29a1844133aea35832ea9fa91682be13016100")
      throw new Error("模型权重校验失败");
  } else JSON.parse(readFileSync(path+".partial","utf8"));
  renameSync(path+".partial",path);
  console.log("Ready",file);
}
