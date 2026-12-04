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

## Predeclared performance gates (v1)
Scope: Ubuntu Linux x64 GitHub-hosted standard runner, CPU/WASM single thread, exact pinned Playwright engine and model; record actual CPU model, logical CPUs and memory on each run. Reference is a CI desktop-class proxy only. A physical laptop/mobile claim requires separate reference hardware and results. Proposed minimum evaluation bar, not a claim of good consumer UX:
- cold model load <= 60,000 ms
- end-to-end first generated token <= 75,000 ms
- decode >= 2 generated tokens/second (at least 2 generated tokens; no prompt tokens)
- total response <= 150,000 ms per fixture
Both offline fixtures must meet every threshold. Preserve technical execution evidence even if performance gate fails. Raw arithmetic outputs still require correctness review. Thresholds are fixed before the next test and may not be retroactively changed to pass.

## Storage mechanism and timeout
CacheStorage, IndexedDB and OPFS share origin quota; persistent storage protects against eviction but does not guarantee expanded quota. Disk-backed profile differs from ephemeral context; it is not a quota exemption. Retain ordinary persistence request and quota preflight, record estimate and actual failures. Chromium persistent-profile run 47372396105 passed actual offline execution; DeepSeek WebKit was skipped, not passed. If normal quota fails on a target device, do not install or advertise readiness; assess smaller compatible artifacts or a separately approved native runtime. No quota bypass.
DeepSeek installation deadline 12 minutes; independent harness ceiling 13 minutes; capture failure code, exact phase, elapsed time, artifact path and completed download throughput. Distinguish install_timeout, storage_quota, cancellation, transport, integrity and storage errors. The deadline bounds network operations; a noninterruptible browser digest or storage API can still require harness timeout.
Redistribution approval remains a hard dependency of workspace activation and acceptance; do not cache or mirror weights in CI or publish the experimental bundle.
Sources: https://developer.mozilla.org/en-US/docs/Web/API/Storage_API/Storage_quotas_and_eviction_criteria ; https://webkit.org/blog/14403/updates-to-storage-policy/
