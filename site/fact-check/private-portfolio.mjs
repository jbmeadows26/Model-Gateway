// Pinned preliminary portfolio metadata only. No weights, network calls, or approval.
export const portfolio=Object.freeze([
  {
    "name": "SmolLM2 135M",
    "id": "HuggingFaceTB/SmolLM2-135M-Instruct",
    "revision": "12fd25f77366fa6b3b4b768ec3050bf629380bac",
    "role": "Text",
    "source": "c410e593e9e4257d90613b3733286e70fe9b72f3",
    "builder": "scripts/build-local-lab.mjs",
    "preview": "evidence-backed-preview",
    "redistributionApproved": false,
    "productionApproved": false,
    "physicalDeviceApproved": false
  },
  {
    "name": "Qwen2.5 Coder 0.5B",
    "id": "onnx-community/Qwen2.5-Coder-0.5B-Instruct",
    "revision": "604bb1988ff789d5024d589c63cf9ae81c0c8ab5",
    "role": "Code",
    "source": "c410e593e9e4257d90613b3733286e70fe9b72f3",
    "builder": "scripts/build-local-lab.mjs",
    "preview": "held",
    "redistributionApproved": false,
    "productionApproved": false,
    "physicalDeviceApproved": false
  },
  {
    "name": "Qwen3 0.6B",
    "id": "onnx-community/Qwen3-0.6B-ONNX",
    "revision": "558750086ed49d78cb701ed6fa85af33fd16453f",
    "role": "Code",
    "source": "99896b6e807f4cb3ce6c2dc1d6af90510e5807e0",
    "builder": "scripts/build-qwen3-coding-candidate.mjs",
    "preview": "held",
    "redistributionApproved": false,
    "productionApproved": false,
    "physicalDeviceApproved": false
  },
  {
    "name": "BGE Small",
    "id": "Xenova/bge-small-en-v1.5",
    "revision": "ea104dacec62c0de699686887e3f920caeb4f3e3",
    "role": "Retrieval",
    "source": "99896b6e807f4cb3ce6c2dc1d6af90510e5807e0",
    "builder": "scripts/build-bge-retrieval-candidate.mjs",
    "preview": "held",
    "redistributionApproved": false,
    "productionApproved": false,
    "physicalDeviceApproved": false
  },
  {
    "name": "E5 Small v2",
    "id": "Xenova/e5-small-v2",
    "revision": "02af79985278377e65c724a76275707cb0333c70",
    "role": "Retrieval",
    "source": "99896b6e807f4cb3ce6c2dc1d6af90510e5807e0",
    "builder": "scripts/build-e5-retrieval-candidate.mjs",
    "preview": "held",
    "redistributionApproved": false,
    "productionApproved": false,
    "physicalDeviceApproved": false
  },
  {
    "name": "Whisper Tiny",
    "id": "Xenova/whisper-tiny.en",
    "revision": "2652e278597dfbdcae0e1fb71608abc7b39a991b",
    "role": "Speech transcription",
    "source": "99896b6e807f4cb3ce6c2dc1d6af90510e5807e0",
    "builder": "scripts/build-whisper-transcription-candidate.mjs",
    "preview": "held",
    "redistributionApproved": false,
    "productionApproved": false,
    "physicalDeviceApproved": false
  },
  {
    "name": "Moonshine Tiny",
    "id": "onnx-community/moonshine-tiny-ONNX",
    "revision": "a6da1241cd305dcd64eab1edbd615f2bb9aabb95",
    "role": "Speech transcription",
    "source": "99896b6e807f4cb3ce6c2dc1d6af90510e5807e0",
    "builder": "scripts/build-moonshine-transcription-candidate.mjs",
    "preview": "held",
    "redistributionApproved": false,
    "productionApproved": false,
    "physicalDeviceApproved": false
  },
  {
    "name": "SmolVLM 256M",
    "id": "HuggingFaceTB/SmolVLM-256M-Instruct",
    "revision": "c2bf2d847b92fbb2abe5a5b6e8825c99efcfade2",
    "role": "Image understanding",
    "source": "99896b6e807f4cb3ce6c2dc1d6af90510e5807e0",
    "builder": "scripts/build-smolvlm-vision-candidate.mjs",
    "preview": "held",
    "redistributionApproved": false,
    "productionApproved": false,
    "physicalDeviceApproved": false
  },
  {
    "name": "Florence-2",
    "id": "onnx-community/Florence-2-base-ft",
    "revision": "e88a44eaf3791a35eae0c5a47b3dbcd36e67eb6f",
    "role": "OCR",
    "source": "99896b6e807f4cb3ce6c2dc1d6af90510e5807e0",
    "builder": "scripts/build-florence-ocr-candidate.mjs",
    "preview": "held",
    "redistributionApproved": false,
    "productionApproved": false,
    "physicalDeviceApproved": false
  },
  {
    "name": "Kokoro 82M",
    "id": "onnx-community/Kokoro-82M-v1.0-ONNX",
    "revision": "1939ad2a8e416c0acfeecc08a694d14ef25f2231",
    "role": "Speech synthesis",
    "source": "99896b6e807f4cb3ce6c2dc1d6af90510e5807e0",
    "builder": "scripts/build-kokoro-tts-candidate.mjs",
    "preview": "held",
    "redistributionApproved": false,
    "productionApproved": false,
    "physicalDeviceApproved": false
  },
  {
    "name": "Gemma 4 E2B",
    "id": "litert-community/gemma-4-E2B-it-litert-lm",
    "revision": "cccc664ea93091c52eeb7867ad4e5466357e14f3",
    "role": "Text review (desktop WebGPU evidence)",
    "source": "99896b6e807f4cb3ce6c2dc1d6af90510e5807e0",
    "builder": "scripts/build-gemma4-e2b-candidate.mjs",
    "preview": "held",
    "redistributionApproved": false,
    "productionApproved": false,
    "physicalDeviceApproved": false
  },
  {
    "name": "Nomic Embed",
    "id": "nomic-ai/nomic-embed-text-v1.5",
    "revision": "d2b69e1ef22de7e4c571959be752fc77c2383fec",
    "role": "Retrieval",
    "source": "99896b6e807f4cb3ce6c2dc1d6af90510e5807e0",
    "builder": "scripts/build-nomic-retrieval-candidate.mjs",
    "preview": "held",
    "redistributionApproved": false,
    "productionApproved": false,
    "physicalDeviceApproved": false
  },
  {
    "name": "Moonshine Base",
    "id": "onnx-community/moonshine-base-ONNX",
    "revision": "b1e9b6aae3c3c7298f10c3798393fdf38e8fbbad",
    "role": "Speech transcription",
    "source": "99896b6e807f4cb3ce6c2dc1d6af90510e5807e0",
    "builder": "scripts/build-moonshine-base-transcription-candidate.mjs",
    "preview": "held",
    "redistributionApproved": false,
    "productionApproved": false,
    "physicalDeviceApproved": false
  },
  {
    "name": "MiniLM L6",
    "id": "Xenova/all-MiniLM-L6-v2",
    "revision": "751bff37182d3f1213fa05d7196b954e230abad9",
    "role": "Retrieval",
    "source": "99896b6e807f4cb3ce6c2dc1d6af90510e5807e0",
    "builder": "scripts/build-minilm-retrieval-candidate.mjs",
    "preview": "held",
    "redistributionApproved": false,
    "productionApproved": false,
    "physicalDeviceApproved": false
  },
  {
    "name": "BERT NER",
    "id": "Xenova/bert-base-NER",
    "revision": "8e892123e8b7c2c0c2bd1dcb598b7d244c4e53aa",
    "role": "Entity recognition",
    "source": "99896b6e807f4cb3ce6c2dc1d6af90510e5807e0",
    "builder": "scripts/build-bert-ner-candidate.mjs",
    "preview": "held",
    "redistributionApproved": false,
    "productionApproved": false,
    "physicalDeviceApproved": false
  },
  {
    "name": "MS MARCO MiniLM",
    "id": "cross-encoder/ms-marco-MiniLM-L6-v2",
    "revision": "233902d25c440f23af6f7d6e94d2946bac0bee0a",
    "role": "Reranking",
    "source": "99896b6e807f4cb3ce6c2dc1d6af90510e5807e0",
    "builder": "scripts/build-msmarco-reranking-candidate.mjs",
    "preview": "held",
    "redistributionApproved": false,
    "productionApproved": false,
    "physicalDeviceApproved": false
  },
  {
    "name": "DocOrNot",
    "id": "Mozilla/docornot",
    "revision": "95e2baacb5ded72b62bc8e193980cad67ae2f2d3",
    "role": "Document classification",
    "source": "99896b6e807f4cb3ce6c2dc1d6af90510e5807e0",
    "builder": "scripts/build-docornot-classification-candidate.mjs",
    "preview": "held",
    "redistributionApproved": false,
    "productionApproved": false,
    "physicalDeviceApproved": false
  },
  {
    "name": "XLM-R Language",
    "id": "onnx-community/xlm-roberta-base-language-detection-ONNX",
    "revision": "919c87aa2749131ae1ab709931a16bf1cc9774ea",
    "role": "Language detection",
    "source": "99896b6e807f4cb3ce6c2dc1d6af90510e5807e0",
    "builder": "scripts/build-xlmr-language-detection-candidate.mjs",
    "preview": "held",
    "redistributionApproved": false,
    "productionApproved": false,
    "physicalDeviceApproved": false
  },
  {
    "name": "DeBERTa NLI",
    "id": "cross-encoder/nli-deberta-v3-xsmall",
    "revision": "a150876415327c80daeff35ca6f68f5ed8cf5c24",
    "role": "Entailment",
    "source": "99896b6e807f4cb3ce6c2dc1d6af90510e5807e0",
    "builder": "scripts/build-deberta-nli-candidate.mjs",
    "preview": "held",
    "redistributionApproved": false,
    "productionApproved": false,
    "physicalDeviceApproved": false
  },
  {
    "name": "Prompt Injection Guard Small",
    "id": "Horizon-Labs/prompt-injection-guard-small",
    "revision": "b8913c48ad49cc55f5bd021410ea9af57583d937",
    "role": "Advisory classification",
    "source": "99896b6e807f4cb3ce6c2dc1d6af90510e5807e0",
    "builder": "scripts/build-injection-guard-classification-candidate.mjs",
    "preview": "held",
    "redistributionApproved": false,
    "productionApproved": false,
    "physicalDeviceApproved": false
  }
].map(Object.freeze));
// Explicit opt-in engineering previews, never production or commercial approval.
const previewSpecs=Object.freeze({
 general:Object.freeze({key:"general",model:portfolio[0],scope:"/local-lab/",cache:"eg-local-model-v1-smollm2",shell:"eg-local-shell-v1",weight:"ecc1a19eece6494e2963cf74f78ace35916e8d0b803168ddd41db00979f18e39",limit:200000000,license:"Apache-2.0"}),
 coding:Object.freeze({key:"coding",model:portfolio[1],scope:"/local-coder/",cache:"eg-local-model-v1-qwen-coder",shell:"eg-local-shell-v1-qwen-coder",weight:"cb62cac8484892079798a70b791d9f1b178735e0456e904011cce52ecd3c8787",limit:700000000,license:"unverified"})
});
export function localPreviewSpec(key,coderPreview=false){
 if(key==="general")return previewSpecs.general;
 if(key==="coding"&&coderPreview===true)return previewSpecs.coding;
 throw Error("Private model is not enabled in this preview");
}
export function previewEligible(model,preview,coderPreview=false){return preview===true&&portfolio.includes(model)&&(model.preview==="evidence-backed-preview"||(coderPreview===true&&model===portfolio[1]));}
