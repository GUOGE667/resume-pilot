import { AutoModelForCausalLM, AutoTokenizer, env } from "./local-ml/transformers.min.js";
import { selectAction, modelId, revision } from "./qwen-choice.mjs";

env.allowLocalModels = false;
env.backends.onnx.wasm.wasmPaths = new URL("./local-ml/",self.location.href).href;
env.backends.onnx.wasm.numThreads = 1;
let engine;
async function loadEngine() {
  let percent = -1;
  const options = { revision, progress_callback(event) {
    if (event.status !== "progress" || !event.file.endsWith(".onnx")) return;
    const current = Math.min(100, Math.floor(100 * event.loaded / 512096557));
    if (current > percent) {
      percent = current;
      self.postMessage({status:"loading", percent});
    }
  }};
  const tokenizer = await AutoTokenizer.from_pretrained(modelId,options);
  const model = await AutoModelForCausalLM.from_pretrained(modelId,{...options, dtype:"q8",device:"wasm"});
  return {tokenizer,model};
}
self.onmessage = async ({data}) => {
  try {
    engine ??= loadEngine();
    const {tokenizer,model} = await engine;
    self.postMessage({status:"thinking"});
    const index = await selectAction(tokenizer,model,data);
    self.postMessage({status:"done",index});
  } catch {
    self.postMessage({status:"failed"});
  }
};
