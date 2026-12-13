import { createHash } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { execFileSync } from "node:child_process";

const revision = "75c43b069aac4d136ba6bc1122f995fedcfd2781";
for (const file of ["config.json","tokenizer.json","tokenizer_config.json","onnx/model_quantized.onnx"]) {
  const path = "outputs/bge/" + file;
  mkdirSync(dirname(path),{recursive:true});
  const url = "https://huggingface.co/Xenova/bge-small-zh-v1.5/resolve/" + revision + "/" + file;
  const bytes = execFileSync("curl",["--fail","--silent","--show-error","--location","--max-time","180",url],{maxBuffer:32*1024*1024});
  if (file.endsWith(".onnx")) {
    if (createHash("sha256").update(bytes).digest("hex") !== "15b717c382bcb518ba457b93ea6850ede7f4f1cd8937454aa06972366cd19bcc")
      throw new Error("模型文件校验失败。");
  } else JSON.parse(bytes.toString());
  writeFileSync(path,bytes);
  console.log("Ready",file);
}
