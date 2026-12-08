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
