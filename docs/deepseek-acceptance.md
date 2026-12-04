# DeepSeek acceptance — release blocked
Exact conversion: onnx-community/DeepSeek-R1-Distill-Qwen-1.5B-ONNX @ 90c5edf28c2538b20f85a3c83e6413810b7579ee.
CPU q8 artifact: onnx/model_quantized.onnx, 1,845,367,473 bytes, SHA-256 15dd5ad2182a32e1bdffa4e2855d535ca5fd0d60b6ece5e673d104d10f8038af.
Upstream: deepseek-ai/DeepSeek-R1-Distill-Qwen-1.5B @ ad9f0ae0864d7fbcd1cd905e3c6c5b069cc8b562 (MIT license evidence). Conversion repository did not independently declare a license in the candidate audit.

## Mandatory gates
- [ ] Exact revision API identity, independently pinned weight digest, actual downloaded bytes and source URLs verified on current CI head.
- [ ] Exact conversion lineage, applicable license/notice and commercial redistribution permission independently reviewed. No CDN, mirrors, shared CI weight cache, public deployment or workspace activation before approval. Direct upstream download on localhost for isolated evaluation only. No weight files in CI artifacts.
- [ ] Real offline inference and offline reload on Chromium and WebKit, with normal browser quota enforcement and removal. PR runs Chromium smoke; manual full workflow includes WebKit. Skipped WebKit is NOT a pass.
- [ ] Record cold load, first generated token, generated token count, decode tokens/sec and total duration; reference CPU, RAM, browser version. Hosted runner is a baseline, not phone certification.
- [ ] Review raw fixture outputs against expected arithmetic results; speed and correctness thresholds must be approved before usability sign-off. A nonempty answer is not a correctness pass.
- [ ] Integrate into unified workspace only after isolated execution and redistribution approval; verify selection, cancellation, isolation, removal and independent multi-model workflows. Workspace integration is a prerequisite for final release acceptance, not isolated QA.
- [ ] Confirm physical-device suitability and zero additional paid inference spend.

Prior failure: Chromium quota exceeded; ephemeral WebKit insufficient storage. Persistent test profile is an experiment, not a bypass or demonstrated repair. No shared CI weight cache until redistribution review closes.
