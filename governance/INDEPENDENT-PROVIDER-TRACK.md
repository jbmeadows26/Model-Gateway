# Independent provider activation — ongoing engineering track

Issue #54 governs provider eligibility; this work is separate from draft design PR #57. Keep one active implementation PR for this development chat, reusing it for compatible fixes/tests until merge. No provider approvals, secret handling, spending, public inference or user-device downloads are implied by this PR.

## Local model candidates

Qwen3 0.6B and 1.7B ONNX conversions are initial small-model candidates (not the complete eventual catalog). Official public sources:
- https://huggingface.co/Qwen/Qwen3-0.6B
- https://huggingface.co/Qwen/Qwen3-1.7B
- https://huggingface.co/onnx-community/Qwen3-0.6B-ONNX
- https://huggingface.co/onnx-community/Qwen3-1.7B-ONNX

The metadata audit checks public/non-gated status, exact revision hashes, declared Apache 2.0 metadata, conversion base provenance, upstream license-file presence, relevant model files, reported sizes and available LFS SHA-256 values. Missing/conflicting information remains unverified. The audit does not fetch a license text, model weights, tokenizer, or runtime; its reported candidate file sizes are not a complete download estimate. A license declaration is not legal approval. No device or model performance has been tested. Only a separately reviewed exact artifact manifest and explicit device download consent may enable execution, with no hosted fallback. Daily public catalog workflow retains the bounded JSON report; PR CI exercises synthetic contracts only. No inference or credentials are used.

## Next engineering gates

- Review exact candidate license/NOTICE and conversion artifact provenance.
- Establish complete versioned artifact manifest and measured local runtime compatibility on actual devices.
- Independently verify official Copilot SDK read-only preflight against pinned release, delegated authorization and hard spend control; do not expose personal tokens.
- Verify Gemini fixed test result only with owner consent; maintain other providers and official ChatGPT/Codex tracks independently.
- Review scheduled half-hour handoff evidence; repair actual failures on the active PR.

## Hourly provider delivery target — 2026-12-02
Target 1–3 distinct new provider adapters or substantial integration improvements per hourly engineering run, subject to official terms, consent, nonbillable enforcement and actual technical feasibility. Report new adapter count, improved provider count, live activation count and exact commit separately. Do not count metadata discovery as working inference.

### Alibaba Cloud Model Studio (Qwen) — restricted native fixture adapter
Official workspace-specific catalog: https://docs.modelstudio.console.alibabacloud.com/en/model-studio/list-models ; chat endpoint: https://docs.modelstudio.console.alibabacloud.com/en/model-studio/compatibility-of-openai-with-dashscope ; Free Quota Only: https://docs.modelstudio.console.alibabacloud.com/en/model-studio/new-free-quota . Documented provider setting may suspend model calls upon quota exhaustion; default pay-as-you-go can charge beyond the allowance. No account or key configured, no calls made. Adapter supports only a validated server-owned Singapore workspace, explicit key-hash binding, region/data and exact-model commercial/free-quota approval evidence, stable GitHub owner, one hourly call, 512 output tokens, fixed arithmetic prompt and no attachments or automation. General inventory intentionally excludes this fixture-only route; no visual design or static asset change. Activation requires independent confirmation of terms, data location, actual account free-only controls and explicit consent. Read-only local catalog preflight can use `DASHSCOPE_API_KEY` and `ALIBABA_WORKSPACE` privately; no CI credentials. Production key/config names are `GATEWAY_NATIVE_DASHSCOPE_API_KEY` and `GATEWAY_NATIVE_ALIBABA_WORKSPACE` (not configured). Current tests are synthetic only. NVIDIA trial production restrictions and SambaNova licensing ambiguity remain hold reasons; no runtime access added to either. Do not present a trial or software license as authorization for commercial multi-user operation.

## Functional vertical slice — owner-supplied independent audit, December 2
Freeze cosmetic iteration on #57 while the engineering release proves a real two-model run. Existing GitHub identity, exact-model native dispatch, encrypted manual checkpoint pilot and fail-closed provider/usage policy must be retained. New direct text receipts record server-generated execution ID, exact reported/requested model, provider response ID if available, server timing, reported token counts, prompt/output fingerprints and verification/billing limits; encrypted hosted checkpoints preserve receipts for the authenticated owner. Unknown usage is null. Raw private prompts and credentials are not written to operational logs. The new independent two-provider contract test is synthetic, not a live result. Before release, show actual consented browser inference and redacted network/receipt evidence, owner-specific route approval, negative budget/expiry tests, recovery after reload, and a distinction between uncertain outcomes (never blindly retry) and definite safe retryable failures. Do not remove useful regression fixtures, introduce a second identity system, enable unapproved paid routes, or expose hidden reasoning. The owner-only configured fixed Gemini grant cannot prove two-model operation or commercial authorization by itself. Preserve all visual acceptance requirements for later release.

### Explicit failed-stage recovery
Authenticated checkpoint API now exposes `retryStage` and `retryHistory`, plus POST `native/workflow/retry` with exact ID, revision, stage and explicit approval. At most one retry per stage, only a proven pre-dispatch failure with a remaining attempt budget; the original record is retained and earlier completed stages are untouched. CAS prevents duplicate dispatch, approval/route/quotas are rechecked, and ambiguous inference outcomes or post-dispatch errors remain blocked. The browser retry control and live end-to-end recovery evidence are outstanding; these tests are not real-provider execution.

The browser now carries validated server receipt fields into existing answer metadata and stage attempt records and reuses the saved-workflow stage approval control for eligible retries. No layout redesign, new sign-in, or unapproved inference. Design PR #57 remains untouched; reconcile shared asset manifest and non-overlapping functional changes when integrating the branches. Browser fixture tests cannot certify live provider authorization.
