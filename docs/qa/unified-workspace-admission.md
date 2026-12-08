# Unified multimodal workspace — #85 / parent #77

Baseline: #69 head 99896b6e807f4cb3ce6c2dc1d6af90510e5807e0. This increment is a pure admission boundary, not an integrated runtime or a new model qualification.

## Preregistered policy acceptance

Six contract tests must pass: valid text/image/audio envelopes with exact local identity; malformed/unsupported/oversized inputs; distinct discovery/qualification/license gates; exact local adapter and current workspace/browser/backend; installation integrity/offline availability; resource admission and cancellation. Zero hosted fallback. Metadata fixtures are not inference. Initial conservative caps: 1,000 text characters, 5 MiB PNG/JPEG, 10 MiB WAV. These are engineering envelope caps, not physical-device benchmarks, and adapter decoding and task-specific constraints still apply.

## Integration boundaries / outstanding

- Registry loader must establish evidence authenticity, expiry, scope, artifact identity, commercial redistribution, and exact workspace adapter verification; no fabricated qualified rows.
- Resource owner supplies atomic single-use admission leases, checks storage/memory and releases on completion/cancellation. This policy does not reserve resources.
- Adapter owner supplies byte validation, decode limits, verified initialization, worker lifecycle, actual outputs and cancellation. Revalidate at dispatch. Never use caller-provided evidence or input metadata as authority.
- Existing private dual-model preview is text only. Specialist isolated qualification does not prove workspace execution. DocOrNot workspace WebKit remains excluded pending primary-agent audit. No modifications to that branch or #69.
- PDF, complex documents, structured data, native video, general sound classification, arbitrary reasoning/review, and other tasks lacking verified workspace adapters remain unavailable. Accepted envelope types do not constitute runnable capabilities.
- Native text/image/audio/document acceptance across Chromium/WebKit/Firefox, offline and cancellation, attribution/export, unauthorized network checks, physical devices, and release acceptance remain outstanding. No inference expense or deployment.

## Increment 2: actual workspace evaluation (not production admission)

First policy workflow run 48129940790 at 77f7451 passed its policy job. New staging extends the existing QA-only dual-model workspace, not production or the DocOrNot branch. SmolVLM and Whisper manifests explicitly retain productionApproved:false and redistributionApproved:false; the new interface is evaluation-only, and never passes them through production admission. Same-origin online shell is required; offline caching, complete cross-tab installation/runtime resource integration and approval remain pending. The UI uses a shared busy guard, a single exclusive Web Lock (not a model-specific resource budget), verified model storage via existing verifier, strict input header/decoded limits, real dedicated workers and attributed output/export. Do not claim full resource settlement, network isolation or offline compatibility before evidence.

Pre-registered native gates: two frozen paired color fixtures and the exact pinned JFK recording with WER <=0.2, actual worker-output/UI equality, invalid WAV rejected before dispatch, explicit installer consent, no observed unauthorized outbound/API requests. Chromium/WebKit/Firefox each must execute all gates. Existing candidate weight/runtime pins and strict accuracy gates are unchanged. Report failures independently; no synthetic inference. Four additional byte-header tests use controlled non-inference fixtures only. Candidate scope/limits are deliberately narrow and not generalized vision or audio qualification. Cancellation UI implemented; native cancellation, recovery, offline and physical testing remain outstanding.

## Increment 3: corrective evidence

Exact de92650 run 48131488833: policy green; native Chromium 147719026951 and Firefox 147719026967 reached first real vision worker response then failed on an ambiguous UI selector (answer and metadata both matched). WebKit 147719026827 failed before dispatch with the inherited generic installed-model error after verified installer success. Correct selector to the direct answer-card pre, retaining exact output equality, all accuracy and network gates. Instrument staged verifier only to separate absent/unreadable/mismatched manifest and absent artifact; collect read-only cache presence, manifest byte hash, keys and controller before installer close and from workspace before dispatch/failure. No change to storage/integrity acceptance, runtime, model, or production. WebKit root cause not established; request independent QA audit; do not speculatively change storage policy.
