import assert from 'node:assert/strict';
// Transformers.js can return a continuation string or a chat transcript.
// Extract the unchanged assistant content; do not trim, strip reasoning, or repair output.
export function assistantContinuation(result,messages){
 assert(Array.isArray(result)&&result.length===1,'expected one generation');
 const one=Array.isArray(result[0])?(assert.equal(result[0].length,1),result[0][0]):result[0];
 assert(one&&typeof one==='object','missing generation record');
 const raw=one.generated_text;
 if(typeof raw==='string')return raw;
 assert(Array.isArray(raw)&&raw.length>=1,'unexpected generated_text shape');
 const final=raw.at(-1);
 assert(final?.role==='assistant'&&typeof final.content==='string','missing assistant continuation');
 const prefix=raw.slice(0,-1);
 assert(prefix.length===0||prefix.length===messages.length,'unexpected chat history length');
 assert(prefix.every((m,i)=>m.role===messages[i].role&&m.content===messages[i].content),'chat history differs from input');
 return final.content;
}
