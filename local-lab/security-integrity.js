// Verify the exact bytes returned to a consumer, not just cache presence.
// Expected digests must originate from a trusted, release-bound manifest.
async function verifiedArtifact(response, expected) {
  if (!expected || !Number.isSafeInteger(expected.size) || expected.size < 1 ||
      !['sha256', 'git-sha1'].includes(expected.kind) ||
      !(expected.kind === 'sha256' ? /^[a-f0-9]{64}$/ : /^[a-f0-9]{40}$/).test(expected.hash)) {
    throw new Error('Invalid trusted artifact metadata');
  }
  if (!response || response.status !== 200 || response.type === 'opaque') {
    throw new Error('Missing or unreadable cached artifact');
  }
  const bytes = await response.arrayBuffer();
  if (bytes.byteLength !== expected.size) throw new Error('Artifact size mismatch');
  const git = expected.kind === 'git-sha1';
  const input = git ? await new Blob([new TextEncoder().encode('blob ' + bytes.byteLength + '\0'), bytes]).arrayBuffer() : bytes;
  const digest = await crypto.subtle.digest(git ? 'SHA-1' : 'SHA-256', input);
  const hex = Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, '0')).join('');
  if (hex !== expected.hash) throw new Error('Artifact digest mismatch');
  return new Response(bytes, {status: 200, headers: response.headers});
}

const modelId="HuggingFaceTB/SmolLM2-135M-Instruct";
const modelRevision="12fd25f77366fa6b3b4b768ec3050bf629380bac";
const modelPaths=["config.json","generation_config.json","tokenizer.json","tokenizer_config.json","special_tokens_map.json","onnx/model_quantized.onnx"];
function modelArtifactFor(manifest,relative){
 if(manifest?.model!==modelId||manifest.revision!==modelRevision||!Array.isArray(manifest.files)||manifest.files.length!==modelPaths.length||modelPaths.some(p=>manifest.files.filter(f=>f?.path===p).length!==1))throw Error("Invalid trusted model manifest");
 const weight=manifest.files.find(f=>f.path==="onnx/model_quantized.onnx");
 if(weight.kind!=="sha256"||weight.hash!=="ecc1a19eece6494e2963cf74f78ace35916e8d0b803168ddd41db00979f18e39")throw Error("Invalid pinned model weights");
 return manifest.files.find(f=>relative==="models/"+modelId+"/"+f.path);
}
globalThis.egModelIntegrity=Object.freeze({verifiedArtifact,modelArtifactFor});
