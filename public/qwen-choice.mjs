// Score exactly the allowed action IDs. No free-form text is executed or displayed.
export async function selectAction(tokenizer, model, {task, choices}) {
  if (!Array.isArray(choices) || !choices.length || choices.length > 5) throw new Error("Invalid choices");
  if (choices.length === 1) return 0;
  const letters = choices.map((_,i)=>String.fromCharCode(65+i));
  const prompt = tokenizer.apply_chat_template([
    {role:"system",content:"你是简历教练。根据已核实的事实，从给定选项中选择最有帮助的一项。只输出一个大写英文字母。"},
    {role:"user",content:task+"\n"+choices.map((choice,i)=>letters[i]+". "+choice).join("\n")},
  ],{tokenize:false, add_generation_prompt:true});
  const ids = letters.map(letter => {
    const tokens = tokenizer.encode(letter,{add_special_tokens:false});
    if (tokens.length !== 1) throw new Error("Invalid action token");
    return tokens[0];
  });
  const inputs = tokenizer(prompt,{add_special_tokens:false});
  const outputs = await model.generate({...inputs, do_sample:false, max_new_tokens:1, repetition_penalty:1,
    logits_processor:[(_, logits)=>{
      const scores = ids.map(id=>logits.data[id]);
      if (!scores.every(Number.isFinite)) throw new Error("Invalid scores");
      logits.data.fill(-Infinity);
      ids.forEach((id,i)=>{ logits.data[id]=scores[i]; });
      return logits;
    }]});
  const selected = ids.indexOf(Number(outputs.data.at(-1)));
  if (selected < 0) throw new Error("Invalid model response");
  return selected;
}
export const modelId = "onnx-community/Qwen2.5-0.5B-Instruct";
export const revision = "22942cb7d7ba4cc81bb4673549ca4d4614469b5e";
