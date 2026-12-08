# Specialist-first qualification queue — 2026-12-07

Consolidated owner candidate lists. Mandatory gates: exact Apache-2.0/MIT upstream and conversion declaration and notice/redistribution review, per-artifact <700,000,000 bytes, selected-package total footprint documented (prefer <700 MB for Tier 1), 20% storage headroom, q8 CPU/WASM Transformers.js 3.8.1, exact revision and hashes, actual offline tests on Chromium/WebKit/Firefox, no paid inference or external requests during private execution. Strict task conformance is a pass/fail gate, not a weighted score that can offset failure. Record checkpoint ancestry and verified hashes; organization/re-export alone is not independent lineage. No production activation or physical-device certification inferred from CI. Candidates remain unqualified until evidence.

## Active first specialist
- Moonshine Base: upstream MIT at 7a73d8d55ac0ba2ef3ae761593f6784b51f96dcf, conversion MIT at b1e9b6aae3c3c7298f10c3798393fdf38e8fbbad, https://huggingface.co/onnx-community/moonshine-base-ONNX/commit/b1e9b6aae3c3c7298f10c3798393fdf38e8fbbad; published quantized encoder ~20.5 MB, merged decoder ~42.5 MB (publisher pointer claims, exact SHA-256 pins in builder, CI verification pending). Same architecture as Tiny, distinct checkpoint not independent family. Require same frozen JFK speech WER <=20%, real silence and tone output empty, malformed audio rejected without inference. No VAD substitution or prompt adjustment. New source/workflow only; existing gates untouched. Exact file sizes, metadata and downloaded hashes verified in CI; total candidate cap 80 MB. No syntax or native inference test completed at preparation.

## Consolidated queue (all other candidates require exact preflight)
P0 capability gaps: MiniLM MS MARCO cross-encoder and Qwen3 reranker (exact conversion license and supported architecture); PaddleOCR mobile detection+recognition, docTR, TrOCR printed, TinyDoc-VLM, H2O Mississippi (document controls, exact exports, lineage and licenses); SpeechT5 plus vocoder, Kitten TTS Nano, Piper (voice-specific license and native browser interface; do not infer weight license from runtime), Supertonic; NER, object detection and image classification candidates if useful to workspace.
P1 existing capability extension: Whisper Base/Small, language-specific Whisper fine-tunes, Moonshine streaming (new architecture compatibility), BGE Base, E5 Base, multilingual E5 Small, MiniLM, Arctic XS, GTE Small, mixedbread small, Jina v2 small, BGE-M3, Qwen3 Embedding, pplx embed, Granite R2 (external data), EmbeddingGemma 2 text-only (verify license and architecture), Nomic distilled candidate only if distinct published checkpoint exists. Already-qualified BGE Small, Nomic v1.5, SmolVLM 256M Instruct and Qwen3 0.6B cannot be counted again. Voice packs alone are not distinct models. Florence large and Cohere Transcribe higher-memory.
Tier 2/3 separately gated: Gemma 4 E4B prepared commit b36d3256d91990027aa310f7d2b24c786bfd7793 held outside active branch for specialist priority; Qwen2.5 Coder 1.5B/7B, Qwen3 1.7B+, Maincoder 1B, SmolLM3, Phi-4-mini-instruct, independent OLMo 2, Mistral 7B. Larger Qwen cannot independently review another Qwen. Do not assume new checkpoint inherits passed quality. Preserve higher-memory isolation. No custom-license Gemma 3, StarCoder2 OpenRAIL, DeepSeek Coder custom license, Llama, LFM2, CC-BY/NC translation or TTS unless explicitly authorized; no license relaxation. Gemma 4 exact checkpoint terms are distinct from Gemma 3. No unchanged retries of FLAN-T5, Qwen3.5 LiteRT, Ministral software GPU or prior rejected models. Model count remains 12/20, not all roles covered. Prioritize missing critical capability and diversity rather than padding count.

## Owner exclusion rule — no recycling failed candidates

Remove previously failed checkpoints/configurations from the forward queue, regardless of promising publisher benchmarks. Keep original failed evidence and strict isolation gates. No corrective reruns or substitutions under a different repository name unless explicitly reopened by the owner. Do not count a previously passed checkpoint again. Previously passed roles remain intact, while failed roles stay excluded.

| Excluded candidate or scope | Reason |
| --- | --- |
| FLAN-T5 Small general | 0/18 actual strict fixtures |
| Qwen2.5 0.5B Instruct general | 0/18 actual strict fixtures |
| Qwen3 0.6B general | Failed general conformance; existing coding-only pass retained |
| Qwen3.5 0.8B LiteRT-LM | Unsupported streaming LlmExecutorMetadata; no inference reached |
| SmolLM2 135M independent reviewer | Failed review; existing narrow general pass retained |
| SmolLM2 360M general/reviewer | 0/3 general, 0/6 review |
| TinyLlama tested configuration | Installation and strict quality failures |
| Granite 4.0 350M reviewer | Failed strict general/review fixtures |
| Granite 4.0 1B reviewer | 4/6 strict reviewer; no portfolio credit |
| AMD OLMo 1B SFT reviewer/general | 0/3 general, 0/6 review |
| Phi-3 Mini 4K Instruct reviewer | 4/6 review |
| Bonsai 2 2B tested configuration | 5/6 strict general; slow software GPU |
| Ministral 3 3B software GPU | First response ~75 minutes; remaining cases not completed |
| DeepSeek R1 Distill Qwen 1.5B tested strict configuration | Strict qualification unresolved; no pass or automatic retry |
| Gemma 4 E2B sound classification and arithmetic independent review | Failed role-specific gates; preserve existing qualified text/vision/ASR scopes |

Sources: docs/qa/private-reviewer-disposition.md; docs/qa/new-model-commercial-use-preflight.md; docs/qa/flan-t5-small-preflight.md; corrective queue #78 and exact run evidence. Distinct untested specialist checkpoints are eligible for preflight only, not automatic qualification; do not interpret this as authorizing re-tests of failed checkpoints or their re-exports. Defer even untested generalist successors until specialist gaps are addressed. Existing prior corrective assignments are not reopened.


## Qualification disposition update
- Moonshine Base passed 9/9 native fixtures (run 47888892355); distinct checkpoint, same family as Tiny.
- Whisper Base exact q8 configuration rejected: 3/9 native cases (run 47925970230, commit 044d0ad113808915bd3675c5ef41bcba246a2fa7). Speech WER 0%, but silence returned `you` and tone returned `(chiming)` on all browsers. Exclude from forward queue; no automatic retest or VAD substitution.
- All-MiniLM-L6-v2 passed 12/12 native retrieval cases (run 47926910843); distinct checkpoint, preliminary 14/20. Do not count again. Separate from untested MS MARCO reranker, whose engineering draft was rejected.
- SpeechT5 and KittenTTS Nano remain preflight holds, not native failures. Continue with untested specialist candidates after exact metadata/architecture preflight. Prioritize capability gaps over redundant embedding variants where feasible.

- BERT Base NER passed 12/12 native entity fixtures (run 47928047317), 3/3 browsers. Preliminary distinct portfolio 15/20. Narrow single-token English scope; no duplicate count. MiniLM integrated head 31/31 passed.

- Official MS MARCO MiniLM-L6-v2 cross-encoder passed 12/12 native ranking fixtures plus malformed-input controls across 3/3 browsers (run 47941397791). Distinct checkpoint from all-MiniLM-L6-v2 embedding model; previous Phi draft remains discarded. Official publisher artifact resolves conversion-license hold for this exact graph. Preliminary distinct portfolio 16/20. Prior BERT integrated head 32/32 passed.

- MiniLM L12 extractive QA exact q8 configuration rejected: 12/15 frozen exact-span cases (run 47957390118, commit e32a69740242c3e3ac8294a99d35f5b5d9845a72); opening-time answer included valid additional context but failed strict span contract. Preserve audit 7501440978; no rerun or threshold changes.
- Mozilla DocOrNot passed 12/12 actual native classification fixtures plus malformed-image controls across 3/3 browsers (run 47960268274). Preliminary distinct portfolio 17/20. Prior integrated head 33/33 passed.

- RT-DETRv2 R18 excluded following preflight failure: pinned card lacked explicit upstream checkpoint linkage (run 47968009892; audit 7502899096). No inference reached, no quality conclusion or retry.
- XLM-R language detection passed metadata-first gate and 18/18 native language cases across three browsers (run 47995983479). Preliminary distinct portfolio 18/20. Prior DocOrNot integrated head 34/34 passed.

- FA-SPEC-23 XLM-R expansion passed 60/60 native fixtures, all 20 declared labels, three engines, zero observed outbound (run 47997366651). Carry only the passing XLM-R test file, unchanged, into this prepared isolated patch. Horizon exact configuration rejected 39/42 (Indonesian misclassified Malay at 98.13% in every engine; Spanish 42.36% below frozen routing threshold; combined gate not reached). Exclude all Horizon implementation and routing changes. Independent QA request PR69 comment 7507754207; top-ten coverage remains 8/10 in qualified XLM-R scope.
- FA-SPEC-24 DeBERTa NLI passed 18/18 native fixtures, malformed pair rejection 3/3, three engines, zero observed outbound (run 47999684567). Preliminary 19/20 distinct checkpoints; original capability distribution, physical devices and release gates outstanding.

- FA-SPEC-25 corrected Prompt Injection Guard Small passed metadata and 24/24 actual native fixtures in three engines, verified installation, zero observed outbound (run 48001405885; exact isolated commit 7c759b2da1b2dd0406f96cca4da2d6083bd99028). Preliminary specialist portfolio 20/20 distinct checkpoints. This is numerical qualification only: original category allocation (including deferred TTS), two independent families per critical capability, top-ten language coverage, independent security review, physical-device acceptance, redistribution and integrated workspace/production gates are not satisfied by this count. Keep rejected Horizon language detector excluded. Do not start further unrelated candidate work automatically; preserve evidence and hand remaining acceptance gates to appropriate tracks.
