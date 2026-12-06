# New model commercial-use preflight

Reviewed 2026-12-05. Engineering assessment of public terms, not a legal opinion or production authorization. Scope: proposed new Bonsai/GGUF and hosted-provider integrations. Existing model quality dispositions and low-memory limits remain unchanged.

## Binding release criterion

Never expose an additional model as commercially runnable unless its exact artifact, runtime dependencies and intended delivery method have documented legal eligibility, required attribution/notices, privacy and geographic obligations, approved entitlement, and verified zero-cost enforcement. Discovery-only entries and internal evaluation must not be described as production approved. Missing or ambiguous evidence blocks activation. A permissive weight license does not grant rights to resell a hosted API.

## Local candidates

| Candidate | Public evidence | Disposition |
| --- | --- | --- |
| prism-ml/Bonsai-1.7B-gguf | [License](https://huggingface.co/prism-ml/Bonsai-1.7B-gguf/blob/main/LICENSE), [NOTICE](https://huggingface.co/prism-ml/Bonsai-1.7B-gguf/blob/main/NOTICE.txt) | Apache-2.0 commercial-use permission at license level; exact release pin, notice preservation, dependency audit and functional qualification required |
| prism-ml/Bonsai-4B-gguf | [License](https://huggingface.co/prism-ml/Bonsai-4B-gguf/blob/main/LICENSE), [NOTICE](https://huggingface.co/prism-ml/Bonsai-4B-gguf/blob/main/NOTICE.txt) | Same; not production approved |
| wllama | [Repository](https://github.com/ngxson/wllama), [package metadata](https://github.com/ngxson/wllama/blob/master/package.json) | MIT at project level; audit exact runtime build, bundled third-party dependencies, licenses and notices before distributing |

[Apache 2.0](https://www.apache.org/licenses/LICENSE-2.0) permits commercial use, reproduction, distribution and modification subject to its conditions. Include applicable license, copyright and NOTICE text with distributions, identify modified files as required, preserve attribution, and do not imply trademark endorsement. PrismML's notices identify Qwen3 upstream lineage; these candidates cannot establish independent model lineage against the existing Qwen coder. Do not count these as technically qualified based on a license.

## Hosted candidates — activation withheld

| Service | Evidence | Disposition |
| --- | --- | --- |
| Together AI | [Service terms](https://www.together.ai/terms-of-service), [API key access](https://support.together.ai/articles/4999040689-where-to-find-your-api-key), [pricing](https://www.together.ai/pricing) | Blocked: competitive-service and standalone redistribution restrictions; support documentation states minimum $5 credit deposit for API keys, despite some free model pricing. Obtain written permission and verify no funding requirement before proceeding. |
| Cloudflare Workers AI | [Agreement](https://www.cloudflare.com/terms/), [pricing](https://developers.cloudflare.com/workers-ai/platform/pricing/), [data usage](https://developers.cloudflare.com/workers-ai/platform/data-usage/) | Candidate only: review exact model terms, application-vs-resale scope, account eligibility and enforce free-plan limits without paid fallback. |
| Google Gemini API | [Additional Terms](https://ai.google.dev/gemini-api/terms) effective March 23, 2026 | Restricted: professional/business use, age requirements, eligible regions, paid-only API client availability in EEA/Switzerland/UK, unpaid data handling restrictions. No free public consumer/private-data activation. |
| Z.ai API | [Terms including API Additional Terms](https://chat.z.ai/legal-agreement/terms-of-service), [pricing](https://z.ai/pricing) | Promising: terms expressly contemplate end-user app integration; verify exact model, all downstream obligations, data-processing addendum, service scope and zero-cost entitlement before activation. |
| Groq | [Services Agreement](https://console.groq.com/docs/legal/services-agreement) | Existing production hold remains pending applicable agreement, third-party model terms and written clarification for the gateway business model. |
| OVHcloud AI Endpoints | [Getting started](https://docs.ovhcloud.com/en/guides/public-cloud/ai-machine-learning/ai-endpoints-getting-started) | Anonymous rate limit documented; anonymous access alone does not establish permission for public multi-tenant commercial aggregation. Hold pending terms and intended-use review. |

## Before implementing an executable entry

1. Pin exact model and runtime versions and store upstream/conversion license and NOTICE evidence, artifact hashes, review date and applicable scope.
2. Verify use, modification, distribution, hosted access and any resale rights separately; apply geographic/age/use restrictions and privacy controls as applicable.
3. Require account-specific hosted entitlement and hard zero-spend controls. No deposit, paid-plan upgrade, hidden fallback or rate-limit circumvention.
4. Implement a fail-closed eligibility check in the actual execution path and verify blocked/unknown entries cannot dispatch. This document alone is not runtime enforcement.
5. Require functional, quality and resource acceptance separately. Have qualified counsel review ambiguous service terms and planned public launch.

No new model, runtime or provider was activated by this record. No legal guarantee is asserted; provider terms and ownership may change, and exact license/dependency verification is still needed.


## Expanded permissive edge model qualification queue

Reviewed December 5, 2026 against publisher model cards. These are upstream license preflights, not exact conversion or production approvals. All entries remain discovery/evaluation only.

| Exact upstream repository | Declared license | Proposed scope | Priority |
| --- | --- | --- | --- |
| [google/gemma-4-E2B-it](https://huggingface.co/google/gemma-4-E2B-it) | Apache-2.0 | Independent reviewer, multimodal, reasoning | P0 |
| [google/gemma-4-E4B-it](https://huggingface.co/google/gemma-4-E4B-it) | Apache-2.0 | Higher-resource independent reviewer | P0 |
| [Qwen/Qwen3.5-0.8B](https://huggingface.co/Qwen/Qwen3.5-0.8B) | Apache-2.0 | Compact general/coding/vision | P0 |
| [Qwen/Qwen3.5-2B](https://huggingface.co/Qwen/Qwen3.5-2B) | Apache-2.0 | Compact reasoning/coding/vision | P0 |
| [Qwen/Qwen3.5-4B](https://huggingface.co/Qwen/Qwen3.5-4B) | Apache-2.0 | Higher-resource reasoning/coding/vision | P1 |
| [Qwen/Qwen3.5-9B](https://huggingface.co/Qwen/Qwen3.5-9B) | Apache-2.0 | Workstation reasoning/vision | P1 |
| [ibm-granite/granite-4.2-8b](https://huggingface.co/ibm-granite/granite-4.2-8b) | Apache-2.0 | Workstation independent reviewer | P1 |
| [microsoft/Phi-3-mini-4k-instruct](https://huggingface.co/microsoft/Phi-3-mini-4k-instruct) | MIT | Independent reviewer | P1 |
| [mistralai/Mistral-7B-Instruct-v0.3](https://huggingface.co/mistralai/Mistral-7B-Instruct-v0.3) | Apache-2.0 | Higher-resource independent coding/review | P1 |

Gemma 4 differs from earlier custom-licensed Gemma checkpoints: Google publishes Apache-2.0 for these exact upstream models. [Official edge guide](https://developers.google.com/edge/litert-lm/models/gemma-4), [browser JavaScript API](https://developers.google.com/edge/litert-lm/js), [LiteRT-LM repository license](https://github.com/google-ai-edge/LiteRT-LM/blob/main/LICENSE). Candidate web packages: [E2B](https://huggingface.co/litert-community/gemma-4-E2B-it-litert-lm) and [E4B](https://huggingface.co/litert-community/gemma-4-E4B-it-litert-lm). Exact package revision, hash, license notices, transitive dependency licenses, GPU/browser support, storage strategy and full functional qualification remain required. Google's published native edge package sizes of 2.58 GB and 3.65 GB are not verified browser footprints. Existing sub-700 MB artifact guard and 20% storage headroom remain unchanged. Do not assume native benchmarks transfer to web or guarantee iOS compatibility. Prioritize isolated E2B WebGPU investigation, then optional native execution on existing hardware, no new hardware or paid APIs. Do not require a native companion for all users.

[IBM official model documentation](https://www.ibm.com/granite/docs/models/granite/) and [training transparency disclosure](https://github.com/ibm-granite/granite-4.2-language-models/blob/main/disclosures/granite_4.2_8b_disclosure.json) support further compliance review. Training disclosures do not eliminate every third-party legal risk.

Qwen3.5 and Qwen-derived Bonsai cannot alone fulfill independent-lineage review of Qwen Coder. Prioritize Gemma, Granite, Microsoft and Mistral for that role, subject to actual quality evidence. Do not claim any model is a qualified reviewer until the existing frozen defect/valid-code fixtures plus independently reviewed held-out cases, semantic scoring and natural completion tests pass. No production inventory changes, inference spend or executable activation authorized by this queue.


## Additional model discovery — independent reviewer and alternative runtime candidates

Reviewed December 5, 2026. Discovery sources: [FalcoScan](https://falcoscan.com/browse/ai-models), [Awesome Free Models](https://github.com/12britz/awesome-free-models). Publisher model cards and artifact listings, not directory claims, inform the following screening. No weights or runtime newly approved, executed or distributed. This extends, not replaces, the existing Gemma 4, Qwen3.5 and Bonsai priorities.

| Exact upstream candidate | License declaration | Artifact/runtime path and qualification priority |
| --- | --- | --- |
| [allenai/OLMo-2-0425-1B-Instruct](https://huggingface.co/allenai/OLMo-2-0425-1B-Instruct) | Apache-2.0 | P0 evaluation: publisher GGUF Q2_K 633 MB, Q4_K_M 936 MB. Independent OLMo lineage relative to Qwen; test Q2 and Q4 separately, never infer quality from size. Requires separate audited wllama/GGUF path. |
| [mistralai/Ministral-3-3B-Instruct-2512](https://huggingface.co/mistralai/Ministral-3-3B-Instruct-2512) | Apache-2.0 | P0 evaluation: [LiteRT community conversion](https://huggingface.co/litert-community/Ministral-3-3B-Instruct-2512) documents browser WebGPU demo and 2.34 GB q4 package. Independent Mistral lineage; leverage Gemma LiteRT runtime investigation; not evidence of Elephant Gateway or physical-device support. |
| [HuggingFaceTB/SmolLM3-3B](https://huggingface.co/HuggingFaceTB/SmolLM3-3B) | Apache-2.0 | P1: [publisher ONNX conversion at 161c5e4](https://huggingface.co/HuggingFaceTB/SmolLM3-3B-ONNX/tree/161c5e4dbaf4167f022f9c4dbd283ffef5f7bc51/onnx), q4 external data 2.84 GB, q4f16 2.12 GB. Separate external-data runtime required. Failed SmolLM2 reviewer decisions remain binding; no inference from new family size alone. |
| [microsoft/Phi-4-mini-instruct](https://huggingface.co/microsoft/Phi-4-mini-instruct) | MIT | P1: [publisher ONNX conversion](https://huggingface.co/microsoft/Phi-4-mini-instruct-onnx), CPU/mobile int4 path documented; native ONNX GenAI is not browser support. Requires separate compatible runtime and exact artifact audit. |
| [ibm-granite/granite-4.2-3b](https://huggingface.co/ibm-granite/granite-4.2-3b) | Apache-2.0 | P1: smaller enterprise reasoning candidate than existing Granite 8B queue; exact browser artifact/runtime not yet established. |
| [openbmb/MiniCPM5-2B](https://huggingface.co/openbmb/MiniCPM5-2B) | Apache-2.0 | P1: compact text and tool-use candidate; independently confirm training lineage and converted browser artifact, tool isolation and runtime support. |
| [prism-ml/Bonsai-8B-gguf](https://huggingface.co/prism-ml/Bonsai-8B-gguf) | Apache-2.0 | P1: 1-bit approximately 1.15 GB package, [NOTICE](https://huggingface.co/prism-ml/Bonsai-8B-gguf/blob/main/NOTICE.txt) identifies Qwen3-8B lineage. Does not qualify as independent reviewer of Qwen Coder. Verify exact GGUF type support in pinned wllama and storage before executing. |

### First resource-constrained independent-family experiment

Publisher [OLMo GGUF artifact list](https://huggingface.co/allenai/OLMo-2-0425-1B-Instruct-GGUF/tree/main) gives Q2_K at approximately 633 MB and Q4_K_M at approximately 936 MB. Published [Q2_K pointer](https://huggingface.co/allenai/OLMo-2-0425-1B-Instruct-GGUF/blob/main/OLMo-2-0425-1B-Instruct-Q2_K.gguf) SHA-256: `7748827e8aa548055c5d68bd8d3183283b7435b1a3b227673e7035524f40616e`. This is a publisher-declared digest, not independently verified downloaded bytes; resolve full repository revision and exact byte length before use. GGUF is not supported by the current single-file ONNX worker. Do not change its sub-700 MB guard or 20% storage headroom. A new isolated GGUF path must verify actual available quota and runtime memory (including WASM overhead), exact license/notice requirements and dependencies, chunk integrity, cancellation and cleanup, offline execution and real worker result evidence. Q2 quantization may be too lossy; score semantic and format compliance separately; if Q2 fails, consider Q4 only on separately qualified devices. No retries for correctness.

### Hosted screening disposition

The directories include free trials, credits, free consumer chat, evaluation-only APIs, and paid aggregators. None of those facts establishes commercial multi-tenant API entitlement or hard zero-spend enforcement. No additional hosted model is approved by this screen. Preserve existing provider holds. Any new hosted candidate needs exact current terms, approved downstream usage, privacy review, account-specific entitlement and fail-closed zero-cost checks.

Keep Gemma 4 E2B as the primary LiteRT path; evaluate Ministral in the same separately isolated runtime path. OLMo is an additional independent-family candidate for the already-planned GGUF work. Promotion remains contingent on genuine runtime and frozen/held-out reviewer quality acceptance, not just license, artifact metadata or successful output capture. No deployment or spending authorized.


## Consolidated owner follow-up screening — compact browser models and higher-memory edge

Evaluation only. Upstream declarations do not clear conversion/runtime dependencies or qualify quality. No new runnable models, deployment or spending. Existing candidate queue and rejected-model dispositions remain intact.

| Candidate | Evidence and proposed scope | Priority |
| --- | --- | --- |
| [IBM Granite 4.0 350M](https://huggingface.co/ibm-granite/granite-4.0-350m) | Apache-2.0 declared; [IBM browser demo model configuration](https://huggingface.co/spaces/ibm-granite/Granite-4.0-Nano-WebGPU/blob/1fa002bb7065f1c5052ed1b9bfb5da5e6a8c2fe7/src/constants/models.ts) lists ONNX Web conversion. Independent family; test external-data/GGUF compatibility and genuine review quality. | P0 |
| [IBM Granite 4.0 1B](https://huggingface.co/ibm-granite/granite-4.0-1b) | Apache-2.0 declared; same browser runtime investigation, more capable candidate subject to actual tests. | P0 |
| [Qwen3 0.6B](https://huggingface.co/Qwen/Qwen3-0.6B) | Apache-2.0 upstream; [single ONNX artifact at 5587500](https://huggingface.co/onnx-community/Qwen3-0.6B-ONNX/tree/558750086ed49d78cb701ed6fa85af33fd16453f/onnx) lists 618 MB quantized graph. Size fits existing per-file ceiling in principle; exact bytes, conversion license, full package, tokenizer/template and runtime remain unverified. Not independent of Qwen Coder. | P0 |
| [Microsoft Phi-3 Mini ONNX Web](https://huggingface.co/microsoft/Phi-3-mini-4k-instruct-onnx-web) | Existing MIT candidate elevated, not new count. Publisher browser-specific conversion; separate multi-GB/external-data WebGPU path required. | P0 |
| [Florence-2-base-ft ONNX](https://huggingface.co/onnx-community/Florence-2-base-ft) | MIT declared, Transformers.js multi-graph vision/OCR specialist. Verify original and conversion licenses, selected graph hashes, offline image processing and grounded OCR/coordinate fixtures. Not a general reviewer. | P0 specialist |
| [Ministral 3 8B Instruct 2512 GGUF](https://huggingface.co/mistralai/Ministral-3-8B-Instruct-2512-GGUF) | Publisher Apache-2.0 GGUF with documented llama.cpp path. Higher-memory local candidate only, independent of Qwen. Browser support unverified. | P1 |
| [OpenAI gpt-oss-20b](https://huggingface.co/openai/gpt-oss-20b) | Apache-2.0 declared. Publisher reports native MXFP4 execution within 16 GB memory. Local workstation candidate, not phone baseline or evidence of browser support. No hosted entitlement inferred. | P1 |
| [IBM Granite 4.0 Micro](https://huggingface.co/ibm-granite/granite-4.0-micro), [Qwen3 1.7B](https://huggingface.co/Qwen/Qwen3-1.7B) | Additional compact text leads; exact selected package and runtime qualification pending. Qwen lineage not independent. | P1 discovery |
| [SmolVLM 256M](https://huggingface.co/HuggingFaceTB/SmolVLM-256M-Instruct), [MiniCPM-V 4.6](https://huggingface.co/openbmb/MiniCPM-V-4.6), [MiniCPM-V 4.7 1B](https://huggingface.co/openbmb/MiniCPM-V-4.7-1B) | Vision leads; verify exact upstream/conversion license, graph/projector support and actual device footprint before enabling. Do not count Qwen-derived variants as independent reviewers. | P1 discovery |

### Exclusions and holds

- Liquid LFM Open, PLaMo Translate, Meta Llama, revenue/MAU-capped Stability, LTX, Kimi, modified Mistral licenses and territorial restrictions remain conditional; not approved under unrestricted preference. Review exact terms before any exception.
- Falcon is not a family-wide Apache-2.0 clearance: compact Falcon3/H1 custom terms need separate review. H2O Danube3 and NVIDIA Nemotron/Cosmos require exact terms and hardware review. No automatic approval.
- Baidu Unlimited-SVG, video/world models, robotics models, and MCU-specific tools are specialist discovery only, not release-critical language models. Low active parameter count does not establish total weight footprint.
- DeepSeek flagship, Qwen large MoE and GLM flagship checkpoints are not phone-class simply because active parameters are small. Large checkpoints require exact model and device-specific qualification. Existing DeepSeek distilled failure remains binding. Do not infer hosted API access from weight licenses; no new hosted approvals.
- llama.cpp/wllama, LiteRT-LM, ONNX Runtime Web and native runtimes each need pinned builds and transitive notice review. Native apps such as Ollama, llamafile and MLX are optional local paths, not evidence of browser operation. Full LLMs are not realistic on typical microcontrollers.

### Execution order

Preserve the lightweight 700,000,000-byte per-artifact bound and 20% storage headroom. First investigate Qwen3 0.6B single-file feasibility and Granite 350M/1B independent family; continue Gemma 4 E2B, Ministral 3B, OLMo and Bonsai paths in parallel as separately scoped adapters. Phi-3 browser package provides another higher-memory review path. Florence-2 is a separate specialist test, not a replacement for reviewer qualification. gpt-oss-20b and Ministral 8B are optional higher-resource local paths, not required for mobile users. Require exact artifact pins and digest verification, dependency/notice compliance, real worker output, independent semantic and format scoring, natural completion, cancellation, rollback, resource and offline tests; no synthetic success, retries for correctness, or production exposure before acceptance.


## Specialist qualification checkpoint — December 6, 2026

BGE Small EN v1.5: exact commit `7beefb94aac4f02a4018cb533c1360044faa2b8f`, [run 47610705247](https://github.com/jbmeadows26/Model-Gateway/actions/runs/47610705247). Chromium 145959495954, WebKit 145959495936 and Firefox 145959495760 each passed real verified installation, 384-dimensional normalized embedding generation and all three frozen retrieval cases (9/9 total), zero outbound requests in private phase. All eight workflows on that commit passed. Firefox startup fix was HOME ownership only. Isolated functional acceptance only: no production exposure, full redistribution clearance, physical-device acceptance or workspace integration established.

Next candidate: [Xenova/whisper-tiny.en, exact revision 2652e278597dfbdcae0e1fb71608abc7b39a991b](https://huggingface.co/Xenova/whisper-tiny.en/tree/2652e278597dfbdcae0e1fb71608abc7b39a991b), upstream OpenAI Whisper MIT weights and conversion Apache-2.0 declaration. Approximately 40.8 MB selected quantized encoder and merged decoder weights, both SHA-256 pinned; exact total resolved at build. Three-browser CPU/WASM test performs browser-local WAV decoding and actual speech inference on one pinned public recording, predeclared word error rate <= 20%, invalid audio rejection and no private network requests. This is a limited functional experiment, not broad accuracy, microphone, physical-device, distribution or production acceptance. No release approval.


### Whisper metadata preflight correction

Failed exact head `8b8f390f76496324aa368679a7b06faa6be9da19`, [run 47616364040](https://github.com/jbmeadows26/Model-Gateway/actions/runs/47616364040): all three jobs stopped at conversion revision license metadata assertion (undefined), before any browser inference. The historical README at 2652e278597dfbdcae0e1fb71608abc7b39a991b declares Transformers.js and identifies OpenAI source, but lacks a license field. The newer [publisher card](https://huggingface.co/Xenova/whisper-tiny.en/blob/79fb389fc764e7c395bd330e9531d9d32ada7049/README.md) explicitly declares Apache-2.0 and base model; the Hugging Face upstream revision 87c7102498dcde7456f24cfd30239ca606ed9063 also declares Apache-2.0; original OpenAI project is MIT. Do not treat current UI labels as historical license evidence. Require exact selected file hashes AND sizes to agree between the historical and explicitly licensed revisions, otherwise fail before staging. Keep production/redistribution approval false pending notice and dependency review. Audio fixture now uses the [actual upload commit](https://huggingface.co/datasets/Xenova/transformers.js-docs/commit/47434bbc0cc31505529ab99fd92112b67df3e38e), identical expected SHA-256 and exact 1,940,478-byte size. No change to frozen transcript, word error limit, model weight hashes, offline restrictions or engine matrix. Actual inference remains unverified.


### Whisper Tiny English isolated acceptance

Exact commit `a08eb4195b48a51afbaeb72efc097a9ba23709d6`, [run 47616799639](https://github.com/jbmeadows26/Model-Gateway/actions/runs/47616799639): Chromium 145978664260, Firefox 145978664386, WebKit 145978664463 each returned the correct transcript on 176,000 samples (11 seconds at 16 kHz), normalized word error rate 0 on the single pinned recording, invalid audio rejection and zero outbound private-phase requests. Nine workflows passed. This is limited isolated functional evidence, not production, physical device or distribution approval.

### SmolVLM 256M vision candidate

[Publisher exact revision c2bf2d847b92fbb2abe5a5b6e8825c99efcfade2](https://huggingface.co/HuggingFaceTB/SmolVLM-256M-Instruct/tree/c2bf2d847b92fbb2abe5a5b6e8825c99efcfade2): Apache-2.0 declared; three pinned q8 ONNX graphs approximately 261 MB in total. Isolated CPU/WASM adapter uses pinned Transformers.js 3.8.1 AutoProcessor/AutoModelForVision2Seq. Local image files decoded to bounded RGB pixels, exact consent and verified installation, no network in private phase. Same prompt with red versus blue circle test images; genuine native output must track changed pixels, not predetermined output. Invalid input rejection required. Three-browser smoke tests only; natural-image accuracy, OCR, physical device performance, workspace integration and notices remain outstanding. No production activation.


### SmolVLM isolated acceptance

Exact commit `47769e4b5c6de083b3634cd575bc19f23e924`, [run 47618950361](https://github.com/jbmeadows26/Model-Gateway/actions/runs/47618950361). WebKit job 145985422644, Chromium 145985422791 and Firefox 145985422908 each passed real verified installation, both paired image cases (6/6 total), invalid image rejection and zero outbound private requests. All ten workflows passed. Simple color recognition only, no general visual accuracy, physical-device, redistribution or production approval.

### Florence-2 OCR candidate

[Converted revision e88a44eaf3791a35eae0c5a47b3dbcd36e67eb6f](https://huggingface.co/onnx-community/Florence-2-base-ft/tree/e88a44eaf3791a35eae0c5a47b3dbcd36e67eb6f), [Microsoft upstream license revision f6c1a25888ffc1d945ee8a1a77ac833c7303d46e](https://huggingface.co/microsoft/Florence-2-base-ft/tree/f6c1a25888ffc1d945ee8a1a77ac833c7303d46e); both declare MIT. The upstream revision is licensing evidence, not a claim that the conversion was made from that later upstream commit. Four q8 ONNX graphs (approximately 275 MB total) with independently recorded published SHA-256 pointers. Reuse the exact isolated SmolVLM local pixel input path, pinned Transformers.js 3.8.1 Florence2ForConditionalGeneration and processor OCR task; no remote code, prompt egress or hosted fallback. Paired text-image fixtures with fixed OCR task, exact normalized extraction, invalid-image rejection, three browser engines and verified installation. Simple rendered text is an initial functional gate only, not broad document OCR, layout extraction, physical-device or distribution acceptance. No production activation.


### Florence-2 initial OCR acceptance

Exact commit `90c842566a12d4c425103f2abc6b0d1558b37457`, [run 47620366382](https://github.com/jbmeadows26/Model-Gateway/actions/runs/47620366382): WebKit 145989844633, Chromium 145989844774, Firefox 145989844784 passed both paired OCR fixtures (6/6 total), invalid image rejection and zero outbound private requests. All 11 workflows passed. Limited isolated functional evidence only.

### Kokoro acoustic model qualification

[Exact conversion revision 1939ad2a8e416c0acfeecc08a694d14ef25f2231](https://huggingface.co/onnx-community/Kokoro-82M-v1.0-ONNX/tree/1939ad2a8e416c0acfeecc08a694d14ef25f2231) declares Apache-2.0; [upstream model card](https://huggingface.co/hexgrad/Kokoro-82M) declares Apache-2.0 and identifies CC BY training-data attribution. Selected q8 ONNX graph ~92.4 MB and af_heart voice ~522 kB have pinned publisher SHA-256 digests. Validate both bytes via installer; use only cached voice and pinned Transformers.js 3.8.1 CPU/WASM. Stage phoneme-token-to-waveform inference in three browser engines; retain actual WAV artifacts, check finite non-silent waveform, distinct-input response, sample rate, duration and private egress. Tokens are fixed engineering fixtures drawn from publisher example, not a phonemizer. This is deliberately a component qualification: general text-to-phoneme processing, speech intelligibility, pronunciation, voice-specific rights, upstream notices, physical devices, workspace integration and end-to-end TTS remain unverified. No production exposure or redistribution approval. Keep separate from full model milestone until complete.


### Kokoro isolated acoustic component acceptance and workspace regression audit

Exact head `ca7bee7fc4f48470221c399a3f1ba15d9ea7e15f`, [acoustic run 47621834066](https://github.com/jbmeadows26/Model-Gateway/actions/runs/47621834066): Firefox 145994434657, Chromium 145994434781 and WebKit 145994434800 each produced non-silent 24 kHz waveforms of 40,800 and 78,600 samples, distinct output digests for distinct token inputs, and zero observed private-phase outbound requests. All six acoustic fixtures passed. Full text-to-speech, phonemizer, intelligibility, physical device and redistribution acceptance remain outstanding.

The same head's [workspace regression run 47621834086](https://github.com/jbmeadows26/Model-Gateway/actions/runs/47621834086) failed in Chromium job 145994435173 after 18 successful checks, including native reviewer failure and withheld deliverable. Failure was `QuotaExceededError` restoring the intentionally removed WASM cache entry, not Kokoro inference, model accuracy, or a demonstrated production defect. The existing test retained a cache-backed Response across deletion and subsequent restore. Exact cause of quota exhaustion is not established. Corrective test changes use a fresh disk-backed Chromium profile (standard browser quotas, no injected quota or model data), capture storage estimates, snapshot the genuine cached WASM bytes before removal, and verify byte length and SHA-256 after restoring. Restoration failure remains fatal with quota diagnostics. Existing fault injection, native failure assertions, recovery, all subsequent checks and offline constraints remain binding; do not retry a quota error or declare success based on a partial run. WebKit retains its fresh temporary context. Full regression verification pending.


### Workspace restoration regression and Qwen3 coding-only qualification

Exact repair head `c4f510a7eca738aab49f463ec0e7249f4f20d477`, [workspace run 47623444968](https://github.com/jbmeadows26/Model-Gateway/actions/runs/47623444968): all 12 workflows passed. Chromium job 145999475392 and WebKit 145999475588 each passed 28 checks, including restoring the exact 21,596,019-byte WASM artifact with SHA-256 c46655e8a94afc45338d4cb2b840475f88e5012d524509916e505079c00bfa39, complete native recovery and zero outbound private requests. Chromium fresh disk-backed profile cleanup completed. The historical quota failure's exact mechanism remains unproven.

Next qualification: separate Qwen3 0.6B coding-role experiment, using the exact previously verified ONNX q8 graph, model revision, runtime, hard non-thinking template and 96-token ceiling. The existing rejected general-purpose gate and its quarantine remain unchanged. Three previously frozen coding cases plus six new engineering-authored coding cases, no generated-code execution; strict single-function static grading and negative grader tests. Three browser engines and genuine offline worker output required. No claim of independent review (Qwen lineage), independent benchmark, natural completion, general-purpose acceptance, production activation or distribution approval. Do not count a failed candidate or simply a passing capture as a qualified model.


### Qwen3 coding-only initial acceptance

Exact head `03fdd491ebd660fd2186bbe95ade5270733ae2e7`, [run 47624198410](https://github.com/jbmeadows26/Model-Gateway/actions/runs/47624198410): Firefox 146001835316, WebKit 146001835515, Chromium 146001835563 each passed all nine frozen coding cases (27/27 executions; six new cases per engine), no outbound requests. All 13 workflows passed. Strict static grading of narrow functions only, not generated-code execution, natural completion, physical device or production acceptance. General-purpose rejection remains binding; Qwen3 cannot be an independent reviewer of Qwen2.5 Coder.

### E5 Small v2 private retrieval qualification

[Conversion revision 02af79985278377e65c724a76275707cb0333c70](https://huggingface.co/Xenova/e5-small-v2/tree/02af79985278377e65c724a76275707cb0333c70), [upstream licensing revision ffb93f3bd4047442299a41ebb6fa998a38507c52](https://huggingface.co/intfloat/e5-small-v2/tree/ffb93f3bd4047442299a41ebb6fa998a38507c52). Original model declares MIT; conversion card documents lineage but does not separately declare a license. Exact q8 graph digest `7d9092cb25f2bd1c023b7e8d2aa459044a02030ac880e5a59fdaf27af69f1ded`, approximately 34 MB. Require pinned conversion and upstream metadata, real hash-verified installation, prefix-specific query/passage encoding, normalized 384-dimensional vectors, top-ranked correct passage on three new engineering-authored fixtures in all three browsers, zero outbound requests. This adds a second retrieval candidate, not an independent code reviewer. Full notice, conversion redistribution, broad ranking accuracy, physical-device and workspace acceptance remain pending. No production activation.

Higher-memory candidate screening: Granite 4.0 1B published q4 external data ~1.78 GB; AMD OLMo 1B SFT published q4 graph ~1.08 GB and q4f16 ~810 MB. All exceed the current 700 MB per-artifact cap. Do not silently relax the lightweight storage contract. Independent review remains blocked pending a separate runtime/storage qualification.


### E5 Small v2 initial retrieval acceptance

Exact head `2397335537eb3117720a2b117b2425b2bfc3f54c`, [run 47625171430](https://github.com/jbmeadows26/Model-Gateway/actions/runs/47625171430): Firefox 146004897285, WebKit 146004897452, Chromium 146004897462 each passed all three ranked retrieval fixtures (9/9 executions), with zero private-phase outbound requests. All 14 workflows passed. Preliminary isolated retrieval only; no production activation or broad accuracy certification.

### Moonshine Tiny speech recognition qualification

[Exact conversion revision a6da1241cd305dcd64eab1edbd615f2bb9aabb95](https://huggingface.co/onnx-community/moonshine-tiny-ONNX/commit/a6da1241cd305dcd64eab1edbd615f2bb9aabb95) declares MIT; [upstream licensing revision 390624ed33d594443aa4aa221f5b9f283b545b5a](https://huggingface.co/moonshine-ai/moonshine-tiny/commit/390624ed33d594443aa4aa221f5b9f283b545b5a) declares MIT. Conversion card cites the prior UsefulSensors model namespace. The exact selected encoder (7,937,661 bytes, SHA-256 c6fc4b7bc5af75c0591fd157a1f3829b533d18e9769a888fd95a62e470dd4f4a) and merged decoder (20,243,286 bytes, SHA-256 eed87831c3a6103534aae7d47a5d485025c659a1323901513961c39fe8a1a367) are documented in the publisher commit. Reuse actual local WAV decoding, pinned Transformers.js 3.8.1, 16 kHz PCM, previously frozen public speech fixture, maximum normalized word error rate 20%, invalid audio rejection and all three browser engines. This is a separate speech model family, not independent code review. One recording is smoke-test evidence only. Notice compliance, physical devices, workspace integration and broad ASR quality remain outstanding. No production activation.


### Moonshine Tiny isolated acceptance

Exact head `8983282441f238a5a1b9c599d69913189e36cd29`, [run 47626478621](https://github.com/jbmeadows26/Model-Gateway/actions/runs/47626478621): Firefox 146008979697, WebKit 146008979880, Chromium 146008979921 each achieved normalized WER 0 on the same 11-second public recording, rejected invalid audio and observed zero outbound private requests. All 15 workflows passed. One-recording functional evidence only; no broad accuracy or production approval.

### Granite 1B desktop-class independent-review candidate

[Exact conversion revision bfae914fa7af57f5937006bbb105cdb16c02219b](https://huggingface.co/onnx-community/granite-4.0-1b-ONNX-web/commit/bfae914fa7af57f5937006bbb105cdb16c02219b) declares Apache-2.0. [IBM upstream license card f58fe88571d0c75602b35a9a75f6beebe095c52b](https://huggingface.co/ibm-granite/granite-4.0-1b/commit/f58fe88571d0c75602b35a9a75f6beebe095c52b) declares Apache-2.0. Published q4 graph 389,658 bytes, SHA-256 4e125c4855f430c70581f457d6d5d21803dca366b628cf8931b9708c480e0523; external weight data 1,781,145,600 bytes, SHA-256 3d32a0c75d82304bacf353b2c531e2dbb958e51286cfb426123e6d4918a9a92c. Separate generated desktop lab raises its cache reconstruction bound only to 1.8 billion bytes and only allows the single exact external artifact beyond the ordinary 700 MB bound. Shared/mobile code and storage caps are unchanged. Actual fresh disk-backed Chromium profile, mandatory real free quota with 20% headroom, genuine verified download, chunked cache, CPU/WASM q4 inference, strict frozen general and review fixtures, zero private outbound requests, profile cleanup. No relaxed quality gates, retries for correctness, or promotion of rejected Granite 350M. This is intentionally desktop-only: full-file buffering and ONNX runtime memory ceilings may block inference even with sufficient storage; no claim of streaming installation, physical-device compatibility or independent review until evidence exists. WebKit and Firefox large-model acceptance explicitly outstanding. Redistribution and workspace integration remain pending. No production activation.


### Kokoro dictionary-backed English text-to-speech qualification

User requested parity with other isolated functional candidates. Preserve prior acoustic workflow and model/voice digests. Standard phonemizer npm wrapper declares Apache-2.0 but includes GPL eSpeak NG; do not bundle it into this candidate. Instead use [Carnegie Mellon Pronouncing Dictionary exact revision 74790861f652b15e4ac49015a90074ad62a27690](https://github.com/cmusphinx/cmudict/commit/74790861f652b15e4ac49015a90074ad62a27690), dictionary Git blob 2c0411740cce3e2026a80b90b650d5f6a7258164 and license Git blob 81a0ae8ec00962d2ccce9f93c1dcb17d3cb57abb. Verify both during build, include license unmodified, verify cached dictionary SHA-256 before synthesis; locally convert ARPAbet into Kokoro's documented American English symbol alphabet and exact pinned tokenizer vocabulary. No GPL dependency, remote fallback, hardcoded fixture pronunciations or silent unknown-word removal. First listed pronunciation only; bounded English dictionary input, no number expansion, general out-of-vocabulary fallback or contextual homograph disambiguation. These restrictions must be visible in UI. Actual native WAV synthesis, local playback controls, byte-exact browser download, invalid text rejection, and independent offline Whisper transcription of both exported WAVs with frozen maximum WER 20% across Chromium/WebKit/Firefox. Existing acoustic test remains binding. Two sentences establish limited end-to-end functional scope, not full English pronunciation quality or broad multilingual TTS. Full notice, voice rights, physical-device and workspace integration remain pending; no production approval. Count only after all three engines and independent transcription gates pass.


### Kokoro end-to-end first attempt and correction; Granite 1B disposition

Exact failed head `b4195a2e00d13343d56327db953c27acac47a736`, [Kokoro TTS run 47629275507](https://github.com/jbmeadows26/Model-Gateway/actions/runs/47629275507). Chromium 146017802158 and WebKit 146017802241 passed text-to-WAV generation, UI export, invalid text checks and independent Whisper transcription (WER 0 on both sentences in each engine). Firefox 146017802210 generated and exported both WAV files but failed invalid-text checks with generic local runtime unavailable error; independent transcription was not reached. Existing candidate terminated its module worker on all errors, including expected dictionary rejections; this is a plausible offline worker restart failure mechanism, not conclusively established. Move validation before native acoustic model load, explicitly distinguish expected input rejection from fatal runtime errors, preserve the worker on expected rejection, retain exact error assertions, assert no worker termination and require subsequent actual offline speech with the original waveform digest. No relaxed WER or offline gate. All three engines must pass before milestone credit.

Granite 1B [run 47629275411](https://github.com/jbmeadows26/Model-Gateway/actions/runs/47629275411) demonstrated successful desktop installation and genuine native inference but failed review conformance (3/3 general; 4/6 review; two incorrect rejection decisions). See private-reviewer-disposition.md for rejection and preserved strict opt-in retest. Desktop storage feasibility is evidence only; no independent reviewer or production approval. Routine PR quarantine contract must not be interpreted as a model pass.


### Kokoro end-to-end initial functional acceptance

Exact head `93b16065fbd6b0cdcff0b2b82f3270c86a7b200d`, [run 47630029727](https://github.com/jbmeadows26/Model-Gateway/actions/runs/47630029727): WebKit 146020198696, Chromium 146020198979 and Firefox 146020198983 each passed both text-to-WAV fixtures, exact UI WAV export, two explicit input rejections without worker termination, digest-identical offline recovery and independent Whisper transcription at normalized WER 0 on both exported utterances. Zero observed private outbound requests. All 17 workflows passed (including rejected-model quarantine contracts, not reviewer passes). Initial bounded dictionary-English functional acceptance; numbers, out-of-dictionary words, broad pronunciation evaluation, physical devices, redistribution and workspace integration remain outstanding.

### AMD OLMo 1B SFT desktop reviewer qualification

[ONNX revision 011b675f1f6ec6e8f96dea341ae0e5f69305d548](https://huggingface.co/onnx-community/AMD-OLMo-1B-SFT/commit/011b675f1f6ec6e8f96dea341ae0e5f69305d548), [AMD upstream card revision 228e18a8172beabcce6a0e686ac084cede5820fc](https://huggingface.co/amd/AMD-OLMo-1B-SFT/commit/228e18a8172beabcce6a0e686ac084cede5820fc), Apache-2.0 upstream and documented conversion lineage (no separate conversion license declaration). [Published q4 graph pointer](https://huggingface.co/onnx-community/AMD-OLMo-1B-SFT/raw/011b675f1f6ec6e8f96dea341ae0e5f69305d548/onnx/model_q4.onnx): 1,083,524,767 bytes, SHA-256 7dfa87ed30fe8c72a35cc1a6b0c1511e1b4d20991f3c804fe2d0744b28cb0916. AMD documents independent pretraining and instruction tuning including Code-Feedback data. Reuse the proven isolated desktop storage profile, only allow the exact q4 graph beyond 700 MB, candidate-local reconstruction bound 1.1 GB, 20% verified quota headroom, publisher's raw instruction template (using pinned tokenizer EOS before user role, no duplicate special tokens), CPU/WASM and unchanged 48-token strict nine-fixture general/review test. No production activation, no mobile cap changes, no claims of independent review until qualification passes. Prior Granite rejections remain binding. Exact conversion distribution notices and physical device qualification remain pending.


### AMD OLMo 1B result and rejection

Exact head `b2cbacae8a112fa8e9e4651a7df728a1943b79ee`, [run 47684057310](https://github.com/jbmeadows26/Model-Gateway/actions/runs/47684057310), job 146191489903. All 17 other workflows passed; OLMo alone failed strict quality. Verified consented installation, genuine offline inference and zero private outbound requests; 0/3 general and 0/6 strict review conformance, with genuine incorrect rejection of three valid implementations. No runtime repair indicated by these logs. Exact configuration rejected; preserve strict explicit requalification and mandatory routine isolation test. See private-reviewer-disposition.md for detailed evidence. No promotion, no change to the ten previously functionally qualified models, no production activation. Independent review and broader release acceptance remain outstanding.


### OLMo isolation regression and Phi-3 Mini desktop qualification

Exact head `324db284b53255a747c46499518d6697b8ac4bd9`: 18/18 workflows passed including [OLMo isolation run 47685883300](https://github.com/jbmeadows26/Model-Gateway/actions/runs/47685883300). Rejected OLMo and Granite models remain excluded. No change to the ten preliminary isolated functional models; this is not production readiness.

Next candidate: Microsoft Phi-3 Mini 4K Instruct, 3.8B parameters, [upstream revision f39ac1d28e925b323eae81227eaba4464caced4e](https://huggingface.co/microsoft/Phi-3-mini-4k-instruct/tree/f39ac1d28e925b323eae81227eaba4464caced4e), MIT license text checked, [exact ONNX conversion commit bad8b0b465dd9ba636cb5a3acc45a8e95a840b5e](https://huggingface.co/onnx-community/Phi-3-mini-4k-instruct-ONNX/commit/bad8b0b465dd9ba636cb5a3acc45a8e95a840b5e) with published q4 external-data pointers (graph 296,165 bytes, first shard 2,095,067,136 bytes, second shard 627,793,920 bytes; SHA-256 pinned individually). Conversion lacks verified separate redistribution grant; no publication. This is a materially larger distinct model family, not a retry of rejected 1B configurations. Dedicated Chromium desktop candidate only, per-artifact exception restricted to exact first shard, generated isolated cache bound 2.1 GB and total model cap 2.75 GB; regular mobile 700 MB cap untouched. Actual consented downloads, integrity checks, 20% storage headroom, two external-data shards, pinned 3.8.1 CPU/WASM, publisher role template, deterministic 48-token ceiling, unchanged strict nine-fixture quality gate, no hosted fallback. WASM address space, memory pressure, installation latency and exact runtime graph support may block this experiment. No claim of actual inference, reviewer qualification, mobile support, production approval or commercial redistribution pending evidence. Full independent reviewer blocker remains.


### Phi-3 Mini result and rejection

Exact head `039c2e6face2920e8606f539be7aefa82c202992`, [run 47687161693](https://github.com/jbmeadows26/Model-Gateway/actions/runs/47687161693), job 146201189202. All 18 other workflows passed. Phi-3 verified real desktop Chromium installation of 2,725,543,811 bytes and offline output, zero observed outbound requests, strict general 3/3 and review 4/6. Boundary response had correct decision but extra punctuation; valid negative predicate was incorrectly rejected. Preserve the frozen gate and explicit strict requalification; routine isolation contract is not quality acceptance. No promotion or milestone credit; independent review, conversion redistribution clearance, natural completion and device acceptance remain outstanding. See private-reviewer-disposition.md.


### Bonsai 2 2B — isolated WebGPU execution path

Phi-3 rejection isolation exact head `f1578101e1d35c5b9c8a2af6acf5966ecbd186db`: 19/19 workflows passed; [isolation run 47688298116](https://github.com/jbmeadows26/Model-Gateway/actions/runs/47688298116). No reviewer promotion.

New candidate: [PrismML Ternary Bonsai 2 2B PTQ1_0](https://huggingface.co/prism-ml/Ternary-Bonsai-2-2B-gguf/tree/a6032a5089ac27e96be3a80c7b42d1ad0bd89887), Apache 2.0 declared, approximately 429 MB, published SHA-256 `36061ad406df8a4903a6db005be350c50fabfaf717f9ef0acf4b76adcd9929fa`. [Publisher Talk engine](https://github.com/PrismML-Eng/Talk/tree/471fdf7fbf60ad1aaab410e6233c98c273251b95), exact kernels.ts git blob `d908f83d4e9812cebba183aed5854e8ced1342d5`. Only standalone kernel source is compiled, not the Talk UI, optional lookup server or voice components. Pinned license and notices captured for both; no redistribution approval. Browser consented installation, 20% headroom, SHA-256 verification, offline reload, cache re-verification, strict six general fixtures (three new), EOS completion and no external inference. Chromium software WebGPU evaluation only; cannot establish physical GPU performance or Safari/Firefox support. Qwen-derived lineage: not independent Qwen reviewer. No production exposure, spend, milestone credit or acceptance pending actual results. WebGPU adapter/limits, kernel compatibility and runtime speed remain risks; no fake GPU/inference fallback or weaker gate.


### Bonsai 2B strict general disposition — December 6, 2026

Exact head b2cf7510a44007a6a4a989bfa0885f13ae321c7f, [run 47689683669](https://github.com/jbmeadows26/Model-Gateway/actions/runs/47689683669), job 146209068862, artifact 16005028228. All 19 other workflows passed. Artifact revision a6032a5089ac27e96be3a80c7b42d1ad0bd89887, 429,183,456 bytes. Verified source, licenses, notices, model integrity, consented installation, offline reload and genuine Chromium software WebGPU inference. All six cases reached native EOS; zero observed outbound requests. Result: 5/6 strict general. Arithmetic expected 13; output 8 + 5 = 13 followed by 13 (correct numerical content, nonconforming format). SwiftShader generation ~0.296–0.305 tokens/s, TTFT ~69–126 seconds; not physical GPU or mobile performance evidence. Reject exact configuration for promotion, preserve original tests and evidence, routine PR isolation only, explicit strict requalification after substantive change. No parser, fixtures, mobile limits or inventory changes. No portfolio credit; 10/20 remains. Independent review, physical GPU and cross-browser performance, wider accuracy and redistribution clearance remain outstanding.


### Gemma 4 E2B — isolated LiteRT-LM browser qualification

Bonsai isolation exact head 85980112e0ea741e7027f6cf5eb37fb998e07b2b: 20/20 workflows passed, [isolation run 47695056600](https://github.com/jbmeadows26/Model-Gateway/actions/runs/47695056600); no model promotion. New independent-family candidate: [Gemma 4 E2B GPU artifact](https://huggingface.co/litert-community/gemma-4-E2B-it-litert-lm/blob/cccc664ea93091c52eeb7867ad4e5466357e14f3/gemma-4-E2B-it-gpu.litertlm), declared Apache 2.0, 2,340,870,772 bytes, SHA-256 d3cfec6ae2e027a994e51366d44dbf522ec7531a4a35fbbfcd3e9cc9b927afc1, pinned npm @litert-lm/core 0.20.1. [Official browser API](https://developers.google.com/edge/litert-lm/js) supports ReadableStream and local WASM assets. Host verifies full published hash before serving individually hashed 16 MiB chunks; consented browser install with headroom, chunk re-verification, offline reload, private local WebGPU execution, unchanged nine strict general/review cases plus two new review cases, no external inference. Dedicated Chromium software-WebGPU desktop experiment; mobile limits unchanged. SDK preview/runtime dependencies, actual performance, storage, natural completion (not inferred from sendMessage), final redistribution clearance and physical-browser qualification remain unverified. No milestone credit or reviewer promotion; no production exposure or paid inference. No gated access bypass.


### Gemma 4 E2B initialization audit and corrective experiment

Exact head 2c7ceca0bd564e072341e17f7fa73bcafbed387a, [run 47696362999](https://github.com/jbmeadows26/Model-Gateway/actions/runs/47696362999), job 146230148578, artifact 16006708993. Pinned runtime staging, whole-model SHA-256 and all 140 chunks installed successfully. Failure before first fixture: Incomplete model stream consumption after Engine.create returned. No inference, quality, or physical-device conclusion. [SDK stream source](https://github.com/google-ai-edge/LiteRT-LM/blob/v0.20.1/js/packages/core/src/stream_utils.ts) and [Blob wrapper](https://github.com/google-ai-edge/LiteRT-LM/blob/v0.20.1/js/packages/core/src/blob_data_stream_wrapper.ts) document random-access reads; total stream bytes pulled by engine creation are not equivalent to model integrity. [Model input source](https://github.com/google-ai-edge/LiteRT-LM/blob/v0.20.1/js/packages/core/src/model_input.ts) identifies -gpu.litertlm as GPU_ARTISAN. Corrective experiment uses OPFS file written in verified 16 MiB chunks, abort/removal on partial writes, complete file size and per-chunk rehash after installation and again offline, then passes the verified File snapshot via SDK random-access Blob interface. No whole-file JS array buffer, no weakening of full integrity or headroom requirements. Assert resolved GPU_ARTISAN backend; record complete offline verification separately from engine init and actual outputs; retain all 11 strict fixtures, no external requests, no model promotion. Enable benchmark collection and handle the documented string or text-part message formats without normalizing answers. New runtime compatibility, storage support, actual reviewer accuracy, natural completion and physical-device acceptance still unverified. No mobile cap changes, production deployment or inference spend.
