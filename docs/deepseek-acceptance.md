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

## Threshold derivation and exact-head evidence
The 96-token fixture cap yields at most 95 inter-token intervals after the first token. At the minimum 2 tokens/s this is 47.5 s. The 75 s end-to-end TTFT ceiling already includes the 60 s load allowance (do not add load twice), leaving 27.5 s for post-generation/other overhead: 75 + 47.5 + 27.5 = 150 s. The 2 tokens/s floor is an engineering screening choice, not a human usability standard; 1.9 fails v1 even if the total duration passes. Any change must be prospectively reviewed and tested on a new head. No retrospective reinterpretation.

Evidence ledger (completed 2026-12-04):
- 14d403565de6193c6674be4038d84dc02a0afa7e: Chromium offline inference passed; performance thresholds not yet enforced. Run 47372396105.
- 51e80efb9607f25c6f7e9d14287045ac415763fd: Chromium actual installation, pinned-source/hash assertions, offline inference/reload, removal and both performance fixtures passed together. Run 47373107466, job 145180969206. CPU AMD EPYC 9V45 96-Core Processor, 4 logical CPUs exposed, 16,760,320,000 bytes RAM reported, Linux x64, Chromium 156.0.8078.4, persistent browser profile, single-threaded WASM. Initial load 4407.8 ms, TTFT 6045.9 ms, 96 tokens, 4.3261 tokens/s, total 28006.1 ms; offline reload load 4420.4 ms, TTFT 5946.9 ms, 96 tokens, 4.3023 tokens/s, total 28029 ms. Both reached the token cap; correctness and answer completion not certified. WebKit DeepSeek steps skipped. These are exact historical head results, not evidence for future commits.
- Next head: both engines require fresh actual-step evidence. Explicit one-time full-matrix qualification on the diversity PR is authorized as an engineering test choice; restore PR smoke-only policy after evidence review. No skipping WebKit or treating skipped steps as passing.

## WebKit decision point
WebKit remains mandatory for the advertised cross-browser release. Test the persistent profile under normal storage quota. If it fails, capture phase, quota, disk, and persistence evidence. Evaluate smaller compatible artifacts or an alternative storage backend only with measured evidence that it fits normal origin quotas; OPFS is not an exemption. Dropping WebKit, restricting device classes or adopting a native runtime changes product scope and requires owner approval. Do not weaken quota, bypass checks, or silently omit the engine.

## Redistribution accountability
Status: BLOCKED. Proposed accountable owner: repository/product owner (jbmeadows26), to designate an independent legal/license reviewer; no reviewer has accepted the assignment. Proposed target: 2026-12-07 for documented disposition (approve with conditions, reject, or explicitly extend with reason), not a promise of approval. Evidence required: exact conversion repository/revision, converter terms or documented grant, upstream MIT license and Qwen lineage/notice obligations, commercial distribution and caching implications, attribution/notice package and written approval. If unavailable, reject this artifact for redistribution or identify a legally cleared alternative. Until recorded approval, no public bundle, CDN, shared CI weight cache, or workspace activation. No engineering pass overrides this dependency.

## Full matrix evidence — ab6d024 (2026-12-04)
Run 47374265298: Chromium actual execution and both predeclared performance fixtures passed on exact head; job 145185069224. AMD EPYC 7763, 4 logical CPUs, 16,760,320,000 bytes RAM, Chromium 156.0.8078.4. Initial load 6267.3 ms, TTFT 8627.2 ms, 96 tokens, 2.9727 tok/s, total 40585.6 ms; reload load 6390.1 ms, TTFT 8590.3 ms, 96 tokens, 3.0535 tok/s, total 39703.7 ms. Both hit token cap; no completed-answer claim. Prior EPYC 9V45 throughput is not a consumer guarantee; variation across CI hosts is itself observable. Total response time had substantial slack; throughput is the nearer threshold, not mathematically the only binding constraint for all possible runs.
WebKit job 145185069621: storage preflight FAILED before any model download; persistence false, quota 1,048,576,000 B, used 22,547,233 B, free 1,026,028,767 B, package 1,854,493,224 B, required with margin 2,225,391,869 B (rounded up). Intel Xeon 6975P-C, WebKit 27.2. Disk-backed profile did not repair WebKit. Inference untested. The full workflow failed. SmolLM2 and Qwen both engines passed. No transitive claim for subsequent commits.

## Separate reasoning gate
Keep 96-token performance fixtures unchanged. Explicitly record budget exhaustion; reaching the cap is conservatively incomplete even if a final-looking number appears. A separate localhost-only 256-token evaluation uses the same installed artifact offline and requires each of two arithmetic fixtures to stop before the cap, have no unclosed reasoning marker, and end in an exact FINAL: integer matching the expected result. A stop before the cap is not independent proof of EOS or general reasoning quality. Both must pass; preserve performance evidence independently. This is a proposed minimal correctness screen, not broad model quality certification.

## WebKit decision and review milestones
Confirmed normal-quota failure: no blind retries. Restore routine PR Chromium smoke and manual full matrix; skipped WebKit is not a pass or a waiver. A new WebKit candidate must fit measured normal free quota including 20% headroom (approximately 855 MB total package in this runner). Existing q8 package fails; even the previously qualified 1.369 GB q4f16 weight alone is too large. Evaluate smaller compatible artifacts with independent provenance, license and exact runtime tests; alternate storage or origin strategy only if normal allocation is demonstrated without bypass. Any removal of WebKit, native-runtime requirement or restricted device scope requires product owner approval. No automatic fallback.
Proposed reviewer assignment milestone: 2026-12-05; status unassigned. Disposition target 2026-12-07; status blocked until assigned and written disposition issued. Dates are proposed, not reviewer commitments. Owner to designate independent qualified reviewer. No shared weight cache or public activation.
