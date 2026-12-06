# Private reviewer qualification disposition

Decision: Neither SmolLM2 revision is qualified for independent code review. Keep the existing dual-model path experimental; do not present a response as verification or enable production reviewer promotion.

| Candidate | Exact model revision | General strict conformance | Review strict conformance | Disposition |
| --- | --- | --- | --- | --- |
| SmolLM2-135M-Instruct | 12fd25f77366fa6b3b4b768ec3050bf629380bac | 0/3 | 0/2 | Failed |
| SmolLM2-360M-Instruct | c38281e01d0c0b0c36eac2f5bcb5b51fa2e803fc | 0/3 | 0/6 | Rejected for replacement |

Evidence:
- Integrated baseline: commit 58d61cc85cac26dd98a8a927fe0dd830fcfc0fec, [run 47578362187](https://github.com/jbmeadows26/Model-Gateway/actions/runs/47578362187), Chromium job 145856862461 and WebKit job 145856862207.
- Isolated candidate: commit 9c28bc699a34f5c1837852b8504262a218a25545, [run 47579077368](https://github.com/jbmeadows26/Model-Gateway/actions/runs/47579077368), Chromium job 145859133883 and WebKit job 145859134051.

Both engines reproduced the same responses. The 360M candidate produced incorrect yes/no decisions on five of six review cases, and a correct lowercase/mixed-case response on the sixth that failed the exact requested format. These are engineering-authored strict conformance cases, not a comprehensive semantic benchmark. No native natural-completion or physical-device certification is established. Passing the capture job only means the evidence was collected, not that the reviewer passed. Qwen Coder's three coding cases do not establish independent review capability.

Promotion requires a different qualified model with exact pinned artifacts, documented license and independent model lineage from the developer model; frozen evaluation cases including false approvals and false rejections; separately assessed semantic correctness and instruction conformance; native completion evidence; physical-device resource testing; human approval. Do not relax existing failed fixtures, retry for correctness or promote the 360M candidate based on successful inference. No hosted fallback or additional spend.

## Alternate-family preflight — December 5, 2026

The current private runtime uses a strict per-artifact limit below 700,000,000 bytes and one quantized ONNX model file. Do not relax these limits without dedicated resource and integrity qualification.

| Candidate and pinned ONNX revision | Artifact finding | Disposition |
| --- | --- | --- |
| [TinyLlama 1.1B](https://huggingface.co/Xenova/TinyLlama-1.1B-Chat-v1.0/tree/051fa7637a9043acf3ac9fdb8a5270cf22b071f5/onnx) | 910 MB q4; 714 MB q4f16 | Exceeds current per-artifact bound |
| [Llama 3.2 1B Instruct](https://huggingface.co/onnx-community/Llama-3.2-1B-Instruct-ONNX/tree/c5b77c42b9a13105f54d55be507e1a65b5b8149b/onnx) | 1.66 GB q4; 1.07 GB q4f16 | Exceeds bound; Meta license review required |
| [Gemma 3 1B IT](https://huggingface.co/onnx-community/gemma-3-1b-it-ONNX/tree/a7fa005d133fd9fc99e78b812f450742ad37426d/onnx) | q4 external data 859 MB; q4f16 external data 763 MB | Exceeds bound; external-data and Gemma license review required |
| [LFM2-700M](https://huggingface.co/onnx-community/LFM2-700M-ONNX/tree/a8b19aef3942a9893da6b1e4b6e9a627921ed53d/onnx) | q4 graph plus 559 MB external-data file | Size plausible, but external-data verification and pinned runtime compatibility need work; LFM license review required. Upstream LFM2 card advises against programming-intensive tasks. Not an approved reviewer. |

These are metadata preflight observations, not native candidate execution results. No new candidate is promoted. The next reviewer qualification path is a separately scoped high-memory or compatible external-data runtime with verified artifact integrity, license clearance and a fresh independent benchmark. Continue existing offline workspace functional work independently while this blocker remains open. Zero paid inference or production activation.

## TinyLlama high-memory installation failure audit

Exact source commit: 80339677f5c0fad93b3031dee066eea8e621f2ca. [Functional run 47595576286](https://github.com/jbmeadows26/Model-Gateway/actions/runs/47595576286).

- Pinned model package: Xenova/TinyLlama-1.1B-Chat-v1.0, revision 051fa7637a9043acf3ac9fdb8a5270cf22b071f5, Q4 graph 909,644,834 bytes; total reviewed artifact bytes 911,490,451.
- Chromium job 145911649430: real installer storage write failed with "Quota exceeded." No native response.
- WebKit job 145911649492: real installer returned "Insufficient browser storage." No native response.
- Both hosts reported 16,464,277,504 bytes of RAM capacity. This does not establish available disk or browser origin quota. Neither failure establishes model accuracy, runtime RAM exhaustion, or a particular browser quota policy.
- Both preexisting dual-model functional suites passed all 28 checks. The candidate remains unqualified and cannot be promoted.

Corrective experiment: run the identical package in an empty disk-backed browser profile instead of a temporary context, preserve the installer quota preflight and all integrity checks, record real disk capacity and browser storage estimates before and after install, verify failed-install cleanup, and remove the evaluation profile afterward. The temporary-context quota hypothesis is not yet proven. Do not increase reported quotas artificially, seed model cache entries, reduce required headroom, or retry for correctness. If the disk-backed profile still cannot install, stop and reassess the model package/storage architecture rather than repeatedly rerunning the same failure.

## Final TinyLlama disposition — rejected, no promotion

Corrective experiment at exact commit 8ba2f566a563f65a63c1c19117550f670eecaa06, [functional run 47598353227](https://github.com/jbmeadows26/Model-Gateway/actions/runs/47598353227).

| Evidence | Chromium job 145920598313 | WebKit job 145920598151 |
| --- | --- | --- |
| Fresh persistent profile | Yes | Yes |
| Available filesystem bytes | 91,539,570,688 | 88,097,046,528 |
| Browser quota before install | 10,761,145,473 | 1,048,576,000 |
| Browser usage before install | 23,727,233 | 22,545,136 |
| Required bytes incl. 20% headroom | 1,093,788,542 | 1,093,788,542 |
| Installation | Verified (61 cache entries) | Denied (zero entries, cache removed) |
| Strict quality results | 0/3 general, 0/6 review | Not reached |
| External requests during private phase | None observed | None observed |
| Profile cleanup | Completed | Completed |

Chromium's successful installation after changing to a fresh disk-backed profile is evidence that the candidate can install in that specific environment; it does not prove a universal cause for the earlier quota write failure. WebKit's reported free origin quota (1,026,030,864 bytes) is smaller than the required 1,093,788,542 bytes. This is a verified preflight failure despite available disk capacity. Chromium approved the subtraction implementation as correct, approved an incorrect boundary check, and approved a constant result as a doubling function. The output capture passed but model conformance did not. Exact-output scoring did not separately evaluate semantic content, and natural completion was not verified.

**Decision: reject this exact TinyLlama revision/quantization/generation configuration for independent review; do not expose it as runnable.** Preserve both failed installation and failed quality evidence. No changes to model bytes, quota policies, headroom, generation settings, low-memory runtime, or approved model inventory. Stop repeating the rejected candidate in routine functional regression. The same exact test remains available only through an explicit workflow-dispatch investigation input and now fails strictly if any frozen quality fixture fails, even when every native output is captured. The default functional workflow does not qualify the rejected candidate, and a green default run must never be represented as TinyLlama or independent reviewer acceptance. No claim of a passed quality gate or release approval.

Next qualification requires a materially different candidate/configuration with credible coding ability, distinct lineage, pinned artifact and licensing evidence, sufficient actual storage and memory, separately scored semantic and format correctness, and independently reviewed held-out tests. The known failed 135M and 360M reviewers and blocked DeepSeek strict qualification remain unchanged. Qualified independent review is still a release blocker for that capability.


## Qwen3 compact and Granite Nano disposition — December 5, 2026

Exact audited head: `d4080c05a24f0ef8c5679db40df74d2fca60f720`. [Qwen3 strict run 47608845662](https://github.com/jbmeadows26/Model-Gateway/actions/runs/47608845662) and [Granite strict run 47608845716](https://github.com/jbmeadows26/Model-Gateway/actions/runs/47608845716). Both Chromium and WebKit installed verified weights and returned genuine offline worker responses; no outbound requests were recorded. Both engines returned identical strict fixture outcomes.

| Candidate configuration | Chromium / WebKit job IDs | General strict | Coding strict | Review strict | Disposition |
| --- | --- | --- | --- | --- | --- |
| Qwen3 0.6B ONNX q8, `558750086ed49d78cb701ed6fa85af33fd16453f`, Transformers.js 3.8.1, hard non-thinking, max 96 tokens | 145953613497 / 145953613699 | 1/3 each | 3/3 each | Not tested | General-purpose configuration rejected; coding-only lead remains unqualified |
| Granite 4.0 350M ONNX q4 external data, `62fc8f345c8aed0e1a28f856dc7e79b4cdb55cae`, Transformers.js 3.8.1, max 48 tokens | 145953613594 / 145953614504 | 2/3 each | Not tested | 2/6 each | Independent reviewer configuration rejected |

Qwen3: the documented hard non-thinking switch corrected the earlier thinking-text issue. Outputs on the two failed general fixtures were “The invoice code is **P82**.” and “The larger number is 29.”; correct content but not the requested exact output. All three frozen coding cases conformed, which is insufficient to qualify a coding model or demonstrate independent review. Granite returned “m” rather than “maple”, rejected three valid implementations, and returned “No” instead of the requested uppercase “NO” on one defective implementation. This is genuine review-quality failure, not merely formatting. Native natural completion, independent held-out quality, physical-device performance and exact distribution approvals remain unverified.

**Rejected candidate isolation:** preserve the strict failing evaluations and original evidence; do not mark either model as accepted, relax frozen fixtures, or continue automatic re-execution of the same failed configurations in every pull-request run. Explicit requalification remains available via the respective workflow-dispatch `requalify` input (subject to GitHub workflow availability). Default PR jobs verify quarantine policy and inspect active local build/staging entrypoints; skipped candidate jobs are not model-quality passes. Keep the existing required workspace and browser-local regression workflows unchanged. No candidate release waiver or production activation.

Further engineering: assess Qwen3 as a separate coding-role candidate using genuinely new held-out fixtures and natural completion; evaluate Granite 1B or another independent model instead of retrying the rejected 350M configuration. Prioritize distinct lineage and maintain zero-cost and privacy gates. Do not report a successful quarantine contract as model acceptance.


## Granite 4.0 1B desktop reviewer disposition

Exact head `b4195a2e00d13343d56327db953c27acac47a736`, [run 47629275411](https://github.com/jbmeadows26/Model-Gateway/actions/runs/47629275411), Chromium job 146017801763. Exact conversion revision `bfae914fa7af57f5937006bbb105cdb16c02219b`, q4 external-data, Transformers.js 3.8.1, 48-token ceiling. Actual verified installation (1,788,229,445 bytes), native offline output and zero outbound requests. General strict 3/3, review strict 4/6. Incorrectly answered NO on both valid first-item and negative-number implementations. This is genuine semantic review failure, not a storage/runtime error or formatting-only failure.

Reject this exact reviewer configuration. Retain the desktop storage/runtime feasibility evidence (not mobile or general-purpose approval). Preserve the original nine frozen fixtures, strict failure assertion and explicit workflow-dispatch requalification. Routine PR runs check rejection and entrypoint isolation only; a green quarantine contract is not model acceptance. Do not count Granite 1B toward the qualified portfolio. The next independent reviewer must use a different configuration or family with meaningful new evidence, not retry this failed configuration for correctness.


## AMD OLMo 1B SFT desktop reviewer disposition — December 6, 2026

Exact head `b2cbacae8a112fa8e9e4651a7df728a1943b79ee`, [run 47684057310](https://github.com/jbmeadows26/Model-Gateway/actions/runs/47684057310), Chromium job 146191489903. Exact ONNX revision `011b675f1f6ec6e8f96dea341ae0e5f69305d548`, q4 SHA-256 `7dfa87ed30fe8c72a35cc1a6b0c1511e1b4d20991f3c804fe2d0744b28cb0916`, Transformers.js 3.8.1, raw publisher-style instruction template, 48-token ceiling. Fresh disk-backed profile, verified install of 1,087,096,227 total model bytes (71 cache entries), 1,304,515,473 bytes required with headroom, real native output on all nine frozen cases and zero observed private outbound requests.

Strict conformance: 0/3 general; 0/6 review. Invoice and numeric comparison contained correct answers with extra prose; lowercase conversion did not supply the requested lowercase string. All six review responses began with a negative decision and failed exact YES/NO conformance. Three valid implementations (array length, first element, negative predicate) were incorrectly rejected; this is semantic failure, not just answer formatting. Some completions were visibly truncated; native natural completion was not established. Do not infer a quantified general semantic accuracy score from the strict fixture scorer.

Decision: reject the exact OLMo reviewer configuration, retain genuine desktop installation/runtime feasibility as separate evidence. Preserve every frozen test, raw response, model pin and fatal quality assertion. Routine PR runs enforce isolation; the original candidate evaluation remains available via explicit workflow dispatch with requalify=true (subject to workflow availability). No retries for correctness, no release authorization, no milestone credit, no changes to mobile caps or active model inventory. Independent-review acceptance remains a blocker. Next candidate should be materially different, with a verified publisher artifact, permissible licensing and credible review capability. Do not conflate a green isolation contract with a successful reviewer.


## Phi-3 Mini 4K desktop reviewer disposition — December 6, 2026

Exact head `039c2e6face2920e8606f539be7aefa82c202992`, [run 47687161693](https://github.com/jbmeadows26/Model-Gateway/actions/runs/47687161693), Chromium job 146201189202, [raw evidence artifact](https://github.com/jbmeadows26/Model-Gateway/actions/runs/47687161693/artifacts/16003906620). All 18 other workflows passed. Exact conversion revision `bad8b0b465dd9ba636cb5a3acc45a8e95a840b5e`, q4 external-data, Transformers.js 3.8.1, pinned Phi-3 instruction template, 48-token ceiling. Real verified install of 2,725,543,811 bytes, 174 cache entries, 3,270,652,574 bytes required with headroom, fresh persistent profile and successful cleanup. Actual offline outputs on all nine frozen cases; zero observed outbound requests.

Strict conformance: 3/3 general; 4/6 review. Boundary fixture returned ` NO.` instead of exact `NO` (correct decision, nonconforming format); negative-number fixture returned ` NO.` plus truncated explanation despite the valid implementation `n < 0` (incorrect initial decision, format failure). The existing binary scorer reports both nonconforming responses as unscored for binary decision; do not reclassify the strict results or claim a certified semantic score. Native natural completion was not verified. No storage/runtime failure indicated by this run.

Decision: reject this exact reviewer configuration; preserve the original strict test and raw evidence. Routine PR runs verify isolation and do not qualify the model. Explicit requalification remains possible via workflow dispatch with requalify=true, subject to workflow availability, only for substantive investigation. No changes to quality fixtures, mobile caps, active inventory, production or redistribution approval. The ten-model preliminary milestone remains unchanged. Seek a materially different model or runtime with credible independent review capability and held-out tests; do not repeat this configuration to obtain a passing result.
